/**
 * The wire contract between the fragment handler on the server and the
 * fragment client in the app bundle.
 */

import type { StreamChunk } from '@push-based/ngstream-core';

/** Where fragments are served: the page's own URL, behind this prefix. */
export const FRAGMENT_PREFIX = '/_fragment';

/**
 * The request header a browser names its build in, so a server of another
 * build can decline before it renders anything.
 */
export const FRAGMENT_BUILD_HEADER = 'x-fragment-build';

/**
 * The `Content-Type` of a fragment that is sent in parts: one JSON value per
 * line, the fragment first and a `FragmentChunk` for each part after it. A
 * fragment that is whole when it is sent is `application/json`.
 */
export const FRAGMENT_STREAM_TYPE = 'application/x-ndjson';

/**
 * The request header a browser asks with for less than a fragment.
 *
 *  - `resources`: the values of the route resources that load on the server
 *    only, and no markup; the answer is a `ResourcesPayload`.
 *  - `skeleton`: the routed component as it is before any of its data is
 *    there, for a route with `routeSkeleton()`; the answer is a
 *    `FragmentPayload` with `skeleton` and `mark`, as JSON.
 *  - `content`: what follows that skeleton for this URL; the answer is a
 *    `FragmentContent` on the first line, and a `FragmentChunk` on each line
 *    after it.
 */
export const FRAGMENT_ONLY_HEADER = 'x-fragment-only';

/** The two halves a fragment can be asked for in: see `FRAGMENT_ONLY_HEADER`. */
export type FragmentPart = 'skeleton' | 'content';

/**
 * The request header a browser names the skeleton in that it expects: what
 * `skeletonKey()` gave it for the URL. A server that keeps skeletons looks one
 * up by it, and so answers without a render.
 */
export const FRAGMENT_SKELETON_HEADER = 'x-fragment-skeleton';

/**
 * The request header a browser names the route level in that it wants a
 * fragment for, when that is not the root outlet's: `1` for what the outlet
 * inside the root outlet's page shows, `2` for the outlet inside that. A level
 * is counted in routed components; a route without one is no level.
 *
 * The answer is that level's component with everything inside it, and nothing
 * of the levels above it: those stay as they are in the browser.
 */
export const FRAGMENT_LEVEL_HEADER = 'x-fragment-level';

/** How deep a level a request can name: more than any application nests its outlets. */
export const MAX_FRAGMENT_LEVEL = 16;

/**
 * The level a request header names: 0 without one, null for a value that is
 * no level.
 */
export function fragmentLevelOf(header: string | null): number | null {
  if (header === null) {
    return 0;
  }
  const level = /^\d{1,2}$/.test(header) ? Number(header) : Number.NaN;
  return level <= MAX_FRAGMENT_LEVEL ? level : null;
}

/** What `platformRouterBuild()` from `@push-based/ngstream-platform-router/vite` compiles in. */
declare const __PLATFORM_ROUTER_BUILD__: string | undefined;

/**
 * The id of the build this code is part of, the same in the browser bundle and
 * the server bundle of one build; null when the app's Vite config does not have
 * `platformRouterBuild()`, and nothing is compared then.
 *
 * A fragment only fits a page of the same build: after a deployment, a tab
 * that was open before still runs the old components, and markup the new
 * server renders is not theirs to hydrate.
 */
export const FRAGMENT_BUILD: string | null =
  typeof __PLATFORM_ROUTER_BUILD__ === 'string' ? __PLATFORM_ROUTER_BUILD__ : null;

/**
 * What a render left in the document's `<head>`: the page's own part of it. A
 * navigation in the browser does not need it, since the router and the
 * component set it there themselves. A page load put together on the server
 * from a shell and a fragment does: the shell's head is no page's.
 */
export interface FragmentHead {
  /** The document's title, when the render set one. */
  title?: string;
  /**
   * The `<meta>` elements the render added, its canonical `<link>` and the
   * ones that preload something, as markup.
   */
  tags?: string[];
}

