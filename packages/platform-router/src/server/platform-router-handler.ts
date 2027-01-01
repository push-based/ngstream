import type { ApplicationConfig } from '@angular/core';
import { ɵisHostAllowed } from '@angular/platform-server';
import {
  FRAGMENT_BUILD,
  FRAGMENT_BUILD_HEADER,
  FRAGMENT_LEVEL_HEADER,
  FRAGMENT_ONLY_HEADER,
  FRAGMENT_PREFIX,
  FRAGMENT_SKELETON_HEADER,
  FRAGMENT_STREAM_TYPE,
  type FragmentChunk,
  type FragmentContent,
  type FragmentPayload,
  type FragmentRequest,
  ɵfragmentLevelOf as fragmentLevelOf,
} from '@push-based/ngstream-platform-router';
import type { PageAssembler } from '@push-based/ngstream-core/server';
import { type FragmentStore, type KeptFragment, createFragmentStore } from './fragment-store';
import { type ShellOptions, createPageAssembler } from './page-assembler';
import { loadRouteResources, renderFragment } from './render-fragment';

/**
 * One URL has several answers: a fragment, whole, in parts or one half of it,
 * for the root outlet or for one further down, and values only, told apart by
 * request headers. Only a skeleton and the
 * answers for a route with `routeCache()` may be stored; a cache that does is
 * told to keep them apart.
 */
const VARY = `accept, ${FRAGMENT_ONLY_HEADER}, ${FRAGMENT_BUILD_HEADER}, ${FRAGMENT_SKELETON_HEADER}, ${FRAGMENT_LEVEL_HEADER}`;

/**
 * For every answer that is not a fragment: a cache in front of the handler
 * would otherwise keep some of them by their status alone, a `204` for hours.
 */
const NOT_STORED = { 'cache-control': 'no-store', vary: VARY };

/** How many skeletons a handler keeps: one for each route, and each value a route varies by. */
const MAX_SKELETONS = 200;

interface KeptSkeleton {
  payload: FragmentPayload;
  /** When it is no longer served, in milliseconds since the epoch. */
  until: number;
}

/** How many URLs a handler remembers as not to be kept, so that their requests do not wait for each other. */
const MAX_NOT_KEPT = 1000;

/**
 * An answer that is being rendered for a route with `routeCache()`: what there
 * is of it so far, for everyone who asks meanwhile.
 */
interface Flight {
  /** The response's `Content-Type`. */
  type: string;
  /** The body so far, in the pieces it was produced in. */
  written: string[];
  /** Whether more is coming. */
  ended: boolean;
  /** Resolves when something was written or it ended; a new one after each. */
  moved: Promise<void>;
  /** Resolves when it ended, however it did. */
  landing: Promise<void>;
  /** Gives the render up: it ends here, without its last part. */
  abandon: () => void;
}

/**
 * What a runtime gives a handler next to a request. A Cloudflare Worker's
 * `ctx` is one.
 */
export interface FragmentRequestContext {
  /**
   * Keeps the request's work going after its response has ended or was given
   * up. With it, the render of a page that is to be kept goes on to its end
   * when the browser that asked has left, so the next request finds it kept.
   * Without it such a render ends with its request, as any other does.
   */
  waitUntil?(promise: Promise<unknown>): void;
}

/** What a handler holds between requests. */
interface Kept {
  skeletons: Map<string, KeptSkeleton>;
  store: FragmentStore | null;
  /**
   * The renders under way whose answer may be kept, by the key it would be
   * kept under: null once it is clear that it is not.
   */
  flights: Map<string, Promise<Flight | null>>;
  /** The keys whose render said that its route keeps nothing. */
  notKept: Set<string>;
}

