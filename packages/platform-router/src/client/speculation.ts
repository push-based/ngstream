import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  EnvironmentInjector,
  InjectionToken,
  PLATFORM_ID,
  type Signal,
  TransferState,
  inject,
  makeStateKey,
  runInInjectionContext,
  signal,
} from '@angular/core';
import {
  type ActivatedRouteSnapshot,
  NavigationEnd,
  PRIMARY_OUTLET,
  type Route,
  Router,
  type Routes,
  type UrlTree,
} from '@angular/router';
import { EVERY_REQUEST } from '@push-based/ngstream-core';
import {
  FRAGMENT_BUILD,
  type FragmentChunk,
  type FragmentContent,
  type FragmentPayload,
  type FragmentRequest,
  NGH,
} from '../shared/protocol';
import { isPagePerUrl, sameSegments } from '../shared/page-per-url';
import { skeletonKey, skeletonKeyOf } from '../shared/skeleton';
import { FRAGMENT_LOADER, FRAGMENT_PARTS_LOADER } from './fragment-loader';
import { FRAGMENT_OUTLETS } from './fragment-outlets';
import { PLATFORM_ROUTER_OPTIONS } from './provide-platform-router';
import { renderOnOf } from './render-on';
import { type MatchedRoutes, matchRoutes } from './route-match';
import {
  type SpeculateChoice,
  type SpeculateResolved,
  resolveSpeculate,
  speculateOf,
} from './speculate';

const NGH_DATA_KEY = makeStateKey<unknown[]>(NGH.dataKey);

/** How long a skeleton the server did not give is left alone before it is asked for again, in milliseconds. */
const ASK_AGAIN_AFTER = 60_000;

/**
 * How many pages are kept when the app does not say. A page with a list on it
 * has some twenty links in view, and the page a click leads to as many again:
 * with fewer kept than a few such pages want between them, each one pushes out
 * what the one before it fetched, and going back asks for all of it again.
 */
const KEPT = 100;

/** What can be fetched ahead for a URL. */
export interface PrerenderOptions {
  /** The skeleton of the URL's route, if it has one and it is not here yet. Default: `true`. */
  skeleton?: boolean;
  /** The page for the URL. Default: `true`. */
  content?: boolean;
  /** How long that page may be shown for a click, in seconds. Default: what the route says, or 30. */
  maxAge?: number;
}

/** A page that is being fetched ahead, for whoever asked. */
export interface Prerendering {
  /**
   * Says that the page is not wanted any more by whoever asked: the link went
   * out of view, say. A page that is still on its way, and that nobody else
   * wants, is given up, and the server stops rendering it. One that has
   * arrived is kept for as long as it is good.
   */
  cancel(): void;
}

/** How long a link is pointed at before its page's images are fetched, in milliseconds. */
const IMAGES_AFTER = 80;

/**
 * How long after the first navigation the page before it is fetched, in
 * milliseconds: the page that navigation leads to has the connection first.
 */
const ENTRY_AFTER = 1000;

const NOTHING: Prerendering = { cancel: () => undefined };

/** What is held for clicks to come: for a panel that shows it, and for tests. */
export interface SpeculationState {
  /** The skeletons that are here, each by its name: the route's paths, and what it varies by. */
  skeletons: string[];
  /**
   * The pages that were rendered ahead, by URL. `waiting`: the server has not
   * answered. `arriving`: its parts are coming in. `ready`: all of it is here.
   */
  pages: Array<{
    url: string;
    state: 'waiting' | 'arriving' | 'ready';
    /** The route level it is for, when not the root outlet's. */
    level?: number;
  }>;
}

/** What `PlatformRouter` gets for a navigation, in place of a fetch. */
export interface TakenFragment {
  /** The fragment: at once when a skeleton is here, when it arrives otherwise. */
  payload: FragmentPayload | Promise<FragmentPayload | null>;
  /**
   * Gives the fragment up for this navigation. The request behind it is
   * aborted with it while that is still open; what has arrived in full is
   * kept for the next click.
   */
  fetching: AbortController;
  /**
   * What was here before the click. `skeleton`: the route's skeleton, and the
   * page was asked for with the click. `content`: the page's parts too, or at
   * least a request for them. `page`: the page as a fragment of its own, from
   * a link to a route without a skeleton or from a click before this one. Not
   * there when nothing was: the page is asked for with the click, and kept
   * for the next one.
   */
  speculated?: 'skeleton' | 'content' | 'page';
}

type ContentHead = Omit<FragmentContent, 'chunks'>;
type FragmentHead = Omit<FragmentPayload, 'chunks'>;

interface Skeleton {
  /** Null while it is being fetched, and when the server gave none. */
  payload: FragmentHead | null;
  loading: boolean;
  /** Resolves when it is here, or is known not to come. */
  coming: Promise<void>;
  /** When it may be asked for again, for one the server did not give. */
  askAgainAt: number;
}