/** One routed component, rendered on the server without the page around it. */
export interface FragmentPayload {
  /** The URL the server's router ended up on: path and query. */
  url: string;
  /** The build of the server that rendered it; see `FRAGMENT_BUILD`. */
  build?: string;
  /**
   * Which route level this is, when it is not the root outlet's: see
   * `FRAGMENT_LEVEL_HEADER`. A browser only takes a fragment of the level it
   * asked for.
   */
  level?: number;
  /** The routed component's host element and everything in it. */
  markup: string;
  /**
   * The render's transfer state. Hydration data is in it under Angular's own
   * keys, numbered from zero; the rest is what the render put there, which is
   * mostly the HTTP responses it got. Under `RESOURCES_KEY`: what the
   * resources of the routes with `transferResources()` resolved to, as a list
   * of `TransferredResources`.
   */
  state: Record<string, unknown>;
  /** Event types the markup listens for, for event replay. */
  events: string[];
  /** Those of `events` that are listened for while capturing: the ones that do not bubble. */
  capture?: string[];
  /**
   * The name hydration knows the routed component's view by. A server that
   * puts the fragment into a document names it with this where the root outlet
   * is, as a render of the whole page would have. Not on a skeleton.
   */
  component?: string;
  /** What the render left in the document's head. Not on a skeleton. */
  head?: FragmentHead;
  /**
   * The stylesheets of the components in the markup, as Angular's server
   * renderer put them in `<head>`: `<style>` elements, or `<link>` elements in
   * dev. The browser adds the ones it does not have. A component inside a
   * `@defer` block is created when the block hydrates, which can be a chunk
   * load after its markup is on screen; without these it would be unstyled
   * until then.
   */
  styles?: string[];
  /**
   * Only on a fragment that is sent in parts: the requests its server was
   * still making when the markup was taken. The `@defer` blocks that wait for
   * them hold what they show meanwhile, and follow as `chunks`. The browser
   * holds its own request for each back until the server's has been answered.
   */
  pending?: string[];
  /**
   * The parts that follow, in the order the server rendered them. Not on the
   * wire as a field: the server's handler writes each on a line of its own,
   * and the browser's loader reads them off the response as they arrive. It
   * can be read once.
   */
  chunks?: AsyncIterable<FragmentChunk>;
  /**
   * Only on a skeleton: which one it is, as `skeletonKey()` names it on the
   * server. `url` is then the URL it happened to be rendered at, and there is
   * no `pending` and no `chunks`: the requests were never made.
   */
  skeleton?: string;
  /**
   * Only on a skeleton: a fingerprint of its markup and hydration data. The
   * content for a URL carries the fingerprint of the skeleton it was rendered
   * after, and only fits a skeleton with the same one.
   */
  mark?: string;
  /**
   * For how many seconds the server may keep this answer and send it again:
   * what the routes of the page say with `routeCache()`. Not there when one of
   * them says nothing, and never on a skeleton.
   */
  maxAge?: number;
  /**
   * Not on the wire: how many seconds ago the server rendered this, when what
   * it sent was an answer it had kept. `fetchFragment` reads it off the
   * response's `Age` header.
   */
  age?: number;
}

/**
 * What a fragment is without its skeleton: the first line of the answer to a
 * request with `x-fragment-only: content`. The `@defer` blocks follow, a
 * `FragmentChunk` on each line, as they do for a fragment in parts.
 */
export interface FragmentContent {
  /** The URL the server's router ended up on: path and query. */
  url: string;
  /** The build of the server that rendered it; see `FRAGMENT_BUILD`. */
  build?: string;
  /** As `FragmentPayload.level`. */
  level?: number;
  /** The fingerprint of the skeleton these parts go into; see `FragmentPayload.mark`. */
  mark: string;
  /** The requests the server was making when it took the skeleton; see `FragmentPayload.pending`. */
  pending: string[];
  /** As `FragmentPayload.maxAge`. */
  maxAge?: number;
  /** As `FragmentPayload.age`: not on the wire. */
  age?: number;
  /** The parts, as for `FragmentPayload.chunks`. Not there when the skeleton is all there is. */
  chunks?: AsyncIterable<FragmentChunk>;
}