export interface PlatformRouterHandlerOptions {
  /** The application's server config: the one the page is rendered with. */
  config: ApplicationConfig;
  /**
   * Hostnames the application may be served from, as for the page handler. A
   * request for any other host is refused.
   */
  allowedHosts: readonly string[];
  /**
   * How long one render may take, in milliseconds, before the request is
   * answered with an error and the browser renders the route itself. A
   * fragment that is being sent in parts ends there instead, and the browser
   * fetches what is missing. Default: 10 000.
   */
  timeoutMs?: number;
  /**
   * How much a browser may send with a request, in bytes: the values of
   * resources with `transferResources(…, { toServer: true })`. A request with
   * more is refused, and the browser asks again without them. Default: 65 536.
   */
  maxRequestBytes?: number;
  /**
   * Whether a fragment is sent in parts, in an application with
   * `provideStreamHydration()`: the routed component first, as soon as the
   * route's structure exists, then each `@defer` block when its data is in.
   * With `false` every fragment is sent whole, when its last request has been
   * answered. A request that does not accept `application/x-ndjson` is
   * answered that way in any case. Default: `true`.
   */
  stream?: boolean;
  /**
   * How long a route's skeleton may be kept, in seconds: by this handler, in
   * memory, and by the browser and whatever is in between, which the response
   * allows with `Cache-Control: public, max-age`. A skeleton that is kept
   * costs no render.
   *
   * A skeleton is kept for a route and a host, and sent to every visitor. It
   * has no API data in it, since its requests are never made, and this
   * handler's render does not see the request, so it cannot differ by cookie.
   * It does have whatever else the page shows without data, and stays as it
   * was for this long when that changes. Default: `0`, every skeleton is
   * rendered when it is asked for and sent with `no-store`.
   */
  skeletonMaxAge?: number;
  /**
   * Where the answers for routes with `routeCache()` are kept: for a URL of
   * such a route, the fragment or its content is rendered once, and sent
   * again for as long as the route says. Default: a store in this process's
   * memory, made with `createFragmentStore()`. Pass one of your own to read
   * what it did or to share it between processes; `false` keeps nothing, and
   * every request is a render.
   *
   * Only a `GET` is answered from it. A request that brings values with it
   * (`transferResources(…, { toServer: true })`) is rendered from those, and
   * one with `Cache-Control: no-cache` is rendered and kept anew.
   */
  store?: FragmentStore | false;
  /**
   * How `assemble` keeps the application's shell: for how long, and whether a
   * URL has one of its own. `false` has `assemble` render every page load
   * whole, as the page handler does without it.
   */
  shell?: ShellOptions | false;
}

/** What `createPlatformRouterHandler()` returns. */
export interface PlatformRouterHandler {
  /**
   * Answers a request for a fragment. Null for any other request, so it can
   * sit in front of the page handler.
   */
  (request: Request, context?: FragmentRequestContext): Promise<Response> | null;
  /**
   * For the page handler's `assemble` option: answers a page load with the
   * application's shell, rendered once and kept, and the page's fragment put
   * into it as text. The fragment is the one a navigation in the browser gets:
   * from the store for a route with `routeCache()`, and rendered otherwise,
   * after the shell has gone out. A URL that has no fragment is rendered as a
   * whole page.
   */
  assemble: PageAssembler;
}