interface Page {
  /** What it is kept under: its URL, and its level when that is not the root outlet's. */
  key: string;
  url: string;
  /** The route level it is for: 0 for the root outlet's page. */
  level: number;
  /** The parts that go into a skeleton, or a fragment of its own. */
  kind: 'content' | 'fragment';
  /** What the server says first, when it has. */
  head: Promise<ContentHead | FragmentHead | null>;
  /** The same once it is here: null when the server had no answer. */
  first: ContentHead | FragmentHead | null | undefined;
  /** Whether parts follow `first`. */
  inParts: boolean;
  chunks: Replay<FragmentChunk>;
  /** Resolves when all of it is here, and when no more will come. */
  settled: Promise<void>;
  fetching: AbortController;
  /** How long it is good for once it has arrived, in milliseconds. */
  maxAge: number;
  /** When it stops being good, in milliseconds since the epoch. */
  until: number;
  /** How many links want it. */
  holders: number;
  /** Whether a navigation has used it. */
  taken: boolean;
  /** Whether all of it is here. */
  complete: boolean;
  /** Whether it was given up, or broke off. */
  dead: boolean;
  /** What the page preloads, as far as it is here: `<link>` elements, as markup. */
  preloads: string[];
  /** How urgently those are fetched as they get here; null for not at all. */
  images: 'low' | 'high' | null;
  /** While it waits for its turn: starts it at once. */
  hurry: (() => void) | null;
}

/**
 * What arrived of a stream, for any number of readers: each gets all of it
 * from the start, and waits where the stream is.
 */
class Replay<T> {
  private readonly items: T[] = [];
  private ended = false;
  private waiting: Array<() => void> = [];

  push(item: T): void {
    this.items.push(item);
    this.wake();
  }

  end(): void {
    this.ended = true;
    this.wake();
  }

  async *read(): AsyncGenerator<T, void, void> {
    for (let next = 0; ;) {
      if (next < this.items.length) {
        yield this.items[next++] as T;
      } else if (this.ended) {
        return;
      } else {
        await new Promise<void>((resolve) => this.waiting.push(resolve));
      }
    }
  }

  private wake(): void {
    const waiting = this.waiting;
    this.waiting = [];
    for (const resolve of waiting) {
      resolve();
    }
  }
}

/**
 * Fetches pages ahead of the click that asks for them, and keeps them until
 * it comes: what `SPECULATION` gives.
 *
 * Two things are kept apart, since they are worth different amounts.
 *
 *  - A route's **skeleton**: what its page shows while its data loads, for a
 *    route with `routeSkeleton()`. It is the same for every URL of the route,
 *    so one request brings it for all of them, and it is kept for as long as
 *    the tab is open.
 *  - A **page**, for one URL: the parts that go into the skeleton, or, for a
 *    route without one, the whole fragment. It is as old as its data, so it
 *    is kept for a short while only (`maxAge`).
 *
 * Both are for one route level: the root outlet's page, or what an outlet
 * further down shows, when a click would keep the pages above it. Which one
 * is worked out from the page that is up when a link is seen, and again after
 * each navigation.
 *
 * A navigation asks here first (`take`). With the skeleton it does not wait
 * for the server at all: the router shows the skeleton at once, and the page's
 * parts are streamed into it, from what was fetched ahead or from a request
 * made with the click. A skeleton that is still on its way is waited for: it
 * is small, and was asked for first. Without anything it goes the usual way.
 *
 * Links ask through the `speculate` attribute (`SpeculateLink`), and code can
 * with `prerender()`. Nothing is fetched for a visitor who asked to save data
 * or is on a 2G connection, in an application that does not hydrate, or on
 * the server.
 *
 * It carries no decorator: it is reached through `SPECULATION`, a
 * root-provided token.
 */
export class Speculation {
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(EnvironmentInjector);
  private readonly transferState = inject(TransferState);
  private readonly load = inject(FRAGMENT_LOADER);
  private readonly outlets = inject(FRAGMENT_OUTLETS);
  private readonly parts = inject(FRAGMENT_PARTS_LOADER);
  private readonly options = inject(PLATFORM_ROUTER_OPTIONS);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  /** Matches where the pointer most visitors of the device use cannot hover: a finger. */
  private readonly withoutHover =
    this.isBrowser && typeof globalThis.matchMedia === 'function'
      ? globalThis.matchMedia('(hover: none), (pointer: coarse)')
      : null;

  private readonly skeletons = new Map<string, Skeleton>();
  /**
   * By URL and level. In the order they were last wanted, by a link or by a
   * navigation: the first is the one nothing has asked about for longest.
   */
  private readonly pages = new Map<string, Page>();
  /** How many pages the server is rendering ahead right now, and who waits for a turn. */
  private running = 0;
  private readonly queue: Array<() => void> = [];
  /** The routes a `loadChildren` brought when it was called from here. */
  private readonly lazyRoutes = new WeakMap<Route, Routes>();
  /** The lazy routes whose code has been asked for from here. */
  private readonly codeAsked = new WeakSet<Route>();

  /**
   * What is asked again after each navigation, for as long as a link wants
   * it: which level a click would change depends on the page that is up.
   */
  private readonly afterNavigation = new Set<() => void>();

  /** The images that are on their way: a browser may let go of one nobody holds. */
  private readonly images = new Set<HTMLImageElement>();

  private readonly state = signal<SpeculationState>({ skeletons: [], pages: [] });
  /** What is held right now. */
  readonly held: Signal<SpeculationState> = this.state.asReadonly();

