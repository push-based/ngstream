import { DOCUMENT } from '@angular/common';
import {
  type ApplicationConfig,
  type ApplicationRef,
  type ComponentRef,
  Injector,
  type StaticProvider,
  TransferState,
  createComponent,
  mergeApplicationConfig,
  ɵannotateForHydration,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { INITIAL_CONFIG, platformServer, ɵSERVER_CONTEXT } from '@angular/platform-server';
import { ActivatedRoute, ChildrenOutletContexts, PRIMARY_OUTLET, Router } from '@angular/router';
import { SERVER_REQUEST_TRACKER, STREAM_HYDRATION_CLIENT } from '@push-based/ngstream-core';
import {
  ChunkRenderer,
  MANUAL_DEFER_BLOCKS,
  RequestTracker,
  ServerDeferBlocks,
  nameTemplates,
  whenRendered,
} from '@push-based/ngstream-core/server';
import { INPUT_BINDER } from '../shared/input-binding';
import {
  FRAGMENT_BUILD,
  type FragmentChunk,
  type FragmentContent,
  type FragmentHead,
  type FragmentPart,
  type FragmentPayload,
  NGH,
  type ResourcesPayload,
  type TransferredResources,
} from '../shared/protocol';
import { lifetimeOf } from '../shared/route-cache';
import { hydrationIdOf } from '../shared/shell';
import { fingerprint, skeletonKeyOf } from '../shared/skeleton';
import { RESOURCE_TRANSFER, SENT_RESOURCES } from '../shared/transfer-resources';

/**
 * All the document a fragment needs. Angular's server platform wants one to
 * create nodes in, and hydration annotation only looks at elements that are
 * attached to it; nothing of it is sent.
 */
const EMPTY_DOCUMENT = '<html><head></head><body></body></html>';

export interface RenderFragmentOptions {
  /** The application's server config: the one the page is rendered with. */
  config: ApplicationConfig;
  /** The page's URL, absolute. */
  url: string;
  /** Providers for the platform injector, for example request-scoped tokens. */
  platformProviders?: StaticProvider[];
  /**
   * The values a browser sent with its request, for the resources of routes
   * with `transferResources(…, { toServer: true })`. Those start with them and
   * do not load; no other route takes any.
   */
  resources?: readonly TransferredResources[];
  /**
   * Which route level to render, when not the root outlet's: 1 for what the
   * outlet inside the root outlet's page shows, and so on down. The router
   * runs for the whole URL as ever, and only that level's component is
   * created, with everything inside it. The components above it are not: what
   * the level injects has to come from a route's `providers` or from the
   * application, and a render that asks one of them for something rejects.
   *
   * Null is what resolves when the URL does not lead that deep. Default: 0.
   */
  level?: number;
  /**
   * How long the render may take, in milliseconds, before it is given up and
   * its application destroyed. For a fragment that is sent in parts that is
   * all of them: one that is still going then ends without its last part.
   * Default: 10 000.
   */
  timeoutMs?: number;
  /**
   * Whether the fragment may come in parts, in an application with
   * `provideStreamHydration()`: see `FragmentPayload.chunks`. Without it the
   * fragment is always whole, and resolves when its last request has been
   * answered. Default: `false`, so that a caller that sends what resolves as
   * one JSON value sends all of it. `createPlatformRouterHandler()` asks for
   * parts when the request accepts them; `acceptsFragmentParts()` and
   * `fragmentResponse()` do the same for a handler of your own.
   */
  stream?: boolean;
  /**
   * One half of the fragment, for a route with `routeSkeleton()`, in an
   * application with `provideStreamHydration()`; null is what resolves for
   * any other.
   *
   *  - `skeleton`: the routed component as it is before any request has been
   *    answered. The render holds its requests back, and they are never made:
   *    it costs the API nothing, and is the same for every URL of the route.
   *  - `content`: the parts that follow that skeleton for this URL, as
   *    `chunks`. The requests are held back until the skeleton has been
   *    taken, so the parts fit it whatever the API's pace.
   *
   * `stream` says nothing for either.
   */
  part?: FragmentPart;
}

/**
 * What only a page load needs of a fragment: the name of the component's view,
 * and what the render left in the head.
 */
function forThePage(
  component: unknown,
  doc: Document,
): Pick<FragmentPayload, 'component' | 'head'> {
  const id = hydrationIdOf(component);
  const title = doc.querySelector('head > title')?.textContent ?? null;
  const tags = Array.from(
    // `preload`: what Angular adds for an image the page marks as its priority.
    doc.head.querySelectorAll('meta, link[rel="canonical"], link[rel="preload"]'),
    (tag) => tag.outerHTML,
  );
  const head: FragmentHead = {
    ...(title === null ? {} : { title }),
    ...(tags.length === 0 ? {} : { tags }),
  };
  return {
    ...(id === null ? {} : { component: id }),
    ...(Object.keys(head).length === 0 ? {} : { head }),
  };
}

/** What the page has preloaded: Angular adds one for an image with `priority`. */
function preloadsIn(doc: Document): string[] {
  return Array.from(doc.head.querySelectorAll('link[rel="preload"]'), (link) => link.outerHTML);
}

/** Angular's server renderer marks the stylesheets it adds for components with this attribute. */
const COMPONENT_STYLES = 'style[ng-app-id], link[rel="stylesheet"][ng-app-id]';

function stylesIn(doc: Document): string[] {
  return Array.from(doc.head.querySelectorAll(COMPONENT_STYLES), (style) => style.outerHTML);
}

/** Those of `markup` that are not in `sent`, which they are added to. */
function notSent(markup: string[], sent: Set<string>): string[] {
  const more = markup.filter((element) => !sent.has(element));
  for (const element of more) {
    sent.add(element);
  }
  return more;
}

/**
 * Renders what the application's root outlet shows at `url`, and nothing
 * around it: no root component, no layout above the outlet, no `index.html`.
 *
 * The router runs as it does for a page, so guards, resolvers, lazy routes and
 * redirects behave the same. It has no outlet to activate, which it accepts;
 * the component it settled on is then created here, the way an outlet creates
 * it, with the route's injectors.
 *
 * With `stream`, in an application that streams its pages
 * (`provideStreamHydration()`), a fragment is streamed the same way. What resolves is the routed component as
 * it is once the route's structure exists, with the requests it is still
 * waiting for in `pending`; its `@defer` blocks that have a `hydrate` trigger
 * follow in `chunks`, each time one of those requests has been answered. The
 * application is destroyed when the last one has been read, or when reading
 * stops. Anywhere else, and when nothing is pending, the fragment is whole:
 * the render waits for every request, as Angular's own does.
 *
 * Returns null when the URL leads to no component. Rejects when the render
 * fails or does not finish in time. The second is what an application with
 * `withEnabledBlockingInitialNavigation()` does: that feature holds every
 * navigation until a root component has been bootstrapped, and here there is
 * none.
 */
export function renderFragment(
  options: RenderFragmentOptions & { part: 'content' },
): Promise<FragmentContent | null>;
export function renderFragment(
  options: RenderFragmentOptions & { part?: 'skeleton' },
): Promise<FragmentPayload | null>;
export function renderFragment(
  options: RenderFragmentOptions,
): Promise<FragmentPayload | FragmentContent | null>;
export async function renderFragment(
  options: RenderFragmentOptions,
): Promise<FragmentPayload | FragmentContent | null> {
  const part = options.part;
  const level = Math.max(0, Math.floor(options.level ?? 0));
  // What `provideStreamHydration()` goes by: with a tracker on the platform it
  // takes HTTP requests and pending tasks out of `whenStable()`, and they are
  // followed here. An application without it never reports to the tracker.
  const tracker = options.stream === true || part !== undefined ? new RequestTracker() : null;
  if (part !== undefined) {
    // Neither half may depend on how fast the API is: the skeleton is what the
    // page shows with no request answered, and the content is what comes after
    // exactly that.
    tracker?.hold();
  }
  const platformRef = platformServer([
    { provide: INITIAL_CONFIG, useValue: { document: EMPTY_DOCUMENT, url: options.url } },
    { provide: ɵSERVER_CONTEXT, useValue: 'fragment' },
    ...(tracker === null ? [] : [{ provide: SERVER_REQUEST_TRACKER, useValue: tracker }]),
    ...(options.platformProviders ?? []),
  ]);

  let destroyed = false;
  const destroy = (): void => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    clearTimeout(timer);
    try {
      platformRef.destroy();
    } catch (error) {
      console.error('[platform-router] the platform could not be destroyed', error);
    }
  };

  // Resolves when the render is given up: with the reason when it ran out of
  // time, with null when nobody reads its parts any more.
  let giveUp!: (reason: Error | null) => void;
  const givenUp = new Promise<Error | null>((resolve) => {
    giveUp = resolve;
  });
  const timer = setTimeout(
    () =>
      giveUp(
        new Error(
          tracker?.held() != null
            ? `[platform-router] the ${part} of ${options.url} did not render in time: its ` +
                'navigation waits for a request, and a route with routeSkeleton() must not ' +
                '(a guard, a resolver, or a resource without nonBlocking())'
            : '[platform-router] the render did not finish in time',
        ),
      ),
    options.timeoutMs ?? 10_000,
  );
  // Whoever was reading may never read again, so this does not wait for them.
  // A task later: destroyed in the render's own microtask, providers that
  // pending work still holds would go from under it.
  void givenUp.then(() => setTimeout(destroy, 0));
  const gaveUp = givenUp.then((reason): never => {
    throw reason ?? new Error('[platform-router] the render was given up');
  });
  // Nobody is waiting for it once the first part has been returned.
  gaveUp.catch(() => undefined);

  const render = async (): Promise<FragmentPayload | FragmentContent | null> => {
    const appRef = await createApplication(
      // `hydrate when` blocks are rendered from here, between change detection
      // passes; see `ServerDeferBlocks` for why Angular cannot be left to.
      mergeApplicationConfig(options.config, {
        providers: [
          MANUAL_DEFER_BLOCKS,
          { provide: SENT_RESOURCES, useValue: options.resources ?? null },
        ],
      }),
      { platformRef },
    );
    const injector = appRef.injector;
    const router = injector.get(Router);
    const target = new URL(options.url);
    if (!(await router.navigateByUrl(target.pathname + target.search))) {
      return null;
    }

    // The router has given every level its route and its injector, whether or
    // not an outlet was there to show it: the level asked for is `level` steps
    // down from the root outlet's.
    let context = injector.get(ChildrenOutletContexts).getContext(PRIMARY_OUTLET);
    for (let above = level; above > 0 && context !== null; above--) {
      context =
        context.route?.component == null ? null : context.children.getContext(PRIMARY_OUTLET);
    }
    const route = context?.route ?? null;
    const component = route?.component ?? null;
    if (context === null || route === null || component === null) {
      return null;
    }
    // Which skeleton this is, for a render of one half: none without the
    // route's word for it, and none where requests cannot be held back.
    const skeleton =
      part === undefined || !injector.get(STREAM_HYDRATION_CLIENT).isProvided
        ? null
        : skeletonKeyOf(router.routerState.snapshot.root, level);
    if (part !== undefined && skeleton === null) {
      return null;
    }

    let ref: ComponentRef<unknown>;
    try {
      ref = createComponent(component, {
        environmentInjector: context.injector,
        // What `RouterOutlet` gives the component it creates.
        elementInjector: Injector.create({
          providers: [
            { provide: ActivatedRoute, useValue: route },
            { provide: ChildrenOutletContexts, useValue: context.children },
          ],
        }),
      });
    } catch (error) {
      if (level === 0) {
        throw error;
      }
      // Most likely something the page around it provides, which is not here.
      throw new Error(
        `[platform-router] level ${level} of ${options.url} could not be created without the ` +
          'page around it. A level below the root outlet is rendered alone: what it injects has ' +
          "to come from a route's providers or from the application. Or say renderOn: 'browser' " +
          'on its route.',
        { cause: error },
      );
    }
    // With `withComponentInputBinding()`, what an outlet has bound here.
    if (INPUT_BINDER !== undefined) {
      injector
        .get(INPUT_BINDER, null)
        ?.bindActivatedRouteToOutletComponent(
          { isActivated: true, activatedComponentRef: ref, activatedRoute: route },
          injector,
        );
    }
    const doc = injector.get(DOCUMENT);
    const host = ref.location.nativeElement as Element;
    doc.body.appendChild(host);
    appRef.attachView(ref.hostView);

    const deferBlocks = new ServerDeferBlocks(appRef, () => tracker === null || tracker.idle);
    appRef.tick();
    await appRef.whenStable();
    await deferBlocks.render();

    // The page may have come from another process: see `nameTemplates`.
    nameTemplates(appRef);
    const replay = ɵannotateForHydration(appRef, doc);
    // What the routes say about keeping this answer; a skeleton has a time of its own.
    const maxAge = part === 'skeleton' ? 0 : lifetimeOf(router.routerState.snapshot.root, level);
    const fragment: FragmentPayload = {
      url: router.url,
      ...(FRAGMENT_BUILD === null ? {} : { build: FRAGMENT_BUILD }),
      ...(level === 0 ? {} : { level }),
      markup: host.outerHTML,
      state: JSON.parse(injector.get(TransferState).toJson()) as Record<string, unknown>,
      events: [...new Set([...replay.regular, ...replay.capture])],
      ...(replay.capture.size === 0 || part !== undefined ? {} : { capture: [...replay.capture] }),
      // A document is put together from the root outlet's fragment alone.
      ...(part === undefined && level === 0 ? forThePage(component, doc) : {}),
      styles: stylesIn(doc),
      ...(maxAge > 0 ? { maxAge } : {}),
    };
    if (skeleton !== null && tracker !== null) {
      const mark = fingerprint(
        fragment.markup,
        JSON.stringify(fragment.state[NGH.dataKey] ?? null),
        JSON.stringify(fragment.state[NGH.deferKey] ?? null),
      );
      if (part === 'skeleton') {
        // Its requests are still held, and go with the application.
        return { ...fragment, skeleton, mark };
      }

      const content: FragmentContent = {
        url: fragment.url,
        ...(fragment.build === undefined ? {} : { build: fragment.build }),
        ...(level === 0 ? {} : { level }),
        mark,
        pending: [],
        ...(maxAge > 0 ? { maxAge } : {}),
      };
      if (!tracker.idle) {
        const chunks = new ChunkRenderer(appRef, doc);
        content.pending = chunks.begin(tracker.pending()).p;
        content.chunks = readOnce(
          renderChunks(appRef, tracker, deferBlocks, chunks, doc, new Set(fragment.styles)),
        );
        // The skeleton has been taken: from here on it is a fragment in parts.
        tracker.release();
      }
      return content;
    }
    if (tracker === null || tracker.idle) {
      return fragment;
    }

    // Requests are still out, so this was the first part. From here on it is
    // the page stream's own loop: each time one is answered, the blocks that
    // changed are cut out of a new annotation pass.
    const chunks = new ChunkRenderer(appRef, doc);
    fragment.pending = chunks.begin(tracker.pending()).p;
    fragment.chunks = readOnce(
      renderChunks(appRef, tracker, deferBlocks, chunks, doc, new Set(fragment.styles)),
    );
    return fragment;
  };

  async function* renderChunks(
    appRef: ApplicationRef,
    requests: RequestTracker,
    deferBlocks: ServerDeferBlocks,
    chunks: ChunkRenderer,
    doc: Document,
    sentStyles: Set<string>,
  ): AsyncGenerator<FragmentChunk, void, void> {
    // Those of the first part are in its `head`.
    const sentPreloads = new Set(preloadsIn(doc));
    try {
      for (;;) {
        const rendered = (async () => {
          await requests.nextCompletion();
          await whenRendered(appRef);
          await deferBlocks.render();
        })();
        // When the render is given up it is still going, and whatever it
        // rejects with afterwards has nobody waiting for it.
        rendered.catch(() => undefined);
        const reason = await Promise.race([rendered.then(() => undefined), givenUp]);
        if (reason !== undefined || destroyed) {
          if (reason instanceof Error) {
            throw reason;
          }
          return;
        }

        const done = requests.idle;
        const flush = chunks.flush(requests.pending(), done);
        // Taken after the flush: rendering the blocks it carries is what adds
        // the styles of components that are new to the page.
        const newStyles = notSent(stylesIn(doc), sentStyles);
        // And the preload of an image that is in one of them.
        const newPreloads = notSent(preloadsIn(doc), sentPreloads);
        if (flush !== null || newStyles.length > 0 || newPreloads.length > 0) {
          yield {
            chunk: flush?.chunk ?? { b: [], s: {}, p: requests.pending() },
            markup: Object.fromEntries(flush?.markup ?? []),
            ...(newStyles.length === 0 ? {} : { styles: newStyles }),
            ...(newPreloads.length === 0 ? {} : { preloads: newPreloads }),
          };
        }
        if (done) {
          return;
        }
      }
    } finally {
      // A task later, as above.
      setTimeout(destroy, 0);
    }
  }

  /**
   * `chunks`, for one reader. When it stops reading before the end the render
   * is given up there and then, and does not wait for the request it is on.
   */
  const readOnce = (chunks: AsyncGenerator<FragmentChunk, void, void>) => ({
    [Symbol.asyncIterator]: (): AsyncIterator<FragmentChunk, void, void> => ({
      next: () => chunks.next(),
      return: async () => {
        giveUp(null);
        return chunks.return();
      },
    }),
  });

  const rendering = render();
  // If the deadline wins, the render is still going when its platform is
  // destroyed, and whatever it rejects with then has nobody waiting for it.
  rendering.catch(() => undefined);
  let streaming = false;
  try {
    const fragment = await Promise.race([rendering, gaveUp]);
    streaming = fragment?.chunks !== undefined;
    return fragment;
  } finally {
    if (!streaming) {
      destroy();
    }
  }
}