/**
 * Answers fragment requests, for any runtime that speaks web `Request` and
 * `Response`: `/_fragment/detail/7?tab=cast` is the routed component of
 * `/detail/7?tab=cast`, as JSON. In an application that streams its pages the
 * answer is streamed too, a line of JSON for each part, to a request that
 * accepts `application/x-ndjson`: `fetchFragment` does, and a browser tab or a
 * loader that reads one JSON value gets the fragment whole. See `renderFragment`.
 *
 * A request with the header `x-fragment-only: resources` is answered with the
 * values of the route resources that load on the server only, and no markup:
 * what a browser asks when it needs them and no fragment is coming.
 *
 * With `x-fragment-only: skeleton` or `content` it is answered with one half
 * of the fragment, for a route with `routeSkeleton()`: what the page shows
 * before its data is there, which is the same for every URL of the route, or
 * what follows that for this URL. See `renderFragment`'s `part`. A route
 * without a skeleton answers `404`.
 *
 * For a route with `routeCache()` the answer is kept for as long as the route
 * says, by URL. A request for one that is kept is answered without a render,
 * with `Age` saying how old it is and `Cache-Control: public, max-age`. One
 * that arrives while the first render is still going is answered by that
 * render, part for part. That render is the work of the request that started
 * it: when its browser gives the request up, the render is given up too, and
 * the others end without their last part. Pass the runtime's `waitUntil` as
 * the second argument to have it go on to its end, and into the store; a
 * Cloudflare Worker has to, since its runtime stops a request's work when the
 * browser has gone.
 *
 * Returns null for a request that is not for a fragment, so it can sit in
 * front of the page handler:
 *
 * ```ts
 * fetch: (request, env, ctx) => fragments(request, ctx) ?? page.fetch(request, env)
 * ```
 */
export function createPlatformRouterHandler(
  options: PlatformRouterHandlerOptions,
): PlatformRouterHandler {
  const allowedHosts = new Set<string>(options.allowedHosts);
  const kept: Kept = {
    skeletons: new Map(),
    store: options.store === false ? null : (options.store ?? createFragmentStore()),
    flights: new Map(),
    notKept: new Set(),
  };

  const handle = (request: Request, context?: FragmentRequestContext): Promise<Response> | null => {
    const url = new URL(request.url);
    if (url.pathname !== FRAGMENT_PREFIX && !url.pathname.startsWith(`${FRAGMENT_PREFIX}/`)) {
      return null;
    }

    return respond(request, url, options, allowedHosts, kept, context);
  };

  const assemble = createPageAssembler(
    {
      allows: (hostname) => ɵisHostAllowed(hostname, allowedHosts),
      fragment: (request, context) =>
        respond(
          request,
          new URL(request.url),
          options,
          allowedHosts,
          kept,
          // What an adapter hands on of its runtime: `waitUntil`, on a Worker.
          typeof (context as FragmentRequestContext | null | undefined)?.waitUntil === 'function'
            ? (context as FragmentRequestContext)
            : undefined,
        ),
    },
    options.shell === false ? { maxAge: 0 } : (options.shell ?? {}),
  );

  return Object.assign(handle, { assemble });
}