  constructor() {
    if (this.isBrowser) {
      // The URL the document was loaded at; null again once it has been left.
      let entry: string | null | undefined = this.router.navigated ? this.router.url : undefined;
      this.router.events.subscribe((event) => {
        if (event instanceof NavigationEnd) {
          if (entry === undefined) {
            entry = event.urlAfterRedirects;
          } else if (entry !== null && !sameUrl(entry, event.urlAfterRedirects)) {
            const left = entry;
            entry = null;
            setTimeout(() => void this.fetchForBack(left), ENTRY_AFTER);
          }
          // None of them changes the list while it is read: each asks first.
          for (const attempt of this.afterNavigation) {
            attempt();
          }
        }
      });
    }
  }

  /**
   * Fetches what the page at `url` needs, ahead of a navigation to it: the
   * skeleton of its route, when it has one and it is not here yet, and the
   * page itself. Also asks for the code of the lazy routes on the way, as a
   * preloading strategy would.
   *
   * Guards do not run for it. They do for the navigation, and a page that was
   * fetched ahead is then used only if the router ends up where it was
   * rendered for.
   */
  prerender(url: string | UrlTree, options: PrerenderOptions = {}): Prerendering {
    const tree = typeof url === 'string' ? this.router.parseUrl(url) : url;
    return this.begin(tree, (matched) => ({
      skeleton: options.skeleton !== false,
      content: options.content !== false,
      images: null,
      maxAge: options.maxAge ?? this.choiceFor(matched, undefined).maxAge,
    }));
  }

  /**
   * The page the document was loaded with, once it has been left. It came as a
   * document and not as a fragment, so it is the one page of the visit that is
   * not here when the visitor goes Back to it. Only when its route or the app
   * says that its links have it fetched ahead.
   */
  private async fetchForBack(url: string): Promise<void> {
    if (!this.allowed()) {
      return;
    }
    const tree = this.router.parseUrl(url);
    const routes = (await this.match(tree))?.routes ?? [];
    const said =
      this.options.speculate !== undefined ||
      routes.some((route) => speculateOf(route.data) !== undefined);
    if (!said) {
      return;
    }
    const fetching = this.begin(
      tree,
      (matched) => {
        const choice = this.choiceFor(matched, undefined);
        return {
          skeleton: choice.skeleton !== 'never',
          content: choice.content !== 'never',
          images: null,
          maxAge: choice.maxAge,
        };
      },
      // No link holds it: once it is here it is kept as one that was clicked is.
      () => fetching.cancel(),
    );
  }

  /**
   * For a link that is pressed: the images of its page are fetched, if the
   * page is here or on its way, and the link, its route or the app does not
   * say `never` for them.
   */
  pressed(tree: UrlTree, own: SpeculateChoice | '' | null | undefined): void {
    if (!this.allowed()) {
      return;
    }
    const url = this.router.serializeUrl(tree);
    void this.match(tree).then((matched) => {
      const level = matched === null ? null : this.changedLevel(matched);
      if (matched === null || level === null || this.choiceFor(matched, own).images === 'never') {
        return;
      }
      const page = this.fresh(url, level);
      if (page !== undefined) {
        this.fetchImages(page, 'high');
      }
    });
  }

  /**
   * Fetches what a page preloads: what is known of it now, and the rest as it
   * gets here. `low` for a link that is only in view: the page that is up has
   * the connection first.
   */
  private fetchImages(page: Page, priority: 'low' | 'high'): void {
    if (page.images === null) {
      page.images = priority;
      page.preloads.forEach((link) => this.fetchImage(link, priority));
    }
  }

  /** What `more` of a page has preloaded. */
  private preloading(page: Page, more: readonly string[] | undefined): void {
    for (const link of more ?? []) {
      page.preloads.push(link);
      if (page.images !== null) {
        this.fetchImage(link, page.images);
      }
    }
  }

  /**
   * Fetches the image a `<link rel="preload">` is for, into the browser's
   * cache. As an image and not with the link itself: a browser keeps what a
   * link brought for the page that is up, and warns when that does not show it.
   */
  private fetchImage(markup: string, priority: 'low' | 'high'): void {
    const template = this.document.createElement('template');
    template.innerHTML = markup;
    const link = template.content.querySelector('link[rel="preload"][as="image"]');
    const href = link?.getAttribute('href') ?? '';
    const srcset = link?.getAttribute('imagesrcset') ?? '';
    if (link === null || (href === '' && srcset === '')) {
      return;
    }
    const image = this.document.createElement('img');
    this.images.add(image);
    image.onload = image.onerror = () => this.images.delete(image);
    const crossOrigin = link.getAttribute('crossorigin');
    if (crossOrigin !== null) {
      image.crossOrigin = crossOrigin === 'use-credentials' ? crossOrigin : 'anonymous';
    }
    image.fetchPriority = priority;
    // `src` last: the browser chooses when it has all of it.
    image.sizes = link.getAttribute('imagesizes') ?? '';
    image.srcset = srcset;
    if (href !== '') {
      image.src = href;
    }
  }

