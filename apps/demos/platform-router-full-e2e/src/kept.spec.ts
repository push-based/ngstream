import type { APIRequestContext, APIResponse } from '@playwright/test';
import {
  answers,
  expect,
  held,
  log,
  main,
  open,
  test,
  title,
  watchFragments,
  withKeptAnswers,
  withoutFetchingAhead,
} from './demo';

/**
 * The demo's trail routes say `routeCache({ maxAge: 60 })`: the server keeps
 * what it rendered for a URL, and answers the next request for it without a
 * render. One server answers every test and every run, so a test that needs a
 * render of its own asks with `Cache-Control: no-cache`, or for a URL with a
 * query nobody else has asked for.
 */

const PARTS = 'application/x-ndjson, application/json';

/** Asks for a fragment the way the app's `fetch` does. */
const ask = (
  request: APIRequestContext,
  path: string,
  headers: Record<string, string> = {},
): Promise<APIResponse> =>
  request.get(`/_fragment${path}`, { headers: { accept: PARTS, ...headers } });

/** A query no other test and no earlier run has used: its page has not been rendered. */
const unused = (): string => `?run=${Date.now()}-${Math.random().toString(36).slice(2)}`;

test.describe('a route with routeCache()', () => {
  test('is rendered once for a URL, and sent again with its age', async ({ request }) => {
    const path = `/trail/2${unused()}`;
    const rendered = await ask(request, path, { 'x-fragment-only': 'content' });
    expect(rendered.status()).toBe(200);
    // A render may end without its last part, so nothing is to store it.
    expect(rendered.headers()['cache-control']).toBe('no-store');
    expect(rendered.headers()['age']).toBeUndefined();
    const body = await rendered.text();
    expect(JSON.parse(body.split('\n')[0] ?? '{}')).toMatchObject({ maxAge: 60 });

    const kept = await ask(request, path, { 'x-fragment-only': 'content' });
    expect(kept.status()).toBe(200);
    expect(kept.headers()['cache-control']).toBe('public, max-age=60');
    expect(Number(kept.headers()['age'])).toBeGreaterThanOrEqual(0);
    expect(kept.headers()['content-type']).toContain('application/x-ndjson');
    expect(await kept.text()).toBe(body);
  });

  test('keeps a fragment and its content apart, and whole apart from in parts', async ({
    request,
  }) => {
    const path = `/trail/3${unused()}`;
    const inParts = await ask(request, path);
    const whole = await ask(request, path, { accept: 'application/json' });
    const content = await ask(request, path, { 'x-fragment-only': 'content' });
    // Each was a render: none was answered with what another had left.
    for (const response of [inParts, whole, content]) {
      expect(response.headers()['age']).toBeUndefined();
    }
    await Promise.all([inParts.text(), whole.text(), content.text()]);

    const again = await ask(request, path, { accept: 'application/json' });
    expect(again.headers()['age']).toBeDefined();
    expect(again.headers()['content-type']).toContain('application/json');
    expect(await again.json()).toMatchObject({ url: path });
  });

  test('answers a request that comes during the render with that render', async ({ request }) => {
    const path = `/trail/5${unused()}`;
    // The trail's reports take 600 ms, so the render is under way for that long.
    const started = Date.now();
    const first = ask(request, path, { 'x-fragment-only': 'content' }).then(async (response) => ({
      body: await response.text(),
      took: Date.now() - started,
    }));
    await new Promise((resolve) => setTimeout(resolve, 250));
    const joinedAt = Date.now();
    const second = await ask(request, path, { 'x-fragment-only': 'content' });
    const body = await second.text();
    const took = Date.now() - joinedAt;

    // Not what was kept: that render had not ended. And not a render of its
    // own: it ended when the first did, 250 ms sooner than one takes.
    expect(second.headers()['age']).toBeUndefined();
    expect(body).toBe((await first).body);
    expect(took).toBeLessThan((await first).took - 100);
  });

  test('renders again for a request with Cache-Control: no-cache', async ({ request }) => {
    const path = `/trail/6${unused()}`;
    await (await ask(request, path)).text();
    expect((await ask(request, path)).headers()['age']).toBeDefined();

    const fresh = await ask(request, path, { 'cache-control': 'no-cache' });
    expect(fresh.headers()['age']).toBeUndefined();
    expect(fresh.headers()['cache-control']).toBe('no-store');
  });

  test('a route without it is rendered every time', async ({ request }) => {
    for (let time = 0; time < 2; time++) {
      const response = await ask(request, '/how');
      expect(response.status()).toBe(200);
      expect(response.headers()['cache-control']).toBe('no-store');
      expect(response.headers()['age']).toBeUndefined();
      expect(await response.json()).not.toHaveProperty('maxAge');
    }
  });
});

test.describe('a click on a page the server has kept', () => {
  test.beforeEach(({ page }) => withKeptAnswers(page));

  test('is answered without a render, and hydrates as a rendered one does', async ({
    page,
    request,
  }) => {
    await withoutFetchingAhead(page);
    // What the click asks for, rendered now: the fragment, in parts.
    await (await ask(request, '/trail/4', { 'cache-control': 'no-cache' })).text();

    await open(page, '/');
    const fragments = watchFragments(page);
    await main(page)
      .getByRole('link', { name: /Granite Steps/ })
      .click();

    await expect(title(page)).toHaveText('Granite Steps');
    expect(fragments.map((fragment) => fragment.page)).toEqual(['/trail/4']);
    const response = await fragments[0]?.request.response();
    expect(await fragments[0]?.request.allHeaders()).not.toHaveProperty('cache-control');
    expect(await response?.headerValue('age')).not.toBeNull();
    await expect(answers(page)).toHaveText(['data from the server', 'data from the server']);
    await expect(log(page).first()).toContainText('it sent what it had kept for this URL');
    await expect(log(page).first()).toContainText('API requests from the browser: 0');
    // What it shows works: the page was hydrated, not only put there.
    await main(page).getByRole('link', { name: 'All trails' }).click();
    await expect(title(page)).toHaveText('Open a trail');
  });

  test('a page fetched ahead comes from what was kept too', async ({ page, request }) => {
    await (
      await ask(request, '/trail/1', { 'x-fragment-only': 'content', 'cache-control': 'no-cache' })
    ).text();

    await open(page, '/');
    await expect(held(page).filter({ hasText: '/trail/1' })).toContainText('ready');
    await main(page)
      .getByRole('link', { name: /Larch Saddle/ })
      .click();

    await expect(title(page)).toHaveText('Larch Saddle');
    await expect(log(page).first()).toContainText('it sent what it had kept for this URL');
    await expect(log(page).first()).toContainText('API requests from the browser: 0');
  });
});