async function respond(
  request: Request,
  url: URL,
  options: PlatformRouterHandlerOptions,
  allowedHosts: ReadonlySet<string>,
  kept: Kept,
  context: FragmentRequestContext | undefined,
): Promise<Response> {
  const { skeletons } = kept;
  // How long anyone waits for a render that is not their own. A runtime may
  // end a request's work when its browser leaves, and nothing tells the
  // requests that were waiting for it.
  const patience = (options.timeoutMs ?? 10_000) + 1000;
  if (!ɵisHostAllowed(url.hostname, allowedHosts)) {
    return new Response('Forbidden.', { status: 403, headers: NOT_STORED });
  }
  if (request.method !== 'GET' && request.method !== 'POST') {
    return new Response('Method not allowed.', {
      status: 405,
      headers: { allow: 'GET, POST', ...NOT_STORED },
    });
  }
  const page = new URL(url);
  page.pathname = url.pathname.slice(FRAGMENT_PREFIX.length) || '/';

  const only = request.headers.get(FRAGMENT_ONLY_HEADER);
  if (only === 'resources') {
    return respondWithValues(page, options);
  }
  const part = only === 'skeleton' || only === 'content' ? only : undefined;
  // Which outlet it is for: the root's, unless the request names one further down.
  const level = fragmentLevelOf(request.headers.get(FRAGMENT_LEVEL_HEADER));
  if (level === null) {
    return new Response('Not a level.', { status: 400, headers: NOT_STORED });
  }

  const build = request.headers.get(FRAGMENT_BUILD_HEADER);
  if (FRAGMENT_BUILD !== null && build !== null && build !== FRAGMENT_BUILD) {
    // A tab from before the last deployment: it renders the route itself, with
    // the components it has. Not an error, so not a status a browser logs.
    return new Response(null, { status: 204, headers: NOT_STORED });
  }

  let sent: FragmentRequest | null = null;
  if (request.method === 'POST') {
    const body = await readText(request, options.maxRequestBytes ?? 65_536);
    if (body === null) {
      return new Response('Too much.', { status: 413, headers: NOT_STORED });
    }
    try {
      // A `POST` without a body sends nothing, as a `GET` does.
      sent = body === '' ? null : (JSON.parse(body) as FragmentRequest | null);
    } catch {
      return new Response('Not JSON.', { status: 400, headers: NOT_STORED });
    }
  }

  const keepFor = part === 'skeleton' ? Math.max(0, options.skeletonMaxAge ?? 0) : 0;
  // What the browser expects to get. Only its own answer depends on it: a
  // skeleton is kept under the name the server's own router gave it.
  const named = keepFor > 0 ? request.headers.get(FRAGMENT_SKELETON_HEADER) : null;
  // By host as well: an application served from two may not look the same on both.
  const expected = named === null ? null : `${page.host} ${named}`;
  if (expected !== null) {
    const skeleton = skeletons.get(expected);
    if (skeleton !== undefined && skeleton.until > Date.now()) {
      return fragmentResponse(
        { ...skeleton.payload, url: page.pathname + page.search },
        // What is left of its time, so nothing keeps it for longer than this does.
        { maxAge: Math.max(1, Math.floor((skeleton.until - Date.now()) / 1000)) },
      );
    }
    skeletons.delete(expected);
  }

  const stream = options.stream !== false && acceptsFragmentParts(request);
  // What the answer is kept under, when it may be: a request that brings
  // values is rendered from them, and a skeleton has a store of its own.
  const key =
    kept.store === null || request.method !== 'GET' || part === 'skeleton'
      ? null
      : [
          FRAGMENT_BUILD ?? '',
          page.host,
          part ?? (stream ? 'parts' : 'whole'),
          // A level has an answer of its own, kept for as long as its own routes say.
          level === 0 ? '' : String(level),
          page.pathname + page.search,
        ].join('\n');
  if (key !== null && kept.store !== null) {
    // What a browser sends for `fetch(…, { cache: 'reload' })`: it wants a
    // render, and that render's answer is kept in place of the one there is.
    const fresh = /(^|[\s,])no-cache($|[\s,])/i.test(request.headers.get('cache-control') ?? '');
    let answer: KeptFragment | undefined;
    try {
      answer = fresh ? undefined : await kept.store.get(key);
    } catch (error) {
      console.error('[platform-router] the store could not be read, the page is rendered', error);
    }
    if (answer !== undefined && answer.until > Date.now()) {
      return keptResponse(answer);
    }
    // A render for this URL that is under way answers this request too.
    const flying = kept.flights.get(key);
    if (flying !== undefined) {
      const flight = await within(flying, patience);
      if (flight === undefined && kept.flights.get(key) === flying) {
        // Its request has gone, and the render with it.
        kept.flights.delete(key);
      }
      if (flight != null) {
        return flightResponse(flight, patience);
      }
    }
  }
  // From here to the render's first part, whoever asks for the same waits for
  // this one, unless the URL is known to keep nothing.
  let tell: ((flight: Flight | null) => void) | null = null;
  let flying: Promise<Flight | null> | null = null;
  if (key !== null && !kept.notKept.has(key) && !kept.flights.has(key)) {
    flying = new Promise<Flight | null>((resolve) => {
      tell = resolve;
    });
    kept.flights.set(key, flying);
  }
  // Takes this request's render off the list, unless another has taken its place.
  const landed = (): void => {
    if (key !== null && flying !== null && kept.flights.get(key) === flying) {
      kept.flights.delete(key);
    }
  };
  const notKept = (): void => {
    (tell as ((flight: Flight | null) => void) | null)?.(null);
    landed();
  };
  // The URL keeps nothing: the next requests for it do not wait for one another.
  const forget = (): void => {
    if (key === null) {
      return;
    }
    if (kept.notKept.size >= MAX_NOT_KEPT) {
      kept.notKept.clear();
    }
    kept.notKept.add(key);
  };

  try {
    const fragment = await renderFragment({
      config: options.config,
      url: page.href,
      timeoutMs: options.timeoutMs,
      // Whatever else it is, `ResourceTransfer` takes nothing from it.
      ...(Array.isArray(sent?.resources) ? { resources: sent.resources } : {}),
      stream,
      ...(part === undefined ? {} : { part }),
      ...(level === 0 ? {} : { level }),
    });
    if (fragment === null) {
      forget();
      notKept();
      // The browser renders the route itself, as it would without fragments.
      return new Response(part === undefined ? 'No fragment.' : `No ${part}.`, {
        status: 404,
        headers: NOT_STORED,
      });
    }

    const lifetime = Math.max(0, fragment.maxAge ?? 0);
    if (tell !== null && key !== null && kept.store !== null && lifetime > 0) {
      const store = kept.store;
      const flight = takeOff(fragment, (body) => {
        landed();
        if (body === null) {
          return;
        }
        const at = Date.now();
        void Promise.resolve()
          .then(() => store.set(key, { type: flight.type, body, at, until: at + lifetime * 1000 }))
          .catch((error: unknown) => {
            console.error('[platform-router] the store could not be written', error);
          });
      });
      (tell as (flight: Flight | null) => void)(flight);
      const waitUntil = context?.waitUntil?.bind(context);
      if (waitUntil === undefined) {
        // The render is this request's work, and ends when it is given up.
        return flightResponse(flight, patience, flight.abandon);
      }
      waitUntil(flight.landing);
      return flightResponse(flight, patience);
    }
    if (lifetime === 0) {
      forget();
    }
    notKept();

    if (keepFor > 0 && 'skeleton' in fragment && fragment.skeleton !== undefined) {
      if (skeletons.size >= MAX_SKELETONS) {
        // The one that has been there longest.
        const oldest = skeletons.keys().next();
        if (oldest.done !== true) {
          skeletons.delete(oldest.value);
        }
      }
      skeletons.set(`${page.host} ${fragment.skeleton}`, {
        payload: fragment,
        until: Date.now() + keepFor * 1000,
      });
      return fragmentResponse(fragment, { maxAge: keepFor });
    }
    return fragmentResponse(fragment);
  } catch (error) {
    notKept();
    console.error('[platform-router] render failed, the browser renders the route itself', error);
    return new Response('Fragment failed.', { status: 500, headers: NOT_STORED });
  }
}