  /**
   * The same for a link that was seen or pointed at: what is fetched is what
   * the link, its route and the app say for that moment, asked in that order.
   * Where nothing can hover, what they say for `hover` is fetched when the
   * link is seen, unless the app says `speculateWithoutHover: 'never'`.
   */
  prerenderFor(
    tree: UrlTree,
    own: SpeculateChoice | '' | null | undefined,
    moment: 'visible' | 'hover',
  ): Prerendering {
    return this.begin(tree, (matched) => {
      const choice = this.choiceFor(matched, own);
      // Where nothing can hover, seeing the link is all there is to go by.
      const forHover =
        moment === 'visible' &&
        this.withoutHover?.matches === true &&
        this.options.speculateWithoutHover !== 'never';
      // What is due when a link is seen is due when it is pointed at, too.
      const due = (when: SpeculateResolved['skeleton']): boolean =>
        when === moment ||
        (moment === 'hover' && when === 'visible') ||
        (forHover && when === 'hover');
      return {
        skeleton: due(choice.skeleton),
        content: due(choice.content),
        // Not `due()`: they are more than the page, so seeing the link is not
        // enough where nothing can hover. See `pressed`.
        images:
          choice.images === 'never' || (moment === 'visible' && choice.images !== 'visible')
            ? null
            : moment === 'visible'
              ? 'low'
              : 'high',
        maxAge: choice.maxAge,
      };
    });
  }

  /**
   * Drops what was rendered ahead: for one URL, or all of it. For when the
   * data behind it has changed, as after something the visitor saved.
   * Skeletons stay: they have no data in them.
   */
  forget(url?: string | UrlTree): void {
    const one =
      url === undefined ? null : typeof url === 'string' ? url : this.router.serializeUrl(url);
    for (const page of this.pages.values()) {
      if (one === null || page.url === one) {
        this.drop(page);
      }
    }
  }

  /**
   * For `PlatformRouter`: what is here for the navigation to `url`, whose
   * routes are `root`. `request` is what a fetch for it would send, and
   * `level` the route level the navigation changes.
   *
   * With the route's skeleton here, a fragment is made of it there and then:
   * the skeleton as its markup, holding every request back until the server
   * has said which ones it makes, and as its parts the ones that were fetched
   * ahead for the URL, or those of a request that starts now. Without a
   * skeleton, the fragment that is here for the URL: fetched ahead, or for a
   * click before this one. With neither, the fragment is asked for now, and
   * kept for as long as the server keeps its own answer (`routeCache()`), so
   * that the next click on the page, and Back to it, ask for nothing. Null
   * only on the server.
   */
  take(
    url: string,
    root: ActivatedRouteSnapshot,
    request?: FragmentRequest,
    level = 0,
  ): TakenFragment | null {
    if (!this.isBrowser) {
      return null;
    }
    const key = skeletonKeyOf(root, level);
    const held = this.fresh(url, level);
    const skeleton = key === null ? null : (this.skeletons.get(key)?.payload ?? null);

    // A page that is here whole needs no skeleton. One that has not said
    // anything yet does not keep a skeleton from being shown.
    if (held?.kind === 'fragment' && (skeleton === null || held.first != null)) {
      return { ...this.whole(held), speculated: 'page' };
    }

    if (key !== null && (skeleton !== null || this.skeletons.get(key)?.loading === true)) {
      const ahead = held?.kind === 'content' ? held : null;
      if (ahead !== null && skeleton !== null && !this.fits(key, skeleton, ahead, url)) {
        return null;
      }
      const page = ahead ?? this.start(url, level, 'content', this.maxAgeOf(root), request, true);
      this.wanted(page);
      page.taken = true;
      // A click does not wait for the pages in front of it.
      page.hurry?.();
      const fetching = this.taking(page);
      return {
        payload:
          skeleton !== null
            ? this.compose(key, skeleton, page, url)
            : this.composeWhenHere(key, page, url, request, fetching.signal),
        fetching,
        speculated: ahead !== null ? 'content' : 'skeleton',
      };
    }

    // Nothing is here. No longer than the server keeps it: a page nobody said
    // may be fetched ahead is not shown from memory for the 30 s one that was.
    return this.whole(this.start(url, level, 'fragment', 0, request, true));
  }

  /** Whether a page's parts, as far as the server has said, go into the skeleton at this URL. */
  private fits(key: string, skeleton: FragmentHead, page: Page, url: string): boolean {
    const first = page.first as ContentHead | null | undefined;
    if (first === undefined || first === null) {
      return true;
    }
    if (first.mark !== skeleton.mark) {
      this.doesNotFit(key, url);
      return false;
    }
    // Not the same: the server's router went elsewhere. The navigation finds out its own way.
    return sameUrl(first.url, url);
  }

  /**
   * The same as `compose`, for a click that was faster than the route's
   * skeleton. When none comes after all, the parts have nothing to go into,
   * and the page is asked for whole.
   */
  private async composeWhenHere(
    key: string,
    page: Page,
    url: string,
    request: FragmentRequest | undefined,
    signal: AbortSignal,
  ): Promise<FragmentPayload | null> {
    await this.skeletons.get(key)?.coming;
    if (signal.aborted) {
      return null;
    }
    const skeleton = this.skeletons.get(key)?.payload ?? null;
    if (skeleton !== null) {
      return this.fits(key, skeleton, page, url) ? this.compose(key, skeleton, page, url) : null;
    }
    page.fetching.abort();
    this.drop(page);
    const instead = this.whole(this.start(url, page.level, 'fragment', 0, request, true));
    signal.addEventListener('abort', () => instead.fetching.abort(), { once: true });
    return instead.payload;
  }

