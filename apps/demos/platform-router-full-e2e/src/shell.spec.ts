import type { APIRequestContext, APIResponse } from '@playwright/test';
import { answers, expect, log, main, menu, open, streamDone, test, title } from './demo';

/**
 * The demo's Worker hands its page requests to the platform router's
 * `assemble`: a page load is the application's shell, rendered once and kept,
 * with the page's fragment put into it. The response says what it was made of
 * in `Server-Timing`: a `shell` and a `page`, each `rendered` or `kept`.
 *
 * One server answers every test and every run. A test that needs a URL nobody
 * has asked for adds a query of its own, and one that needs a render asks with
 * `Cache-Control: no-cache`, which is also what the tests' browser sends with
 * every request: see the `page` fixture.
 */

/** A query no other test and no earlier run has used: its page has not been rendered. */
const unused = (): string => `?run=${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** What a response's `Server-Timing` says each part came from. */
function madeOf(response: APIResponse): { shell?: string; page?: string } {
  const made: Record<string, string> = {};
  for (const [, name, from] of (response.headers()['server-timing'] ?? '').matchAll(
    /(\w+);desc="([^"]*)"/g,
  )) {
    if (name !== undefined && from !== undefined) {
      made[name] = from;
    }
  }
  return made;
}

/** Has the server render its shell now, so the requests after this one find it kept. */
const withShell = async (request: APIRequestContext): Promise<void> => {
  const response = await request.get('/how', { headers: { 'cache-control': 'no-cache' } });
  expect(madeOf(response).shell).toBe('rendered');
  await response.text();
};

const KEPT = /^kept; age=\d+$/;

test.describe('a page load', () => {
  test('is the kept shell with the page put into it', async ({ request }) => {
    await withShell(request);

    const response = await request.get(`/how${unused()}`);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('text/html');
    // Put together for this request: nothing is to store it.
    expect(response.headers()['cache-control']).toBe('no-store');
    const made = madeOf(response);
    expect(made.shell).toMatch(KEPT);
    expect(made.page).toBe('rendered');

    const html = await response.text();
    // The shell, from the render that was kept.
    expect(html).toContain('<app-root');
    expect(html).toContain('aria-label="Pages"');
    // The page, where the shell had its placeholder.
    expect(html).toContain('<demo-how');
    expect(html).not.toContain('platform-router-slot');
    // One document: one of each.
    expect(html.match(/<demo-how\b/g)).toHaveLength(1);
    expect(html.match(/<\/html>/g)).toHaveLength(1);
  });

  test("has the page's own title in its head, not the shell's", async ({ request }) => {
    await withShell(request);

    for (const [path, name] of [
      ['/how', 'How it works'],
      ['/trail/2', 'A trail'],
      ['/', 'Trails'],
    ] as const) {
      const html = await (await request.get(`${path}${unused()}`)).text();
      const head = html.slice(0, html.indexOf('</head>'));
      expect(head.match(/<title>[^<]*<\/title>/g), path).toEqual([
        `<title>${name} · platform router demo</title>`,
      ]);
    }
  });

  test("has a shell that is no page's, and the browser marks the page in its menu", async ({
    page,
    request,
  }) => {
    await withShell(request);
    // In the shell as it is kept, the menu marks no page: it was rendered at none.
    const html = await (await request.get(`/today${unused()}`)).text();
    expect(html).not.toContain('aria-current');

    for (const [path, link] of [
      ['/today', 'Today'],
      ['/how', 'How it works'],
      ['/', 'Trails'],
    ] as const) {
      await open(page, path);
      await expect(menu(page, link)).toHaveAttribute('aria-current', 'page');
      await expect(
        page.getByRole('navigation', { name: 'Pages' }).locator('[aria-current]'),
      ).toHaveCount(1);
    }
  });

  test('of a page the server has kept is answered without a render', async ({ request }) => {
    await withShell(request);
    const path = `/trail/2${unused()}`;

    // The trail's reports take 600 ms, and the document is open until they are in.
    let started = Date.now();
    const rendered = await request.get(path);
    const html = await rendered.text();
    const renderedIn = Date.now() - started;
    expect(madeOf(rendered).page).toBe('rendered');
    expect(html).toContain('Three Tarns');

    started = Date.now();
    const kept = await request.get(path);
    const again = await kept.text();
    const keptIn = Date.now() - started;
    expect(madeOf(kept).shell).toMatch(KEPT);
    expect(madeOf(kept).page).toMatch(KEPT);
    // The same parts, so the same document.
    expect(again).toBe(html);
    expect(renderedIn).toBeGreaterThanOrEqual(500);
    expect(keptIn).toBeLessThan(300);
  });

  test("is put together from a fragment's answer when only that was asked for", async ({
    request,
  }) => {
    await withShell(request);
    const path = `/trail/4${unused()}`;
    // What a link in view asks for is not this: the fragment in parts is what
    // a click asks for, and what a document is made of.
    await (
      await request.get(`/_fragment${path}`, { headers: { accept: 'application/x-ndjson' } })
    ).text();

    const response = await request.get(path);
    expect(madeOf(response).page).toMatch(KEPT);
    expect(await response.text()).toContain('Granite Steps');
  });

  test('asked for with no-cache has its shell and its page rendered again', async ({ request }) => {
    await withShell(request);
    const path = `/trail/3${unused()}`;
    await (await request.get(path)).text();

    const fresh = await request.get(path, { headers: { 'cache-control': 'no-cache' } });
    expect(madeOf(fresh).shell).toBe('rendered');
    expect(madeOf(fresh).page).not.toMatch(KEPT);
    await fresh.text();

    // And both are kept from that render on.
    const after = madeOf(await request.get(path));
    expect(after.shell).toMatch(KEPT);
    expect(after.page).toMatch(KEPT);
  });

  test('preloads the image that comes with its data', async ({ request }) => {
    await withShell(request);
    const path = `/picture/1${unused()}`;
    const preload = /<link(?=[^>]*rel="preload")[^>]*favicon\.svg\?trail=1[^>]*>/g;

    // Not known when the head went out: it is in front of the part the image
    // is in, whose `<template>` the browser does not look into.
    const rendered = await (await request.get(path)).text();
    expect(rendered.match(preload)).toHaveLength(1);
    expect(rendered.search(preload)).toBeGreaterThan(rendered.indexOf('</head>'));
    expect(rendered.search(preload)).toBeLessThan(rendered.indexOf('<template data-ngs='));

    // Known from the start for a page that was kept.
    const kept = await request.get(path);
    expect(madeOf(kept).page).toMatch(KEPT);
    const html = await kept.text();
    expect(html.match(preload)).toHaveLength(1);
    expect(html.search(preload)).toBeLessThan(html.indexOf('</head>'));
  });

  test('to a URL that redirects is rendered whole, as it was before', async ({ request }) => {
    await withShell(request);

    // No route: the app's `**` sends it to the trails.
    const response = await request.get(`/no/such/page${unused()}`);
    expect(response.status()).toBe(200);
    expect(response.headers()['server-timing']).toBeUndefined();
    const html = await response.text();
    expect(html).toContain('<demo-catalog');
    expect(html).not.toContain('platform-router-slot');
  });
});

test.describe('a page that waits for its data', () => {
  /** A response read as it arrives: what had come by the first read, and all of it. */
  async function inPieces(
    url: string,
  ): Promise<{ made: string; first: string; firstAfter: number; all: string; allAfter: number }> {
    const started = Date.now();
    const response = await fetch(url);
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let first: string | null = null;
    let firstAfter = 0;
    let all = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      all += decoder.decode(value, { stream: true });
      if (first === null) {
        first = all;
        firstAfter = Date.now() - started;
      }
    }
    return {
      made: response.headers.get('server-timing') ?? '',
      first: first ?? '',
      firstAfter,
      all,
      allAfter: Date.now() - started,
    };
  }

  test('is not waited for by its shell, from the second page load on', async ({
    request,
    baseURL,
  }) => {
    await withShell(request);
    // The page's data takes 400 ms, and the router waits for it.
    const url = new URL(`/today${unused()}`, baseURL).href;

    // The first document for a URL waits for its page: whether the URL has
    // one is not known before.
    const waited = await inPieces(url);
    expect(waited.made).toContain('page;desc="rendered"');
    expect(waited.first).toContain('<demo-today');
    expect(waited.firstAfter).toBeGreaterThanOrEqual(350);

    const ahead = await inPieces(url);
    expect(ahead.made).toContain('shell;desc="kept; age=');
    expect(ahead.made).toContain('page;desc="after-shell"');
    // The whole shell is here before the page is rendered: the head with the
    // page's title, the menu above the page, and the log and the footer below it …
    expect(ahead.firstAfter).toBeLessThan(200);
    expect(ahead.first).toContain('<title>Open today · platform router demo</title>');
    expect(ahead.first).toContain('aria-label="Pages"');
    expect(ahead.first).toContain('aria-label="Navigation log"');
    expect(ahead.first).toContain('</app-root>');
    expect(ahead.first).not.toContain('<demo-today');
    // … and the page follows in the same response, to be put where it goes.
    expect(ahead.allAfter).toBeGreaterThanOrEqual(350);
    expect(ahead.all).toContain('<template data-ngs-page="in"><demo-today');
    expect(ahead.all).toContain('Larch Saddle');
    expect(ahead.all.match(/<\/html>/g)).toHaveLength(1);
  });

  test('is put into a shell that is on screen already', async ({ page }) => {
    // When each first was in the document, by the page's own clock.
    await page.addInitScript(() => {
      const seen: Record<string, number> = {};
      (window as unknown as { __seen: Record<string, number> }).__seen = seen;
      new MutationObserver(() => {
        for (const [name, selector] of [
          ['footer', 'footer.bottom'],
          ['page', 'main demo-today'],
        ] as const) {
          if (!(name in seen) && document.querySelector(selector) !== null) {
            seen[name] = performance.now();
          }
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await open(page, '/today');
    await open(page, '/today');

    const seen = await page.evaluate(
      () => (window as unknown as { __seen: Record<string, number> }).__seen,
    );
    // The footer is behind the page in the document, and was there long before it.
    expect(seen['page']! - seen['footer']!).toBeGreaterThan(200);
    // Nothing is left of how the page got there.
    await expect(page.locator('template[data-ngs-page]')).toHaveCount(0);
    await expect(main(page).locator('demo-today')).toHaveCount(1);
  });

  test('hydrates in a shell that went out before it', async ({ page }) => {
    // Twice: the second document is the one whose shell goes ahead.
    await open(page, '/today');
    const response = await page.goto('/today');
    expect(await response?.headerValue('server-timing')).toContain('page;desc="after-shell"');
    await expect(log(page)).toHaveCount(1);
    expect(await streamDone(page)).toBe(true);

    await expect(title(page)).toHaveText('Open today');
    await expect(page).toHaveTitle('Open today · platform router demo');
    await expect(main(page).getByRole('listitem')).toHaveCount(6);
    await expect(answers(page)).toHaveText(['data from the server']);
    await expect(log(page).first()).toContainText('before this page was ready');
    await expect(log(page).first()).toContainText('API requests from the browser: 0');

    // The shell's links and the page's are both the app's: each is a navigation in it.
    await main(page).getByRole('link', { name: 'Three Tarns' }).click();
    await expect(title(page)).toHaveText('Three Tarns');
    await expect(log(page).first().locator('.tag')).toHaveText('fragment');
    await menu(page, 'Today').click();
    await expect(title(page)).toHaveText('Open today');
  });

  test('comes as a fragment with its data when a link leads to it', async ({ page }) => {
    await open(page, '/how');
    await menu(page, 'Today').click();

    await expect(title(page)).toHaveText('Open today');
    await expect(answers(page)).toHaveText(['data from the server']);
    await expect(log(page).first().locator('.tag')).toHaveText('fragment');
    // The route's resource started with the value the fragment brought.
    await expect(log(page).first()).toContainText('API requests from the browser: 0');
  });
});

test.describe('a page load in the browser', () => {
  test('says in the log what the server kept of it', async ({ page }) => {
    // A visitor's request, without the tests' `no-cache`: fetched from here,
    // the document goes out as a browser without a route would ask for it.
    await page.setExtraHTTPHeaders({});
    await page.route(
      (url) => url.pathname === '/trail/5',
      async (route) => route.fulfill({ response: await route.fetch() }),
    );

    await open(page, '/trail/5');
    const response = await page.goto('/trail/5');
    const made = (await response?.headerValue('server-timing')) ?? '';
    expect(made).toContain('shell;desc="kept; age=');
    expect(made).toContain('page;desc="kept; age=');
    await expect(log(page)).toHaveCount(1);

    await expect(title(page)).toHaveText('Heron Marsh Boardwalk');
    await expect(answers(page)).toHaveText(['data from the server', 'data from the server']);
    await expect(log(page).first()).toContainText('API requests from the browser: 0');
    // Hydrated, not only shown: the button's listener is attached.
    await main(page).getByRole('button', { name: 'Save this trail' }).click();
    await expect(main(page).getByRole('button', { name: 'Saved' })).toBeVisible();
  });
});