/** What a promise resolves with, or undefined when it has not by `ms` milliseconds from now. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve, reject) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error as Error);
      },
    );
  });
}

/**
 * Starts reading what `renderFragment()` resolved with, for any number of
 * requests: the answer is for the store. `landed` is told the whole body when
 * the render got to its end, and null when it did not.
 */
function takeOff(
  fragment: FragmentPayload | FragmentContent,
  landed: (body: string | null) => void,
): Flight {
  const { chunks, ...first } = fragment;
  const inLines = chunks !== undefined || !('markup' in fragment);
  let move!: () => void;
  let land!: () => void;
  const parts = chunks?.[Symbol.asyncIterator]();
  const flight: Flight = {
    type: inLines ? `${FRAGMENT_STREAM_TYPE};charset=utf-8` : 'application/json;charset=utf-8',
    written: [inLines ? `${JSON.stringify(first)}\n` : JSON.stringify(first)],
    ended: false,
    moved: new Promise<void>((resolve) => {
      move = resolve;
    }),
    landing: new Promise<void>((resolve) => {
      land = resolve;
    }),
    abandon: () => {
      if (!flight.ended) {
        end(false);
        // Stops the render: nobody reads its parts any more.
        void parts?.return?.().catch(() => undefined);
      }
    },
  };
  const moved = (): void => {
    const told = move;
    flight.moved = new Promise<void>((resolve) => {
      move = resolve;
    });
    told();
  };
  const end = (whole: boolean): void => {
    if (flight.ended) {
      return;
    }
    flight.ended = true;
    moved();
    land();
    landed(whole ? flight.written.join('') : null);
  };

  if (parts === undefined) {
    end(true);
    return flight;
  }
  void (async () => {
    try {
      for (;;) {
        const part = await parts.next();
        if (flight.ended) {
          return;
        }
        if (part.done === true) {
          break;
        }
        flight.written.push(`${JSON.stringify(part.value)}\n`);
        moved();
      }
      end(true);
    } catch (error) {
      if (!flight.ended) {
        console.error(
          '[platform-router] render failed after its first part, the browser fetches the rest',
          error,
        );
      }
      end(false);
    }
  })();
  return flight;
}