  /** A page that is a fragment of its own, for a navigation. */
  private whole(page: Page): Omit<TakenFragment, 'speculated'> {
    this.wanted(page);
    page.taken = true;
    // A click does not wait for the pages in front of it.
    page.hurry?.();
    return {
      payload: page.head.then((first) =>
        first === null
          ? null
          : {
              ...(structuredClone(first) as FragmentHead),
              ...(page.inParts ? { chunks: copies(page.chunks.read()) } : {}),
            },
      ),
      fetching: this.taking(page),
    };
  }

  /**
   * What one navigation gives a page up with. Each gets its own: a page that
   * is all here is used again, and the navigation before it has long given
   * its own up, when its component was destroyed.
   */
  private taking(page: Page): AbortController {
    const taking = new AbortController();
    taking.signal.addEventListener(
      'abort',
      () => {
        if (!page.complete) {
          page.fetching.abort();
        }
      },
      { once: true },
    );
    return taking;
  }

  /** A fragment out of a skeleton and the parts for one URL. */
  private compose(key: string, skeleton: FragmentHead, page: Page, url: string): FragmentPayload {
    const first = page.first as ContentHead | null | undefined;
    const known = first !== undefined && first !== null;
    const follow = async function* (this: Speculation): AsyncGenerator<FragmentChunk, void, void> {
      const head = (await page.head) as ContentHead | null;
      if (head === null) {
        // No parts will come. The stream ends without a last one, and the
        // browser makes the page's requests itself.
        return;
      }
      if (head.mark !== skeleton.mark) {
        this.doesNotFit(key, url);
        return;
      }
      if (!sameUrl(head.url, url)) {
        // A guard or a redirect that only the server knows of.
        void this.router.navigateByUrl(head.url, { replaceUrl: true });
        return;
      }
      if (!known) {
        // What the skeleton could not say: which requests the server makes.
        yield { chunk: { b: [], s: {}, p: [...head.pending] }, markup: {} };
      }
      yield* copies(page.chunks.read());
    }.bind(this);

    return {
      ...(structuredClone(skeleton) as FragmentHead),
      url,
      pending: known ? [...first.pending] : [EVERY_REQUEST],
      // The skeleton is the browser's own by now; how old the page is, is what counts.
      ...(known && first.age !== undefined ? { age: first.age } : {}),
      chunks: follow(),
    };
  }

  /** The skeleton is not the one the page's parts were rendered after: it is not used again. */
  private doesNotFit(key: string, url: string): void {
    const skeleton = this.skeletons.get(key);
    if (skeleton?.payload != null) {
      console.warn(
        `[platform-router] the skeleton of ${key} does not fit ${url}, so the browser renders ` +
          "that page's blocks. Something outside the route's @defer blocks differs by URL: " +
          'name the parameter it goes by in routeSkeleton({ vary }).',
      );
      skeleton.payload = null;
      skeleton.askAgainAt = Number.POSITIVE_INFINITY;
      this.changed();
    }
  }

  private begin(
    tree: UrlTree,
    decide: (matched: MatchedRoutes) => {
      skeleton: boolean;
      content: boolean;
      images: 'low' | 'high' | null;
      maxAge: number;
    },
    /** Called when the page is here, or no more of it will come. */
    settled?: () => void,
  ): Prerendering {
    if (!this.allowed()) {
      return NOTHING;
    }
    const url = this.router.serializeUrl(tree);
    let cancelled = false;
    let page: Page | null = null;
    // The level the last attempt fetched for; undefined while nothing was.
    let fetched: number | undefined;

    const release = (): void => {
      if (page === null) {
        return;
      }
      const wanted = --page.holders > 0;
      if (!wanted && !page.taken && !page.complete) {
        page.fetching.abort();
      }
      page = null;
    };
    const attempt = (): void => {
      void this.match(tree).then((matched) => {
        if (cancelled || matched === null || this.rendersInBrowser(matched)) {
          return;
        }
        const level = this.changedLevel(matched);
        if (level === null || !this.outlets.takes(level)) {
          // The router would keep the page that is up now, or the outlet the
          // new one goes in is a `<router-outlet />`: the browser renders
          // that. From the next page on it may be another matter.
          return;
        }
        if (fetched === level) {
          return;
        }
        // The page that is up has changed since, and with it what a click on
        // the link would replace.
        release();
        fetched = level;
        fetchFor(matched, level);
      });
    };
    const fetchFor = (matched: MatchedRoutes, level: number): void => {
      const what = decide(matched);
      if (!what.skeleton && !what.content) {
        return;
      }
      this.loadCode(matched.routes);

      const key = matched.complete
        ? skeletonKey(matched.routes, matched.params, tree.queryParams, level)
        : null;
      const skeleton = key === null ? null : this.fetchSkeleton(key, url, level);
      if (!what.content || sameUrl(url, this.router.url)) {
        return;
      }
      // The parts alone are of no use without a skeleton to put them in.
      const withSkeleton = skeleton !== null && (skeleton.loading || skeleton.payload !== null);
      const kind = withSkeleton ? 'content' : 'fragment';
      const held = this.fresh(url, level);
      // The whole page does for a link that would ask for its parts.
      const does = held !== undefined && (held.kind === kind || held.kind === 'fragment');
      if (held !== undefined && !does) {
        this.drop(held);
      }
      if (held !== undefined && does) {
        page = held;
        this.wanted(held);
      } else if (this.makeRoom()) {
        page = this.start(url, level, kind, Math.max(0, what.maxAge) * 1000, undefined, false);
      } else {
        // As many pages as are kept are still wanted: this link goes without.
        return;
      }
      page.holders++;
      const asked = page;
      const { images } = what;
      if (images !== null) {
        // Not for a link the pointer only passes.
        setTimeout(() => {
          if (page === asked) {
            this.fetchImages(asked, images);
          }
        }, IMAGES_AFTER);
      }
      if (settled !== undefined) {
        void asked.settled.then(settled);
      }
    };
    this.afterNavigation.add(attempt);
    attempt();

    return {
      cancel: () => {
        cancelled = true;
        this.afterNavigation.delete(attempt);
        release();
      },
    };
  }

