import { type Locator, type Page, type Request, expect, test as base } from '@playwright/test';

/** What the streaming runtime keeps on `window` for the page's own response. */
interface PageStream {
  done: boolean;
}

declare global {
  interface Window {
    __ngs?: PageStream;
  }
}

/**
 * `test`, with a page that fails its test when the console has an error or a
 * warning: a hydration mismatch and a fragment that stopped arriving both end
 * up there, with the page looking right.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        problems.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
    // The demo's fonts are the one thing it asks another host for.
    await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
      route.fulfill({ contentType: 'text/css', body: '' }),
    );
    // The demo's server keeps what it rendered for a URL, and one server
    // answers every test: with this each fragment is a render of its own, in
    // parts and at the API's pace, whatever a test before it asked for.
    // Chrome sends the same by itself while a page has a route, as this one
    // has for the fonts; said here so that it does not hang on that.
    // `withKeptAnswers()` takes it back.
    await page.setExtraHTTPHeaders({ 'cache-control': 'no-cache' });

    await use(page);

    expect(problems, 'errors and warnings in the console').toEqual([]);
  },
});

export { expect };

/** The routed page: what a fragment replaces. */
export const main = (page: Page): Locator => page.getByRole('main');

/** The page's title. */
export const title = (page: Page): Locator => main(page).getByRole('heading', { level: 1 });

/** Who answered each request the page on screen made: "data from the server" or "… the browser". */
export const answers = (page: Page): Locator => main(page).locator('.tag');

/** A link in the header, which stays while the pages change. */
export const menu = (page: Page, name: string): Locator =>
  page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name });

/** The navigation log's entries, the newest first. */
export const log = (page: Page): Locator =>
  page.getByRole('complementary', { name: 'Navigation log' }).locator('ol > li');

/** Whether the page's own streamed response has ended. */
export const streamDone = (page: Page): Promise<boolean | null> =>
  page.evaluate(() => window.__ngs?.done ?? null);

/**
 * Loads a page and waits until a click is a navigation of its own: the log's
 * first entry says the router has finished the page load's navigation, and
 * `goto` returns once the streamed document has ended.
 */
export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(log(page)).toHaveCount(1);
  expect(await streamDone(page), 'the page was streamed').toBe(true);
}

/**
 * Has the page fetch nothing ahead of a click: it says the visitor asked to
 * save data, which is when the platform router's links leave the server alone.
 * For the tests of what a click does by itself.
 */
export async function withoutFetchingAhead(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      value: { saveData: true },
    });
  });
}

/**
 * Lets the server answer the page's fragment requests from what it has kept,
 * as it does for a visitor. For the tests of that.
 */
export async function withKeptAnswers(page: Page): Promise<void> {
  await page.setExtraHTTPHeaders({});
  // Not enough by itself: a page with a route has its cache off, and Chrome
  // then asks for everything with `Cache-Control: no-cache`. Fetched from
  // here, a fragment request goes out as the app wrote it.
  await page.route('**/_fragment/**', async (route) => {
    try {
      await route.fulfill({ response: await route.fetch() });
    } catch {
      // The page gave the request up, or has gone.
    }
  });
}

/** What the demo's panel lists as here for the next click: skeletons, and pages by URL. */
export const held = (page: Page): Locator =>
  page.getByRole('region', { name: 'Here for the next click' }).getByRole('listitem');

/** A request for a fragment, and how it ended: null when its response arrived whole. */
export interface FragmentRequest {
  path: string;
  /** What was asked for: the fragment, or one half of it. */
  only: 'fragment' | 'skeleton' | 'content' | 'resources';
  /** The page the request is for, with its query. */
  page: string;
  /** The route level it is for: 0 for the root outlet's page. */
  level: number;
  request: Request;
  ended: Promise<string | null>;
}

/** Every request for a fragment the page makes from here on. */
export function watchFragments(page: Page): FragmentRequest[] {
  const fragments: FragmentRequest[] = [];
  const settle = new Map<Request, (failure: string | null) => void>();
  page.on('request', (request) => {
    const url = new URL(request.url());
    const path = url.pathname;
    if (path.startsWith('/_fragment')) {
      const ended = new Promise<string | null>((resolve) => settle.set(request, resolve));
      fragments.push({
        path,
        only: (request.headers()['x-fragment-only'] ?? 'fragment') as FragmentRequest['only'],
        page: (path.slice('/_fragment'.length) || '/') + url.search,
        level: Number(request.headers()['x-fragment-level'] ?? 0),
        request,
        ended,
      });
    }
  });
  page.on('requestfinished', (request) => settle.get(request)?.(null));
  page.on('requestfailed', (request) =>
    settle.get(request)?.(request.failure()?.errorText ?? 'failed'),
  );
  return fragments;
}

/** The paths of the fragments asked for. */
export const paths = (fragments: FragmentRequest[]): string[] =>
  fragments.map((fragment) => fragment.path);

export interface FragmentResponse {
  /** `application/json` for a whole fragment, `application/x-ndjson` for one in parts. */
  type: string;
  /** One value per line: the fragment, then a part per `@defer` block that waited. */
  lines: Record<string, unknown>[];
}

/**
 * A fragment's response, read back the way the developer tools' Network panel
 * reads it. Fails when the browser gave the response up before its end: the
 * panel lists that request as cancelled and has no body to show, whatever the
 * page made of the parts it had read.
 */
export async function readBack(fragment: FragmentRequest): Promise<FragmentResponse> {
  expect(await fragment.ended, `${fragment.path}: how the request ended`).toBeNull();

  const response = await fragment.request.response();
  if (response === null) {
    throw new Error(`${fragment.path}: no response`);
  }
  const text = await response.text();
  return {
    type: (await response.headerValue('content-type')) ?? '',
    lines: text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

/** The one fragment asked for at `path`, read back. */
export async function fragmentAt(
  fragments: FragmentRequest[],
  path: string,
): Promise<FragmentResponse> {
  const matches = fragments.filter((fragment) => fragment.path === path);
  expect(matches, `requests for ${path}`).toHaveLength(1);
  return readBack(matches[0]!);
}

/** Whether a line of a fragment in parts is the last one. */
export function isLastPart(line: Record<string, unknown> | undefined): boolean {
  const chunk = line?.['chunk'];
  return typeof chunk === 'object' && chunk !== null && 'done' in chunk && chunk.done === true;
}