/**
 * The response for a render that is under way: what it has produced so far,
 * and the rest as it comes. It may end without its last part, as a fragment in
 * parts may, so nothing is to store it: what is kept is sent by `keptResponse`.
 *
 * `patience` is how long it waits for the render to say anything more, in
 * milliseconds. `left` is called when the reader has gone.
 */
function flightResponse(flight: Flight, patience: number, left?: () => void): Response {
  const encoder = new TextEncoder();
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      void (async () => {
        for (let next = 0; !cancelled;) {
          // Taken before looking, so that nothing written in between is missed.
          const moved = flight.moved;
          while (next < flight.written.length) {
            controller.enqueue(encoder.encode(flight.written[next++]));
          }
          if (flight.ended) {
            break;
          }
          // `false` when it moved; a render that says nothing for this long has gone.
          if (
            (await within(
              moved.then(() => false),
              patience,
            )) !== false
          ) {
            break;
          }
        }
        if (!cancelled) {
          controller.close();
        }
      })();
    },
    cancel() {
      // The browser went on to another page.
      cancelled = true;
      left?.();
    },
  });
  return new Response(body, {
    headers: { 'content-type': flight.type, 'cache-control': 'no-store', vary: VARY },
  });
}

/** The response for an answer that was kept: all of it at once, with its age. */
function keptResponse(kept: KeptFragment): Response {
  return new Response(kept.body, {
    headers: {
      'content-type': kept.type,
      // Its whole time, and how much of it is gone: a cache in between takes
      // the one from the other.
      'cache-control': `public, max-age=${Math.max(1, Math.round((kept.until - kept.at) / 1000))}`,
      age: String(Math.max(0, Math.floor((Date.now() - kept.at) / 1000))),
      vary: VARY,
    },
  });
}

/** Answers a request for values only: no markup, and no build to compare. */
async function respondWithValues(
  page: URL,
  options: PlatformRouterHandlerOptions,
): Promise<Response> {
  try {
    const values = await loadRouteResources({
      config: options.config,
      url: page.href,
      timeoutMs: options.timeoutMs,
    });
    if (values === null) {
      return new Response('No values.', { status: 404, headers: NOT_STORED });
    }
    return new Response(JSON.stringify(values), {
      headers: {
        'content-type': 'application/json;charset=utf-8',
        // As personal as the page they are for.
        'cache-control': 'no-store',
        vary: VARY,
      },
    });
  } catch (error) {
    console.error('[platform-router] loading the values of route resources failed', error);
    return new Response('Values failed.', { status: 500, headers: NOT_STORED });
  }
}

/**
 * The request's body as text, or null when it is longer than `limit` bytes.
 * Counted as it arrives: a `content-length` is only what the sender says.
 */
