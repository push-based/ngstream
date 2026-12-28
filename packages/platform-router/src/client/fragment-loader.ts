import { InjectionToken } from '@angular/core';
import {
  FRAGMENT_BUILD,
  FRAGMENT_BUILD_HEADER,
  FRAGMENT_LEVEL_HEADER,
  FRAGMENT_ONLY_HEADER,
  FRAGMENT_SKELETON_HEADER,
  FRAGMENT_STREAM_TYPE,
  type FragmentChunk,
  type FragmentContent,
  type FragmentPart,
  type FragmentPayload,
  type FragmentRequest,
  fragmentUrl,
} from '../shared/protocol';

/**
 * Fetches the fragment for a page URL (path and query), or null when there is
 * none. `signal` aborts when the navigation it is for has been given up, and,
 * for a fragment that comes in parts, when its page has gone again.
 * `request` is what goes to the server with it, when there is something to
 * send: the values of resources with `transferResources(…, { toServer: true })`.
 *
 * `level` is the route level the fragment is for, when that is not the root
 * outlet's: see `FRAGMENT_LEVEL_HEADER`. A loader that does not know of levels
 * resolves with the root outlet's fragment, which is then not used.
 *
 * A fragment that comes in parts resolves with the first of them: the rest is
 * its `chunks`, read as they arrive.
 */
export type FragmentLoader = (
  url: string,
  signal?: AbortSignal,
  request?: FragmentRequest,
  level?: number,
) => Promise<FragmentPayload | null>;

/**
 * How long a fetch waits for the server, in milliseconds. The router holds the
 * navigation while `fetchFragment` does; past this, the route is rendered
 * here. What follows the first part of a fragment that comes in parts is not
 * waited for by anyone, and has the server's own limit.
 */
export const FETCH_TIMEOUT = 10_000;

/** What a request for a fragment, or for a half of one, says of itself. */
interface Asked {
  /** Which half; the fragment, without it. */
  part?: FragmentPart;
  /** For a skeleton: the one the browser expects, as `skeletonKey()` names it. */
  skeleton?: string;
  /** The route level, when not the root outlet's. */
  level?: number;
}

/**
 * Asks the server, and resolves with its answer when that is a `200`: null for
 * anything else. Gives up when `signal` does, and when the server has not
 * begun to answer in time; the body is the caller's to read after that.
 */
async function ask(
  url: string,
  signal: AbortSignal | undefined,
  request: FragmentRequest | undefined,
  asked: Asked,
): Promise<Response | null> {
  const fetching = new AbortController();
  const giveUp = (): void => fetching.abort();
  if (signal?.aborted === true) {
    giveUp();
  } else {
    signal?.addEventListener('abort', giveUp, { once: true });
  }
  const timer = setTimeout(giveUp, FETCH_TIMEOUT);
  const send = (body?: string): Promise<Response> =>
    fetch(fragmentUrl(url), {
      ...(body === undefined ? {} : { method: 'POST', body }),
      headers: {
        accept:
          asked.part === 'skeleton'
            ? 'application/json'
            : `${FRAGMENT_STREAM_TYPE}, application/json`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(FRAGMENT_BUILD === null ? {} : { [FRAGMENT_BUILD_HEADER]: FRAGMENT_BUILD }),
        ...(asked.part === undefined ? {} : { [FRAGMENT_ONLY_HEADER]: asked.part }),
        ...(asked.skeleton === undefined ? {} : { [FRAGMENT_SKELETON_HEADER]: asked.skeleton }),
        ...(asked.level === undefined || asked.level === 0
          ? {}
          : { [FRAGMENT_LEVEL_HEADER]: String(asked.level) }),
      },
      signal: fetching.signal,
    });

  try {
    let response = await send(request === undefined ? undefined : JSON.stringify(request));
    if (request !== undefined && (response.status === 413 || response.status === 405)) {
      // More than the server takes, or a server that takes nothing: it loads
      // what was sent itself.
      response = await send();
    }
    return response.status === 200 ? response : null;
  } finally {
    clearTimeout(timer);
  }
}

/** Whether a response is one JSON value on each line. */
function isLines(response: Response): boolean {
  return (
    response.body !== null &&
    (response.headers.get('content-type') ?? '').startsWith(FRAGMENT_STREAM_TYPE)
  );
}

/**
 * Notes on an answer how old it is, when the server sent one it had kept: it
 * says so with `Age`, which no render's answer has.
 */