/**
 * One part of a fragment after the first: the `@defer` blocks the server
 * rendered again when a request was answered. It is the chunk a streamed page
 * is sent, with the markup next to it and not in the document.
 */
export interface FragmentChunk {
  /**
   * The blocks that changed, by the ids the fragment's markup gave them, with
   * their hydration data, the responses they were rendered from, and the
   * requests still to come. `done` on the last one.
   */
  chunk: StreamChunk;
  /** The new markup of each block in `chunk`, by the block's id. */
  markup: Record<string, string>;
  /** Stylesheets of components that are new to the page with this part; see `FragmentPayload.styles`. */
  styles?: string[];
  /**
   * The `<link rel="preload">` elements this part's render added to the head,
   * as markup: what `NgOptimizedImage` does for an image with `priority`. A
   * document has them in front of the part, or in its head when the page was
   * kept; a page that is fetched ahead can have its images fetched by them.
   */
  preloads?: string[];
}

/**
 * Where the values of route resources are in a transfer state: a page's, and a
 * fragment's. The browser's resources start with them.
 */
export const RESOURCES_KEY = '__ngsResources__';

/** The values of one route's resources, as they travel. */
export interface TransferredResources {
  /**
   * Which route: its place among the routes with `transferResources()` that
   * the URL leads to, and its `path`. Both ends have to agree on it.
   */
  route: string;
  /** The resources' values by name, as JSON. */
  values: Record<string, unknown>;
  /**
   * For a route with `loadOn: 'server'`: the names of all its resources. The
   * browser does not run the route's `resources` function, so this is how it
   * knows them. One that is not in `values` and not in `failed` has no value.
   */
  names?: string[];
  /** Of `names`: those the server could not load, or whose value has no JSON. */
  failed?: string[];
  /**
   * Of `names`: those that were still loading when this was written, as a
   * resource that does not block can be in the first part of a streamed page
   * or fragment. The browser asks for them.
   */
  loading?: string[];
  /** Of `names`: those the route marked with `nonBlocking()`. */
  nonBlocking?: string[];
}

/**
 * What the server answers a request for values only: what the resources of the
 * routes with `loadOn: 'server'` hold at a URL.
 */
export interface ResourcesPayload {
  /** The URL the server's router ended up on: path and query. */
  url: string;
  /** One entry for each route with `loadOn: 'server'` that the URL leads to. */
  resources: TransferredResources[];
}

/**
 * What a browser sends along when it asks for a fragment: the body of a
 * `POST`. A request with nothing to send is a `GET`.
 */
export interface FragmentRequest {
  /** What the browser holds for the routes that stay on the page and send theirs. */
  resources?: TransferredResources[];
}

/** Keys Angular uses in transfer state, in a serialized view and in markup. */
export const NGH = {
  dataKey: '__nghData__',
  deferKey: '__nghDeferData__',
  /** On an element: which entries of the hydration data are its own. */
  attribute: 'ngh',
  /** On an element with listeners: the `@defer` block it is in. */
  blockAttribute: 'ngb',
  containers: 'c',
  /** In a view: the ids of the templates declared in it, by slot. */
  templates: 't',
  /** In a view inside a container: the id of the template it was made from. */
  templateId: 'i',
  blockId: 'di',
  parentBlockId: 'p',
} as const;

/** The fragment URL for a page URL (path and query, as the router has it). */
export function fragmentUrl(url: string): string {
  return FRAGMENT_PREFIX + (url.startsWith('/') ? url : `/${url}`);
}