  /**
   * The first route level a navigation to these routes would put another
   * component in, counted from the root outlet: what a fragment is fetched
   * for. Null when the router would keep every component that is up, as it
   * does when a route stays and only its parameters change; the browser
   * renders such a navigation, so nothing fetched ahead would be used. A
   * route that says `pagePerUrl()` does not stay when its part of the URL
   * changes.
   *
   * Told by the routes and their URLs, which is what the reuse strategy of
   * `providePlatformRouter()` goes by; with another strategy the navigation
   * finds out.
   */
  private changedLevel(matched: MatchedRoutes): number | null {
    let now = primaryChild(this.router.routerState.snapshot.root);
    let level = 0;
    for (const [index, route] of matched.routes.entries()) {
      if (
        now === null ||
        now.routeConfig !== route ||
        (isPagePerUrl(route) && !sameSegments(matched.segments[index] ?? [], now.url))
      ) {
        return level;
      }
      if (route.component !== undefined || route.loadComponent !== undefined) {
        level++;
      }
      now = primaryChild(now);
    }
    return null;
  }

  /**
   * Says that a page was wanted just now: it is the last to go when room is
   * made. A list the visitor comes back to is then not what the pages after it
   * push out.
   */
  private wanted(page: Page): void {
    if (this.pages.get(page.key) === page) {
      this.pages.delete(page.key);
      this.pages.set(page.key, page);
    }
  }

  /**
   * Whether one more page may be kept. With as many as are kept, the one that
   * was wanted longest ago, that no link wants now and no navigation is
   * reading, goes; when every one of them is still wanted, there is no room.
   */
  private makeRoom(): boolean {
    const limit = Math.max(1, this.options.speculateKept ?? KEPT);
    if (this.pages.size < limit) {
      return true;
    }
    for (const page of this.pages.values()) {
      if (page.holders === 0 && (!page.taken || page.complete)) {
        this.drop(page);
        return true;
      }
    }
    return false;
  }

  /** Whether anything is fetched ahead at all, here and for this visitor. */
  private allowed(): boolean {
    if (!this.isBrowser || this.transferState.get(NGH_DATA_KEY, null) === null) {
      // On the server, or in an application that does not hydrate: no fragments.
      return false;
    }
    const connection = (
      globalThis.navigator as { connection?: { saveData?: boolean; effectiveType?: string } }
    ).connection;
    return connection?.saveData !== true && !(connection?.effectiveType ?? '').includes('2g');
  }

  /** What the link, the routes it leads to and the app say, the most specific first. */
  private choiceFor(
    matched: MatchedRoutes,
    own: SpeculateChoice | '' | null | undefined,
  ): SpeculateResolved {
    return resolveSpeculate([
      own,
      ...[...matched.routes].reverse().map((route) => speculateOf(route.data)),
      this.options.speculate,
    ]);
  }

  /** How long a page that is fetched with the click is good for, in milliseconds. */
  private maxAgeOf(root: ActivatedRouteSnapshot): number {
    const choices: Array<SpeculateChoice | undefined> = [];
    for (
      let route: ActivatedRouteSnapshot | undefined = root;
      route !== undefined;
      route = route.children.find((child) => child.outlet === 'primary')
    ) {
      choices.unshift(speculateOf(route.routeConfig?.data));
    }
    return resolveSpeculate([...choices, this.options.speculate]).maxAge * 1000;
  }

  /**
   * Whether the page is one the browser renders, as far as that can be told
   * before the navigation: by what is said outright. A rule is asked when the
   * navigation starts, and is taken to say `server` until then.
   */
  private rendersInBrowser(matched: MatchedRoutes): boolean {
    const choices = [
      ...[...matched.routes].reverse().map((route) => renderOnOf(route.data)),
      this.options.renderOn,
    ];
    return choices.find((choice) => choice === 'server' || choice === 'browser') === 'browser';
  }