function aged<T extends { age?: number }>(answer: T, response: Response): T {
  const age = response.headers.get('age');
  const seconds = age === null ? Number.NaN : Number(age);
  if (Number.isFinite(seconds) && seconds >= 0) {
    answer.age = seconds;
  }
  return answer;
}

/** Asks the server for the fragment: what `FRAGMENT_LOADER` does unless told otherwise. */
export const fetchFragment: FragmentLoader = async (url, signal, request, level) => {
  const response = await ask(url, signal, request, { level });
  if (response === null) {
    return null;
  }
  if (response.body === null || !isLines(response)) {
    return aged((await response.json()) as FragmentPayload, response);
  }

  const lines = readLines(response.body);
  const first = await lines.next();
  if (first.done === true) {
    return null;
  }
  const payload = aged(JSON.parse(first.value) as FragmentPayload, response);
  payload.chunks = readChunks(lines);
  return payload;
};

/** A response body, a line at a time. When reading stops early, so does the response. */
async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string, void, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
      for (let end = rest.indexOf('\n'); end >= 0; end = rest.indexOf('\n')) {
        const line = rest.slice(0, end);
        rest = rest.slice(end + 1);
        if (line !== '') {
          yield line;
        }
      }
      if (done) {
        break;
      }
    }
    if (rest.trim() !== '') {
      yield rest;
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

/** The lines after a fragment's first: a part on each. */
async function* readChunks(
  lines: AsyncIterable<string>,
): AsyncGenerator<FragmentChunk, void, void> {
  for await (const line of lines) {
    yield JSON.parse(line) as FragmentChunk;
  }
}

/**
 * How fragments are fetched. The default asks the server each time; provide
 * another to answer from somewhere else, such as what a prefetch has already
 * brought in.
 */
export const FRAGMENT_LOADER = new InjectionToken<FragmentLoader>('FRAGMENT_LOADER', {
  providedIn: 'root',
  factory: () => fetchFragment,
});

/**
 * Fetches a fragment in its two halves, for a route with `routeSkeleton()`:
 * what `FRAGMENT_PARTS_LOADER` is. Either resolves with null when the server
 * has none, and the page is then fetched as one fragment.
 */
export interface FragmentPartsLoader {
  /**
   * The skeleton of the page at `url`: the same for every URL that leads to
   * its route. `key` is the one the browser expects, as `skeletonKey()` names
   * it; an answer for another one is not used. `level` is the route level it
   * is of, when not the root outlet's.
   */
  skeleton(
    url: string,
    key: string,
    signal?: AbortSignal,
    level?: number,
  ): Promise<FragmentPayload | null>;
  /**
   * What follows that skeleton for `url`. It resolves with what the server
   * says first, which is which skeleton the parts fit and which requests it is
   * making; the parts are its `chunks`, read as they arrive.
   */
  content(
    url: string,
    signal?: AbortSignal,
    request?: FragmentRequest,
    level?: number,
  ): Promise<FragmentContent | null>;
}

/** Asks the server for each half: what `FRAGMENT_PARTS_LOADER` does unless told otherwise. */
export const fetchFragmentParts: FragmentPartsLoader = {
  async skeleton(url, key, signal, level) {
    const response = await ask(url, signal, undefined, { part: 'skeleton', skeleton: key, level });
    return response === null ? null : ((await response.json()) as FragmentPayload);
  },

  async content(url, signal, request, level) {
    const response = await ask(url, signal, request, { part: 'content', level });
    if (response === null || response.body === null || !isLines(response)) {
      // Something that does not know the header answered with a whole fragment.
      void response?.body?.cancel().catch(() => undefined);
      return null;
    }
    const lines = readLines(response.body);
    const first = await lines.next();
    if (first.done === true) {
      return null;
    }
    const content = aged(JSON.parse(first.value) as FragmentContent, response);
    content.chunks = readChunks(lines);
    return content;
  },
};

/**
 * How the two halves of a fragment are fetched. The default asks the server
 * each time; provide another where `FRAGMENT_LOADER` has another, so all three
 * requests go the same way. One whose functions resolve with null turns
 * skeletons off: every page is then fetched as one fragment.
 */
export const FRAGMENT_PARTS_LOADER = new InjectionToken<FragmentPartsLoader>(
  'FRAGMENT_PARTS_LOADER',
  { providedIn: 'root', factory: () => fetchFragmentParts },
);
