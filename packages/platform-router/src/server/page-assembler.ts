import {
  type PageAssembler,
  type PageRender,
  type StreamBlock,
  type StreamChunk,
  type StreamedDocumentParts,
  frameChunk,
  frameRuntime,
} from '@push-based/ngstream-core/server';
import {
  FRAGMENT_BUILD,
  FRAGMENT_BUILD_HEADER,
  FRAGMENT_LEVEL_HEADER,
  FRAGMENT_ONLY_HEADER,
  FRAGMENT_PREFIX,
  FRAGMENT_SKELETON_HEADER,
  FRAGMENT_STREAM_TYPE,
  type FragmentChunk,
  type FragmentHead,
  type FragmentPayload,
  ɵNGH as NGH,
  ɵPLATFORM_SHELL as PLATFORM_SHELL,
  ɵPlatformRouterSlot as PlatformRouterSlot,
  ɵSHELL_PATH as SHELL_PATH,
  ɵSLOT_ELEMENT as SLOT_ELEMENT,
  ɵhydrationIdOf as hydrationIdOf,
} from '@push-based/ngstream-platform-router';

type SerializedView = Record<string, unknown>;
type SerializedDeferBlock = Record<string, unknown>;

/** In a serialized view of a container: the name of the template or component a view is of. */
const TEMPLATE_ID = 'i';

/**
 * One entry of the `Server-Timing` header an assembled document is sent with:
 * `shell` and `page`, each with where it came from as its description, and how
 * long the server waited for it where that is known as the document starts.
 * The developer tools list them with the request, and the page can read them
 * off its navigation entry.
 */
function timing(name: 'shell' | 'page', from: string, waitedMs?: number): string {
  return `${name};desc="${from}"${waitedMs === undefined ? '' : `;dur=${Math.max(0, waitedMs)}`}`;
}

export interface ShellOptions {
  /**
   * For how many seconds a shell is kept before it is rendered again. A shell
   * is the root component with everything around the root outlet, and whatever
   * data that shows. Default: 300.
   */
  maxAge?: number;
  /**
   * Names the shell a URL is shown in, for an application whose shell is not
   * the same on every page: a section's own navigation, say. Each name gets a
   * shell of its own, rendered at the first URL that asks for it, so whatever
   * the shell shows by the URL has to be the same for every URL of one name.
   *
   * Default: one shell for every URL, rendered at no page's URL. What the
   * root component shows by the URL, the menu's link for the page one is on,
   * is then set by the browser when it hydrates.
   */
  vary?: (url: URL) => string;
  /**
   * How many shells are kept, and for how many URLs the handler remembers what
   * their page puts in the head. Default: 20 shells, 1000 URLs.
   */
  maxShells?: number;
}

/** One piece of a shell's `<head>`: text as it is, or an element a page can replace. */
interface HeadPiece {
  /** What tells one replaceable element from another; undefined for text. */
  key?: string;
  text: string;
}

/**
 * The application's shell: a document rendered with nothing in the root
 * outlet, cut where the page goes.
 */
export interface Shell {
  head: HeadPiece[];
  /** From `</head>` to where the page goes. */
  before: string;
  /** From behind the page to the transfer state's opening tag. */
  after: string;
  /** The transfer state's opening tag. */
  stateOpen: string;
  /** From the transfer state's closing tag to the end of what the render called the shell. */
  rest: string;
  /** The shell's transfer state, without its hydration data. */
  state: Record<string, unknown>;
  views: SerializedView[];
  /** Where in `views` the root outlet's one view is named. */
  slot: { view: number; path: string[] };
  blocks: Record<string, SerializedDeferBlock>;
  /** What a page's block ids are raised by, so they are none of the shell's. */
  blockBase: number;
  /** Whether event replay was started in the shell: something in it listens. */
  replays: boolean;
  /** The components' stylesheets the shell's head has, as markup. */
  styles: ReadonlySet<string>;
  parts: StreamedDocumentParts;
  /** When it was rendered, and until when it is used: milliseconds since the epoch. */
  at: number;
  until: number;
}

/**
 * Cuts a shell out of a render of the application with `PLATFORM_SHELL`. Null
 * when the document is not one this can put a page into: without the slot,
 * without hydration data, or with either twice.
 */