  /**
   * The routes the URL leads to. Where a lazy route is on the way, its
   * children are loaded to find out, which is what a navigation would do
   * first as well.
   */
  private async match(tree: UrlTree): Promise<MatchedRoutes | null> {
    for (let depth = 0; ; depth++) {
      const matched = matchRoutes(
        this.router.config,
        tree,
        (route) =>
          this.lazyRoutes.get(route) ?? (route as { _loadedRoutes?: Routes })._loadedRoutes,
      );
      const last = matched?.routes[matched.routes.length - 1];
      if (matched === null || matched.complete || last === undefined || depth === 8) {
        return matched;
      }
      if (!(await this.loadChildren(last))) {
        return matched;
      }
    }
  }

  /** Calls a route's `loadChildren`, and keeps the routes when routes are what it brings. */
  private async loadChildren(route: Route): Promise<boolean> {
    const load = route.loadChildren;
    if (load === undefined) {
      return false;
    }
    try {
      const loaded: unknown = await runInInjectionContext(this.injector, () => load());
      const routes: unknown =
        typeof loaded === 'object' && loaded !== null && 'default' in loaded
          ? (loaded as { default: unknown }).default
          : loaded;
      if (Array.isArray(routes)) {
        this.lazyRoutes.set(route, routes as Routes);
        return true;
      }
    } catch {
      // The router reports it, when a navigation gets there.
    }
    // An NgModule, or an observable: the routes are the router's to find.
    return false;
  }

  /** Asks for the code of the lazy components on the way, once each. */
  private loadCode(routes: readonly Route[]): void {
    for (const route of routes) {
      const load = route.loadComponent;
      if (load === undefined || this.codeAsked.has(route)) {
        continue;
      }
      this.codeAsked.add(route);
      try {
        void Promise.resolve(runInInjectionContext(this.injector, load)).catch(() => undefined);
      } catch {
        // As above.
      }
    }
  }

  /** The skeleton with this name: fetched now, unless it is here or was just refused. */
  private fetchSkeleton(key: string, url: string, level: number): Skeleton {
    const held = this.skeletons.get(key);
    if (
      held !== undefined &&
      (held.loading || held.payload !== null || held.askAgainAt > Date.now())
    ) {
      return held;
    }
    const skeleton: Skeleton = {
      payload: null,
      loading: true,
      coming: Promise.resolve(),
      askAgainAt: 0,
    };
    this.skeletons.set(key, skeleton);
    skeleton.coming = this.parts
      .skeleton(url, key, undefined, level)
      .catch(() => null)
      .then((payload) => {
        skeleton.loading = false;
        if (
          payload !== null &&
          typeof payload.markup === 'string' &&
          typeof payload.mark === 'string' &&
          // The server's routes name it otherwise: its skeleton is for another page.
          payload.skeleton === key &&
          (payload.level ?? 0) === level &&
          !fromAnotherBuild(payload)
        ) {
          const { chunks: _chunks, ...head } = payload;
          skeleton.payload = head;
        } else {
          skeleton.askAgainAt = Date.now() + ASK_AGAIN_AFTER;
        }
        this.changed();
      });
    return skeleton;
  }

  /** The page held for a URL and a level, if it is still good. */
  private fresh(url: string, level: number): Page | undefined {
    const page = this.pages.get(pageKey(url, level));
    if (page === undefined || page.dead) {
      return undefined;
    }
    if (Date.now() > page.until) {
      this.drop(page);
      return undefined;
    }
    return page;
  }

  /**
   * Starts fetching a page. `atOnce` for a click, which does not wait for a
   * turn; a page fetched ahead does when enough are on their way.
   */
  private start(
    url: string,
    level: number,
    kind: Page['kind'],
    maxAge: number,
    request: FragmentRequest | undefined,
    atOnce: boolean,
  ): Page {
    const fetching = new AbortController();
    let free: () => void = () => undefined;
    let settle: () => void = () => undefined;
    const settled = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const page: Page = {
      key: pageKey(url, level),
      url,
      level,
      kind,
      head: Promise.resolve(null),
      first: undefined,
      inParts: false,
      chunks: new Replay<FragmentChunk>(),
      settled,
      fetching,
      maxAge,
      until: Number.POSITIVE_INFINITY,
      holders: 0,
      taken: false,
      complete: false,
      dead: false,
      preloads: [],
      images: null,
      hurry: null,
    };
    fetching.signal.addEventListener(
      'abort',
      () => {
        // What has arrived in full is still good: only its request is over.
        if (!page.complete) {
          this.drop(page);
        }
      },
      { once: true },
    );

    const finish = (): void => {
      page.chunks.end();
      free();
      if (!page.complete) {
        // It broke off. What a navigation is reading ends there; nobody else gets it.
        this.drop(page);
      }
      settle();
      this.changed();
    };
    const pump = async (chunks: AsyncIterable<FragmentChunk>): Promise<void> => {
      try {
        for await (const chunk of chunks) {
          page.chunks.push(chunk);
          this.preloading(page, chunk.preloads);
          if (chunk.chunk.done === true) {
            page.complete = true;
          }
        }
      } catch {
        // Given up, or the connection went: `finish` deals with what is missing.
      }
      finish();
    };

    page.head = (async () => {
      if (!atOnce) {
        free = await this.turn(fetching.signal, (hurry) => {
          page.hurry = hurry;
        });
        page.hurry = null;
      }
      if (fetching.signal.aborted) {
        return null;
      }
      const answer =
        kind === 'content'
          ? await this.parts.content(url, fetching.signal, request, level)
          : await this.load(url, fetching.signal, request, level);
      // Of another level: from a loader, or a server, that knows of none.
      if (answer === null || fromAnotherBuild(answer) || (answer.level ?? 0) !== level) {
        return null;
      }
      const { chunks, ...first } = answer;
      this.preloading(page, 'head' in first ? first.head?.tags : undefined);
      page.inParts = chunks !== undefined;
      if (chunks === undefined) {
        page.complete = true;
      } else {
        void pump(chunks);
      }
      return first;
    })()
      .catch((error: unknown) => {
        if (atOnce && !fetching.signal.aborted) {
          // A click's own request: the navigation goes on without a fragment.
          console.warn('[platform-router] no fragment, the route is rendered here', error);
        }
        return null;
      })
      .then((first) => {
        page.first = first;
        if (first === null || !page.inParts) {
          finish();
        }
        if (first === null) {
          this.drop(page);
        } else {
          // What the server keeps for a URL is as good here as it is there:
          // the next request would be answered with the same.
          const kept = Math.max(0, (first.maxAge ?? 0) - (first.age ?? 0)) * 1000;
          const goodFor = Math.max(page.maxAge, kept);
          page.until = Date.now() + goodFor;
          // Not while a navigation reads it: `fresh` lets it go afterwards.
          setTimeout(() => {
            if (!page.taken || page.complete) {
              this.drop(page);
            }
          }, goodFor);
        }
        this.changed();
        return first;
      });

    this.pages.delete(page.key);
    this.pages.set(page.key, page);
    // For a click, which is not turned away: what nobody wants goes first, and
    // what links still want stays, even when that is one more than are kept.
    const limit = Math.max(1, this.options.speculateKept ?? KEPT);
    for (const oldest of this.pages.values()) {
      if (this.pages.size <= limit) {
        break;
      }
      if (oldest !== page && oldest.holders === 0 && (!oldest.taken || oldest.complete)) {
        this.drop(oldest);
      }
    }
    this.changed();
    return page;
  }