async function readText(request: Request, limit: number): Promise<string | null> {
  const reader = request.body?.getReader();
  if (reader === undefined) {
    return '';
  }
  const decoder = new TextDecoder();
  let text = '';
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return text + decoder.decode();
    }
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * Whether whoever sent the request can read a fragment in parts, which is what
 * to pass `renderFragment()` as `stream`. `fetchFragment` can, and says so in
 * `Accept`; a browser tab, `curl` and a loader that reads one JSON value do
 * not, and get the fragment whole.
 *
 * `Accept` is matched as text: no `*` asks for parts.
 */
export function acceptsFragmentParts(request: Request): boolean {
  return (request.headers.get('accept') ?? '').toLowerCase().includes(FRAGMENT_STREAM_TYPE);
}

/** What `fragmentResponse()` can be told about the response. */
export interface FragmentResponseOptions {
  /**
   * For a skeleton: how long it may be kept, in seconds, by the browser and by
   * whatever is in between. The response then says `Cache-Control: public,
   * max-age`. Without it, and for anything but a skeleton, it is `no-store`.
   */
  maxAge?: number;
}

/**
 * The response for what `renderFragment()` resolved with: JSON for a fragment
 * that is whole and for a skeleton, and for a fragment in parts, or its
 * content alone, a line of JSON for each part, written as the render produces
 * them. With `Cache-Control: no-store`, since a fragment is as personal as the
 * page it is part of, unless it is a skeleton and `maxAge` says otherwise;
 * and with `Vary`, since the same URL answers a request for values only.
 */
export function fragmentResponse(
  fragment: FragmentPayload | FragmentContent,
  options: FragmentResponseOptions = {},
): Response {
  const { chunks, ...first } = fragment;
  // The content of a fragment is lines, even when one is all there is.
  const inLines = chunks !== undefined || !('markup' in fragment);
  const kept =
    'skeleton' in fragment && fragment.skeleton !== undefined && (options.maxAge ?? 0) > 0;
  return new Response(inLines ? lines(first, chunks ?? NO_CHUNKS) : JSON.stringify(first), {
    headers: {
      'content-type': inLines
        ? `${FRAGMENT_STREAM_TYPE};charset=utf-8`
        : 'application/json;charset=utf-8',
      'cache-control': kept ? `public, max-age=${Math.floor(options.maxAge ?? 0)}` : 'no-store',
      vary: VARY,
    },
  });
}

const NO_CHUNKS: AsyncIterable<FragmentChunk> = {
  [Symbol.asyncIterator]: () => ({
    next: () => Promise.resolve({ done: true, value: undefined }),
  }),
};

/**
 * A fragment that is sent in parts, as a body: one JSON value on each line,
 * the fragment first. `JSON.stringify()` leaves no line break in a value.
 *
 * The parts are not held back for a slow reader: the render goes on at its own
 * pace, as a page's does, and what it produced waits in the stream.
 */
function lines(
  first: FragmentPayload | FragmentContent,
  chunks: AsyncIterable<FragmentChunk>,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const parts = chunks[Symbol.asyncIterator]();
  let cancelled = false;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (value: unknown): void =>
        controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
      send(first);

      void (async () => {
        try {
          for (;;) {
            const part = await parts.next();
            if (cancelled) {
              return;
            }
            if (part.done === true) {
              break;
            }
            send(part.value);
          }
          controller.close();
        } catch (error) {
          if (cancelled) {
            return;
          }
          console.error(
            '[platform-router] render failed after its first part, the browser fetches the rest',
            error,
          );
          try {
            // The status is long gone, so the response ends here, without a
            // last part. The browser keeps what it has, and makes the requests
            // that were still out itself. Not `controller.error()`: what a
            // server or a proxy does with a body that fails differs, and a
            // response that ends early is read the same everywhere.
            controller.close();
          } catch {
            // The stream may already be in a terminal state.
          }
        }
      })();
    },
    cancel() {
      // The browser went on to another page: stop rendering this one.
      cancelled = true;
      void parts.return?.();
    },
  });
}