export function cutShell(parts: StreamedDocumentParts, now: number, maxAge: number): Shell | null {
  const text = parts.shell;
  const slots = [...text.matchAll(new RegExp(`<${SLOT_ELEMENT}\\b[^>]*></${SLOT_ELEMENT}>`, 'g'))];
  const slot = slots[0];
  if (slots.length !== 1 || slot === undefined) {
    return null;
  }
  const headEnd = text.search(/<\/head\s*>/i);
  const stateOpen = `<script id="${parts.init.a}-state" type="application/json">`;
  const stateAt = text.lastIndexOf(stateOpen);
  const stateEnd = stateAt === -1 ? -1 : text.indexOf('</script>', stateAt);
  if (headEnd === -1 || headEnd > slot.index || stateAt < slot.index || stateEnd === -1) {
    return null;
  }

  let state: Record<string, unknown>;
  try {
    state = JSON.parse(text.slice(stateAt + stateOpen.length, stateEnd)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const { [NGH.dataKey]: views, [NGH.deferKey]: blocks = {}, ...rest } = state;
  const slotId = hydrationIdOf(PlatformRouterSlot);
  if (!Array.isArray(views) || slotId === null || typeof blocks !== 'object' || blocks === null) {
    return null;
  }
  const places: Shell['slot'][] = [];
  views.forEach((view, index) =>
    findSlot(view, slotId, [], (path) => places.push({ view: index, path })),
  );
  const place = places[0];
  if (places.length !== 1 || place === undefined) {
    return null;
  }

  return {
    head: headPieces(text.slice(0, headEnd)),
    before: text.slice(headEnd, slot.index),
    after: text.slice(slot.index + slot[0].length, stateAt),
    stateOpen,
    rest: text.slice(stateEnd),
    state: rest,
    views: views as SerializedView[],
    slot: place,
    blocks: blocks as Record<string, SerializedDeferBlock>,
    blockBase: blockBaseOf(text, Object.keys(blocks)),
    replays: text.includes('__jsaction_bootstrap('),
    styles: new Set(
      text.slice(0, headEnd).match(/<style\b[^>]*\bng-app-id\b[^>]*>[\s\S]*?<\/style>/g) ?? [],
    ),
    parts,
    at: now,
    until: now + maxAge * 1000,
  };
}

/** Calls `found` with the path to every object in `value` that names the view of `id`. */
function findSlot(
  value: unknown,
  id: string,
  path: string[],
  found: (path: string[]) => void,
): void {
  if (value === null || typeof value !== 'object') {
    return;
  }
  if (!Array.isArray(value) && (value as Record<string, unknown>)[TEMPLATE_ID] === id) {
    found(path);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    findSlot(child, id, [...path, key], found);
  }
}

/** One more than the highest number a `@defer` block has in the shell; 0 without any. */
function blockBaseOf(text: string, ids: string[]): number {
  let base = 0;
  const count = (id: string | undefined): void => {
    const number = /^d(\d+)$/.exec(id ?? '')?.[1];
    if (number !== undefined) {
      base = Math.max(base, Number(number) + 1);
    }
  };
  ids.forEach(count);
  for (const anchor of text.matchAll(/<!--\s*ngh=(d\d+)\s*-->/g)) {
    count(anchor[1]);
  }
  return base;
}

/** What tells a `<meta>` or `<link>` in the head from the others; undefined when nothing does. */
function headKeyOf(tag: string): string | undefined {
  if (/^<title\b/i.test(tag)) {
    return 'title';
  }
  if (/^<link\b/i.test(tag)) {
    return /\brel\s*=\s*["']?canonical\b/i.test(tag) ? 'link:canonical' : undefined;
  }
  const named = /\b(name|property)\s*=\s*"([^"]*)"/i.exec(tag);
  return named === null ? undefined : `${named[1]?.toLowerCase()}:${named[2]}`;
}

/** A shell's head, in pieces: the title, each `<meta>` and the canonical link, and the text between. */
function headPieces(head: string): HeadPiece[] {
  const pieces: HeadPiece[] = [];
  let from = 0;
  for (const tag of head.matchAll(/<title\b[^>]*>[\s\S]*?<\/title\s*>|<(?:meta|link)\b[^>]*>/gi)) {
    const key = headKeyOf(tag[0]);
    if (key === undefined) {
      continue;
    }
    pieces.push({ text: head.slice(from, tag.index) }, { key, text: tag[0] });
    from = tag.index + tag[0].length;
  }
  pieces.push({ text: head.slice(from) });
  return pieces;
}

function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * A shell's head with a page's own in it: the page's title and tags in place
 * of the shell's of the same name, the rest of them and `styles` at the end.
 */
export function headWith(shell: Shell, head: FragmentHead | undefined, styles: string[]): string {
  const tags = new Map<string, string>();
  const more: string[] = [];
  if (head?.title !== undefined) {
    tags.set('title', `<title>${escapeText(head.title)}</title>`);
  }
  for (const tag of head?.tags ?? []) {
    const key = headKeyOf(tag);
    if (key === undefined || tags.has(key)) {
      more.push(tag);
    } else {
      tags.set(key, tag);
    }
  }

  let out = '';
  for (const piece of shell.head) {
    const own = piece.key === undefined ? undefined : tags.get(piece.key);
    if (own === undefined) {
      out += piece.text;
    } else {
      out += own;
      tags.delete(piece.key as string);
    }
  }
  return out + [...tags.values()].join('') + more.join('') + styles.join('');
}

/** Elements whose content is written out as it is: nothing in it is a tag. */
const RAW_TEXT = new Set([
  'script',
  'style',
  'xmp',
  'iframe',
  'noembed',
  'noframes',
  'noscript',
  'plaintext',
]);

const isSpace = (code: number): boolean =>
  code === 32 || code === 9 || code === 10 || code === 12 || code === 13;

/**
 * `markup` with every position in an `ngh` attribute raised by `views`, and
 * every `@defer` block's number, in its anchor comment and in `ngb`
 * attributes, raised by `blocks`.
 *
 * A fragment counts its views and its blocks from zero. In a document they come
 * after the shell's. The markup is Angular's server renderer's, so attribute
 * values are in double quotes with the quotes in them escaped, and a `<` in
 * text is escaped: what starts with `<` and a letter is a tag.
 */
export function rebaseMarkup(markup: string, views: number, blocks: number): string {
  if (views === 0 && blocks === 0) {
    return markup;
  }
  const length = markup.length;
  let out = '';
  let copied = 0;
  let at = 0;
  const put = (from: number, to: number, text: string): void => {
    out += markup.slice(copied, from) + text;
    copied = to;
  };

  while (at < length) {
    const open = markup.indexOf('<', at);
    if (open === -1) {
      break;
    }
    if (markup.startsWith('<!--', open)) {
      const close = markup.indexOf('-->', open + 4);
      const end = close === -1 ? length : close;
      if (blocks > 0) {
        const anchor = /^(\s*ngh=d)(\d+)(\s*)$/.exec(markup.slice(open + 4, end));
        if (anchor !== null) {
          put(open + 4, end, `${anchor[1]}${Number(anchor[2]) + blocks}${anchor[3]}`);
        }
      }
      at = close === -1 ? length : close + 3;
      continue;
    }
    const first = markup.charCodeAt(open + 1) | 32;
    if (first < 97 || first > 122) {
      // An end tag, or nothing a parser takes for a tag.
      at = open + 1;
      continue;
    }

    let i = open + 1;
    while (i < length && !isSpace(markup.charCodeAt(i)) && markup[i] !== '>' && markup[i] !== '/') {
      i++;
    }
    const element = markup.slice(open + 1, i).toLowerCase();
    while (i < length && markup[i] !== '>') {
      if (isSpace(markup.charCodeAt(i)) || markup[i] === '/') {
        i++;
        continue;
      }
      const nameAt = i;
      while (
        i < length &&
        !isSpace(markup.charCodeAt(i)) &&
        markup[i] !== '=' &&
        markup[i] !== '>' &&
        markup[i] !== '/'
      ) {
        i++;
      }
      const name = markup.slice(nameAt, i);
      while (i < length && isSpace(markup.charCodeAt(i))) {
        i++;
      }
      if (markup[i] !== '=') {
        continue;
      }
      i++;
      while (i < length && isSpace(markup.charCodeAt(i))) {
        i++;
      }
      const quote = markup[i];
      let valueAt = i;
      let valueEnd: number;
      if (quote === '"' || quote === "'") {
        valueAt = i + 1;
        const close = markup.indexOf(quote, valueAt);
        valueEnd = close === -1 ? length : close;
        i = valueEnd + 1;
      } else {
        while (i < length && !isSpace(markup.charCodeAt(i)) && markup[i] !== '>') {
          i++;
        }
        valueEnd = i;
      }
      if (name === 'ngh' && views > 0) {
        const positions = markup.slice(valueAt, valueEnd);
        if (/^[\d|]*$/.test(positions)) {
          put(
            valueAt,
            valueEnd,
            positions
              .split('|')
              .map((part) => (part === '' ? part : String(Number(part) + views)))
              .join('|'),
          );
        }
      } else if (name === 'ngb' && blocks > 0) {
        const number = /^d(\d+)$/.exec(markup.slice(valueAt, valueEnd))?.[1];
        if (number !== undefined) {
          put(valueAt, valueEnd, `d${Number(number) + blocks}`);
        }
      }
    }
    at = i + 1;
    if (RAW_TEXT.has(element)) {
      const end = new RegExp(`</${element}`, 'gi');
      end.lastIndex = at;
      const close = end.exec(markup);
      at = close === null ? length : close.index;
    }
  }
  return out + markup.slice(copied);
}

/** A block id raised by `by`: `d2` and 3 make `d5`. Anything else is left as it is. */
function raised(id: unknown, by: number): unknown {
  const number = typeof id === 'string' ? /^d(\d+)$/.exec(id)?.[1] : undefined;
  return number === undefined ? id : `d${Number(number) + by}`;
}

/** A copy of serialized views with the block ids in them raised by `by`. */
function raiseViews<T>(value: T, by: number): T {
  if (by === 0) {
    return value;
  }
  return JSON.parse(JSON.stringify(value), (key, entry: unknown) =>
    key === NGH.blockId ? raised(entry, by) : entry,
  ) as T;
}

/** A copy of `@defer` block records under ids raised by `by`, their parents' ids too. */
function raiseBlocks(
  blocks: Record<string, SerializedDeferBlock>,
  by: number,
): Record<string, SerializedDeferBlock> {
  if (by === 0) {
    return blocks;
  }
  const out: Record<string, SerializedDeferBlock> = {};
  for (const [id, block] of Object.entries(blocks)) {
    out[raised(id, by) as string] =
      NGH.parentBlockId in block
        ? { ...block, [NGH.parentBlockId]: raised(block[NGH.parentBlockId], by) }
        : block;
  }
  return out;
}

/** JSON for an inline `<script>`: as the core's own frames write it. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(
    /[<\u2028\u2029]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/** Transfer state as Angular writes it into its `<script>`. */
function stateJson(state: Record<string, unknown>): string {
  return JSON.stringify(state).replace(/</g, '\\u003C').replace(/\//g, '\\u002F');
}

/**
 * Where the page goes in a shell that is sent ahead of it, and the page as it
 * arrives behind the shell: two `<template>` elements, which show nothing.
 */
const PAGE_PLACE = '<template data-ngs-page="at"></template>';
const pageBehind = (markup: string): string => `<template data-ngs-page="in">${markup}</template>`;

/**
 * Puts the page that arrived behind the shell where it goes, or takes its
 * place away when none came, and leaves nothing of itself. It runs as the
 * parser reaches it, which is before the application starts: Angular finds
 * the document a page load in one piece would have been.
 */
const PLACE_PAGE =
  "<script>(()=>{var d=document,q=(n)=>d.querySelector('template[data-ngs-page=\"'+n+'\"]')," +
  'a=q("at"),p=q("in");if(a){if(p){a.replaceWith(p.content)}else{a.remove()}}' +
  'if(p){p.remove()}d.currentScript.remove()})()</script>';

/** What is sent of a document before the page is known. */
export interface DocumentStart {
  /**
   * The shell's head, with this page's own when it is known, and its body: up
   * to where the page goes, or all of it with a place for the page when it is
   * sent `ahead`.
   */
  text: string;
  /** Whether the whole shell is in `text`, and the page comes behind it. */
  ahead: boolean;
  /** The title that went out, to tell whether the page's is another. */
  title: string | undefined;
  /** The stylesheets that went out in the head. */
  styles: ReadonlySet<string>;
  /** The page's own tags that went out in the head, its preloads among them. */
  preloads: ReadonlySet<string>;
}

/**
 * A document's start. In front of a page that is here: everything up to where
 * it goes. `ahead` of one that is not: the whole shell, so all of it is on
 * screen while the page is rendered.
 */
export function documentStart(
  shell: Shell,
  head: FragmentHead | undefined,
  styles: string[],
  ahead = false,
): DocumentStart {
  return {
    text:
      headWith(
        shell,
        head,
        // The ones the shell's own components brought are there already.
        styles.filter((style) => !shell.styles.has(style)),
      ) +
      shell.before +
      (ahead ? PAGE_PLACE + shell.after : ''),
    ahead,
    title: head?.title,
    styles: new Set(styles),
    preloads: new Set(head?.tags ?? []),
  };
}

/**
 * The document from where the page goes to the application's scripts: the
 * page's markup, the rest of the shell, the transfer state of both, and the
 * client runtime. A fragment's chunks follow it, each framed with
 * `pageChunk()`, and the shell's `parts.tail` ends the document.
 *
 * With `page` null, the same without a page: the root outlet is left empty,
 * and the browser renders the route when it hydrates.
 *
 * Behind a start that was sent `ahead`, the shell is out already: the page
 * comes in a `<template>`, and a script puts it where it goes.
 */
export function documentMiddle(
  shell: Shell,
  page: FragmentPayload | null,
  start: DocumentStart,
): string {
  const init = shell.parts.init;
  if (page === null) {
    // The slot's view is the container's only one: without it there is none.
    const views = withSlot(shell, null);
    return (
      (start.ahead ? PLACE_PAGE : shell.after) +
      shell.stateOpen +
      stateJson({ ...shell.state, [NGH.dataKey]: views, [NGH.deferKey]: shell.blocks }) +
      shell.rest +
      shell.parts.eventContract +
      frameRuntime({ ...init, n: views.length, p: [] }) +
      `<script>__ngs.push(${scriptJson({ b: [], s: {}, p: [], done: true })})</script>` +
      shell.parts.entryScripts
    );
  }

  const {
    [NGH.dataKey]: ownViews = [],
    [NGH.deferKey]: ownBlocks = {},
    ...ownState
  } = page.state as Record<string, unknown> & {
    [NGH.dataKey]?: SerializedView[];
    [NGH.deferKey]?: Record<string, SerializedDeferBlock>;
  };
  const views = [
    ...withSlot(shell, page.component ?? null),
    ...raiseViews(ownViews, shell.blockBase),
  ];
  const pending = page.pending ?? [];
  const streamed = pending.length > 0;
  const events = page.events.length > 0;
  // What the head did not have: a page that was not known when it went out.
  const lateStyles = (page.styles ?? [])
    .filter((style) => !start.styles.has(style) && !shell.styles.has(style))
    .join('');
  // Event replay is started by the shell's own listeners. Where it has none,
  // by this, for the page's.
  const contract =
    shell.parts.eventContract !== '' || shell.replays || !events
      ? shell.parts.eventContract
      : shell.parts.standbyEventContract;
  const lateTitle =
    page.head?.title !== undefined && page.head.title !== start.title
      ? `<script>document.title=${scriptJson(page.head.title)}</script>`
      : '';
  const first: StreamChunk = {
    b: [],
    s: {},
    p: pending,
    ...(events
      ? { e: page.events, ...(page.capture === undefined ? {} : { ec: page.capture }) }
      : {}),
    ...(streamed ? {} : { done: true }),
  };

  const markup = rebaseMarkup(page.markup, shell.views.length, shell.blockBase);
  return (
    (start.ahead ? pageBehind(markup) + PLACE_PAGE : markup + shell.after) +
    shell.stateOpen +
    stateJson({
      ...shell.state,
      ...ownState,
      [NGH.dataKey]: views,
      [NGH.deferKey]: { ...shell.blocks, ...raiseBlocks(ownBlocks, shell.blockBase) },
    }) +
    shell.rest +
    lateStyles +
    lateTitle +
    contract +
    frameRuntime({ ...init, n: views.length, p: pending }) +
    (events || !streamed ? `<script>__ngs.push(${scriptJson(first)})</script>` : '') +
    shell.parts.entryScripts
  );
}

/**
 * The shell's views with the root outlet's one view named `component`, or with
 * no view there for null.
 */
function withSlot(shell: Shell, component: string | null): SerializedView[] {
  const views = [...shell.views];
  const copy = JSON.parse(JSON.stringify(views[shell.slot.view])) as SerializedView;
  views[shell.slot.view] = copy;
  const path = shell.slot.path;
  let parent: Record<string, unknown> = copy;
  for (const key of path.slice(0, -1)) {
    parent = parent[key] as Record<string, unknown>;
  }
  const last = path[path.length - 1];
  if (last === undefined) {
    return views;
  }
  if (component === null) {
    if (Array.isArray(parent)) {
      parent.splice(Number(last), 1);
    }
  } else {
    (parent[last] as Record<string, unknown>)[TEMPLATE_ID] = component;
  }
  return views;
}

/**
 * One of a fragment's later parts, as a streamed page's chunk in this shell.
 * `start` is what went out first: a preload that is in its head is not sent
 * again.
 */
export function pageChunk(shell: Shell, part: FragmentChunk, start?: DocumentStart): string {
  const by = shell.blockBase;
  const chunk: StreamChunk =
    by === 0
      ? part.chunk
      : {
          ...part.chunk,
          b: part.chunk.b.map((block): StreamBlock => ({
            ...block,
            id: raised(block.id, by) as string,
            v: raiseViews(block.v, by),
            n: raiseViews(block.n, by),
            d: raiseBlocks(block.d, by),
          })),
        };
  const markup = new Map<string, string>();
  for (const [id, text] of Object.entries(part.markup)) {
    markup.set(raised(id, by) as string, rebaseMarkup(text, 0, by));
  }
  // In front of the part's markup, which is in a `<template>`: the browser asks
  // for an image as this arrives, and not once a script has moved the part.
  const preloads = (part.preloads ?? []).filter((link) => start?.preloads.has(link) !== true);
  return frameChunk(chunk, markup, [...preloads, ...(part.styles ?? [])].join(''));
}

/** A page's head with the preloads of its later parts in it. */
function withPreloads(
  head: FragmentHead | undefined,
  preloads: readonly string[],
): FragmentHead | undefined {
  return preloads.length === 0 ? head : { ...head, tags: [...(head?.tags ?? []), ...preloads] };
}

/** A body's lines, as they arrive. The last one needs no line break behind it. */
async function* linesOf(body: ReadableStream<Uint8Array>): AsyncGenerator<string, void, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      text += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let end: number;
      while ((end = text.indexOf('\n')) !== -1) {
        const line = text.slice(0, end);
        text = text.slice(end + 1);
        if (line !== '') {
          yield line;
        }
      }
      if (done) {
        if (text !== '') {
          yield text;
        }
        return;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/**
 * Headers of a page load that are not passed on with the request for its
 * fragment: they ask for part of an answer, or for one only if it has changed,
 * and a document is neither.
 */
const NOT_FOR_THE_FRAGMENT = [
  FRAGMENT_ONLY_HEADER,
  FRAGMENT_SKELETON_HEADER,
  FRAGMENT_BUILD_HEADER,
  // A document takes the root outlet's fragment, whatever the request said.
  FRAGMENT_LEVEL_HEADER,
  'if-none-match',
  'if-modified-since',
  'if-match',
  'if-unmodified-since',
  'if-range',
  'range',
  'content-length',
  'content-type',
];

/** What a handler remembers of a URL's page, to start the next document for it at once. */
interface KnownPage {
  head: FragmentHead | undefined;
  styles: string[];
}

/** What `createPageAssembler()` needs of the handler it is part of. */
export interface PageAssemblerHost {
  /** Whether requests for this host are answered at all. */
  allows(hostname: string): boolean;
  /**
   * The fragment handler's answer to a request for a fragment in parts: from
   * its store, from a render under way, or from a render of its own.
   */
  fragment(request: Request, context: unknown): Promise<Response>;
}

/**
 * Makes the handler's `assemble`: a page load answered with a shell that is
 * kept and the page's fragment, put together as text.
 */
export function createPageAssembler(host: PageAssemblerHost, options: ShellOptions): PageAssembler {
  const maxAge = Math.max(0, options.maxAge ?? 300);
  const maxShells = Math.max(1, options.maxShells ?? 20);
  const shells = new Map<string, Shell | null>();
  /** Until when a name is known to have no shell, so it is not tried on every request. */
  const without = new Map<string, number>();
  const rendering = new Map<string, Promise<Shell | null>>();
  const known = new Map<string, KnownPage>();
  const MAX_KNOWN = 1000;

  const shellFor = async (
    name: string,
    render: PageRender,
    fresh: boolean,
    /** The URL the shell is rendered at; undefined for the request's own. */
    at: string | undefined,
  ): Promise<Shell | null> => {
    const now = Date.now();
    const kept = shells.get(name);
    if (!fresh && kept != null && kept.until > now) {
      return kept;
    }
    if (!fresh && (without.get(name) ?? 0) > now) {
      return null;
    }
    const under = rendering.get(name);
    if (under !== undefined) {
      return under;
    }
    const made = (async (): Promise<Shell | null> => {
      try {
        let parts: StreamedDocumentParts | undefined;
        const response = await render({
          ...(at === undefined ? {} : { url: at }),
          platformProviders: [{ provide: PLATFORM_SHELL, useValue: true }],
          settle: true,
          onCommit: (committed) => {
            parts = committed;
          },
        });
        // To its end, so the render is over when the shell is used.
        await response.text();
        const shell =
          response.ok && parts !== undefined ? cutShell(parts, Date.now(), maxAge) : null;
        if (shell === null) {
          console.warn(
            '[platform-router] no shell could be cut out of the page, so every page load is ' +
              'rendered whole: the routes have to be in platformRoutes(), and the application ' +
              'has to hydrate (provideClientHydration())',
          );
        }
        return shell;
      } catch (error) {
        console.error('[platform-router] the shell could not be rendered', error);
        return null;
      }
    })();
    rendering.set(name, made);
    try {
      const shell = await made;
      shells.delete(name);
      if (shell === null) {
        without.set(name, Date.now() + 60_000);
      } else {
        without.delete(name);
        if (shells.size >= maxShells) {
          const oldest = shells.keys().next();
          if (oldest.done !== true) {
            shells.delete(oldest.value);
          }
        }
        shells.set(name, shell);
      }
      return shell;
    } finally {
      rendering.delete(name);
    }
  };

  const remember = (key: string, page: FragmentPayload, preloads: readonly string[] = []): void => {
    // The next document for the URL preloads them before its page is known.
    // Only when the page is the same for everyone, as `routeCache()` says: one
    // visitor's images are nothing to ask another's browser for.
    const shared = (page.maxAge ?? 0) > 0 ? preloads : [];
    known.delete(key);
    if (known.size >= MAX_KNOWN) {
      const oldest = known.keys().next();
      if (oldest.done !== true) {
        known.delete(oldest.value);
      }
    }
    known.set(key, { head: withPreloads(page.head, shared), styles: page.styles ?? [] });
  };

  return async (request, render, context) => {
    const url = new URL(request.url);
    if (maxAge === 0 || request.method !== 'GET' || !host.allows(url.hostname)) {
      return render();
    }
    const fresh = /(^|[\s,])no-cache($|[\s,])/i.test(request.headers.get('cache-control') ?? '');
    const name = [FRAGMENT_BUILD ?? '', url.host, options.vary?.(url) ?? ''].join('\n');
    const began = Date.now();
    const shellWasKept = !fresh && (shells.get(name)?.until ?? 0) > began;
    const shell = await shellFor(
      name,
      render,
      fresh,
      // A shell of a name is for the URLs of that name, and rendered at one of them.
      options.vary === undefined ? new URL(SHELL_PATH, url).href : undefined,
    );
    if (shell === null) {
      return render();
    }
    const askedAt = Date.now();
    const shellTiming = timing(
      'shell',
      shellWasKept ? `kept; age=${Math.floor((askedAt - shell.at) / 1000)}` : 'rendered',
      askedAt - began,
    );

    const asked = new URL(`${FRAGMENT_PREFIX}${url.pathname}${url.search}`, url);
    // With the visitor's own headers: what the page reads off the request, a
    // cookie or a language, is there for the fragment's render as it would be
    // for the document's. Without the ones that ask for something else.
    const asking = new Headers(request.headers);
    for (const name of NOT_FOR_THE_FRAGMENT) {
      asking.delete(name);
    }
    asking.set('accept', FRAGMENT_STREAM_TYPE);
    const answering = host.fragment(new Request(asked, { headers: asking }), context);
    const key = `${name}\n${url.pathname}${url.search}`;
    const headers: Record<string, string> = {
      'content-type': 'text/html; charset=utf-8',
      // A document is put together for one request. What is kept is its parts.
      'cache-control': 'no-store',
    };

    /** Reads the fragment's first line: null when there is no fragment to put in. */
    const firstOf = async (
      answer: Response,
    ): Promise<{ page: FragmentPayload; rest: AsyncGenerator<string, void, void> } | null> => {
      if (answer.status !== 200 || answer.body === null) {
        await answer.body?.cancel().catch(() => undefined);
        return null;
      }
      const rest = linesOf(answer.body);
      const line = await rest.next();
      if (line.done === true) {
        return null;
      }
      const page = JSON.parse(line.value) as FragmentPayload;
      if (typeof page.markup !== 'string' || page.component === undefined) {
        await rest.return();
        return null;
      }
      // The URL the server's router ended on is another: a redirect, which a
      // page load has to make as one.
      if (page.url !== `${url.pathname}${url.search}`) {
        await rest.return();
        return null;
      }
      return { page, rest };
    };

    const encoder = new TextEncoder();
    const before = known.get(key);
    // Null when the handler had no answer: a failed render, which it reports itself.
    const answered = answering.catch((error: unknown): null => {
      console.error('[platform-router] the page could not be put into its shell', error);
      return null;
    });
    // A page the server has kept is there by the next task, and goes out with
    // its shell as one piece. Only a page that is being rendered is worth
    // sending the shell ahead of, and only for a URL that had a page the last
    // time: the first document for a URL waits, so that one without a page is
    // still answered as it always was.
    const there =
      before === undefined
        ? { answer: await answered }
        : await Promise.race([
            answered.then((answer) => ({ answer })),
            new Promise<null>((resolve) => setTimeout(resolve, 0, null)),
          ]);
    if (there !== null) {
      let got: Awaited<ReturnType<typeof firstOf>> = null;
      try {
        got = there.answer === null ? null : await firstOf(there.answer);
      } catch (error) {
        console.error('[platform-router] the page could not be put into its shell', error);
      }
      if (got === null) {
        known.delete(key);
        return render();
      }
      const { page, rest } = got;
      const pageAge = there.answer?.headers.get('age') ?? null;
      remember(key, page);
      let parts: AsyncIterable<FragmentChunk> | FragmentChunk[] = partsOf(rest, (preloads) =>
        remember(key, page, preloads),
      );
      let head = page.head;
      if (pageAge !== null) {
        // A page that was kept is here to its end, so the document's head can
        // have what its later parts preload.
        try {
          parts = await all(parts);
        } catch (error) {
          console.error('[platform-router] the page could not be put into its shell', error);
          known.delete(key);
          return render();
        }
        head = known.get(key)?.head ?? head;
      }
      const start = documentStart(shell, head, page.styles ?? []);
      const lead = start.text + documentMiddle(shell, page, start);
      return new Response(follow(lead, shell, start, parts, rest, encoder), {
        headers: {
          ...headers,
          'server-timing': [
            shellTiming,
            timing(
              'page',
              pageAge === null ? 'rendered' : `kept; age=${pageAge}`,
              Date.now() - askedAt,
            ),
          ].join(', '),
        },
      });
    }

    // Known from the last time: the shell goes out now, in front of the page.
    const start = documentStart(shell, before?.head, before?.styles ?? [], true);
    let cancelled = false;
    let rest: AsyncGenerator<string, void, void> | null = null;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(start.text));
        void (async () => {
          let got: Awaited<ReturnType<typeof firstOf>> = null;
          try {
            const answer = await answered;
            got = answer === null ? null : await firstOf(answer);
          } catch (error) {
            console.error('[platform-router] the page could not be put into its shell', error);
          }
          if (cancelled) {
            await got?.rest.return();
            return;
          }
          try {
            if (got === null) {
              // The shell is out, and no page came: the browser renders the route.
              known.delete(key);
              controller.enqueue(
                encoder.encode(documentMiddle(shell, null, start) + shell.parts.tail),
              );
              controller.close();
              return;
            }
            rest = got.rest;
            remember(key, got.page);
            controller.enqueue(encoder.encode(documentMiddle(shell, got.page, start)));
            const page = got.page;
            for await (const part of partsOf(got.rest, (more) => remember(key, page, more))) {
              if (cancelled) {
                return;
              }
              controller.enqueue(encoder.encode(pageChunk(shell, part, start)));
            }
            controller.enqueue(encoder.encode(shell.parts.tail));
            controller.close();
          } catch (error) {
            if (!cancelled) {
              console.error('[platform-router] the page ended early', error);
              try {
                // As a streamed page that fails: the document ends here, and
                // the browser's runtime lets the application fetch the rest.
                controller.close();
              } catch {
                // Already closed.
              }
            }
          }
        })();
      },
      cancel() {
        cancelled = true;
        void rest?.return();
      },
    });
    // Its shell is on its way before the page is there, so where the page
    // comes from is not known yet.
    return new Response(body, {
      headers: {
        ...headers,
        'server-timing': [shellTiming, timing('page', 'after-shell')].join(', '),
      },
    });
  };
}