  /**
   * Resolves when the server may be asked for one more page, with what gives
   * the turn back. Whoever waits is handed a way to take its turn at once.
   */
  private turn(signal: AbortSignal, waits: (hurry: () => void) => void): Promise<() => void> {
    const limit = Math.max(1, this.options.speculateAtOnce ?? 4);
    return new Promise((resolve) => {
      const go = (): void => {
        this.running++;
        let given = true;
        resolve(() => {
          if (given) {
            given = false;
            this.running--;
            this.queue.shift()?.();
          }
        });
      };
      if (this.running < limit) {
        go();
        return;
      }
      this.queue.push(go);
      waits(() => {
        const index = this.queue.indexOf(go);
        if (index >= 0) {
          this.queue.splice(index, 1);
          go();
        }
      });
      signal.addEventListener(
        'abort',
        () => {
          const index = this.queue.indexOf(go);
          if (index >= 0) {
            this.queue.splice(index, 1);
            resolve(() => undefined);
          }
        },
        { once: true },
      );
    });
  }

  /** Lets a page go: nobody gets it from here any more, and what is still arriving is given up. */
  private drop(page: Page): void {
    page.dead = true;
    if (this.pages.get(page.key) === page) {
      this.pages.delete(page.key);
      this.changed();
    }
    if (!page.complete && !page.taken && !page.fetching.signal.aborted) {
      page.fetching.abort();
    }
  }

  private changed(): void {
    this.state.set({
      skeletons: [...this.skeletons]
        .filter(([, skeleton]) => skeleton.payload !== null)
        .map(([key]) => key),
      pages: [...this.pages.values()].map((page) => ({
        url: page.url,
        state: page.complete ? 'ready' : page.first == null ? 'waiting' : 'arriving',
        ...(page.level === 0 ? {} : { level: page.level }),
      })),
    });
  }
}

function primaryChild(route: ActivatedRouteSnapshot | null): ActivatedRouteSnapshot | null {
  return route?.children.find((child) => child.outlet === PRIMARY_OUTLET) ?? null;
}

/** What a page is kept under: no URL has a space in it. */
function pageKey(url: string, level: number): string {
  return level === 0 ? url : `${level} ${url}`;
}

/** The application's one `Speculation`. */
export const SPECULATION = new InjectionToken<Speculation>('SPECULATION', {
  providedIn: 'root',
  factory: () => new Speculation(),
});

/**
 * Each part as a copy of its own. Whoever takes a fragment in renames its
 * blocks in place, and what is held here is read again for the next click.
 */
async function* copies(
  chunks: AsyncIterable<FragmentChunk>,
): AsyncGenerator<FragmentChunk, void, void> {
  for await (const chunk of chunks) {
    yield structuredClone(chunk);
  }
}

/** Whether a server of another build rendered it: its components are not this page's. */
function fromAnotherBuild(payload: { build?: string }): boolean {
  return FRAGMENT_BUILD !== null && payload.build !== undefined && payload.build !== FRAGMENT_BUILD;
}

/** Whether two URLs are the same page; a `#fragment` never reaches a server. */
function sameUrl(one: string, other: string): boolean {
  const withoutHash = (url: string): string => url.split('#', 1)[0] ?? '';
  return withoutHash(one) === withoutHash(other);
}