/** What `loadRouteResources` is told: what `renderFragment` is, without what is only for a render. */
export type LoadRouteResourcesOptions = Omit<
  RenderFragmentOptions,
  'resources' | 'stream' | 'part'
>;

/**
 * Runs the router to `url` and answers with what the resources of the routes
 * with `transferResources(…, { loadOn: 'server' })` hold there. Nothing is
 * rendered: no component is created.
 *
 * Guards, resolvers and redirects run as they do for a page, and `url` in the
 * answer is where the router ended up. The navigation waits for the resources
 * that block it; the others are waited for after it, until the application is
 * stable. Nothing is streamed: the answer is whole.
 *
 * Returns null when the navigation is refused. Rejects when it fails, as when
 * a resource that blocks it does, or when it does not finish in time.
 */
export async function loadRouteResources(
  options: LoadRouteResourcesOptions,
): Promise<ResourcesPayload | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error('[platform-router] the values were not loaded in time')),
      options.timeoutMs ?? 10_000,
    );
  });
  // No request tracker, so `whenStable()` waits for everything, in an
  // application that streams its pages too.
  const platformRef = platformServer([
    { provide: INITIAL_CONFIG, useValue: { document: EMPTY_DOCUMENT, url: options.url } },
    { provide: ɵSERVER_CONTEXT, useValue: 'fragment' },
    ...(options.platformProviders ?? []),
  ]);

  const load = async (): Promise<ResourcesPayload | null> => {
    const appRef = await createApplication(options.config, { platformRef });
    const router = appRef.injector.get(Router);
    const target = new URL(options.url);
    if (!(await router.navigateByUrl(target.pathname + target.search))) {
      return null;
    }
    // Root effects run here: it is where a resource that nothing waited for starts loading.
    appRef.tick();
    await appRef.whenStable();
    return {
      url: router.url,
      resources: appRef.injector
        .get(RESOURCE_TRANSFER)
        .collectLoadedOnServer(router.routerState.snapshot.root),
    };
  };

  const loading = load();
  // If the deadline wins, it is still going when its platform is destroyed,
  // and whatever it rejects with then has nobody waiting for it.
  loading.catch(() => undefined);
  try {
    return await Promise.race([loading, deadline]);
  } finally {
    clearTimeout(timer);
    platformRef.destroy();
  }
}