/**
 * The parts on a fragment's later lines. `preloading` is told of every preload
 * in them so far, each time there are more.
 */
async function* partsOf(
  lines: AsyncIterable<string>,
  preloading: (preloads: readonly string[]) => void,
): AsyncGenerator<FragmentChunk, void, void> {
  const preloads: string[] = [];
  for await (const line of lines) {
    const part = JSON.parse(line) as FragmentChunk;
    if (part.preloads !== undefined) {
      preloads.push(...part.preloads);
      preloading(preloads);
    }
    yield part;
  }
}

async function all<T>(items: AsyncIterable<T>): Promise<T[]> {
  const list: T[] = [];
  for await (const item of items) {
    list.push(item);
  }
  return list;
}

/** A body that sends `lead`, then each of the fragment's later parts as a chunk, then the tail. */
function follow(
  lead: string,
  shell: Shell,
  start: DocumentStart,
  parts: AsyncIterable<FragmentChunk> | FragmentChunk[],
  /** The lines the parts are read from: given up with the body. */
  rest: AsyncGenerator<string, void, void>,
  encoder: TextEncoder,
): ReadableStream<Uint8Array> {
  let cancelled = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(lead));
      void (async () => {
        try {
          for await (const part of parts) {
            if (cancelled) {
              return;
            }
            controller.enqueue(encoder.encode(pageChunk(shell, part, start)));
          }
          controller.enqueue(encoder.encode(shell.parts.tail));
          controller.close();
        } catch (error) {
          if (!cancelled) {
            console.error('[platform-router] the page ended early', error);
            try {
              controller.close();
            } catch {
              // Already closed.
            }
          }
        }
      })();
    },
    cancel() {
      cancelled = true;
      void rest.return();
    },
  });
}
