import type { APIRequestContext, APIResponse, Locator, Page } from '@playwright/test';
import {
  type FragmentRequest,
  answers,
  expect,
  held,
  isLastPart,
  log,
  main,
  menu,
  open,
  readBack,
  test,
  title,
  watchFragments,
  withKeptAnswers,
  withoutFetchingAhead,
} from './demo';

/**
 * The demo's `region/:slug` route is a page with pages inside it: its
 * component has a `<platform-router-outlet />` of its own, and two routes go
 * there. That outlet is route level 1; the root outlet is level 0. A click
 * that keeps the region's page asks the server for level 1 alone.
 */

const FROM_SERVER = 'data from the server';
const FROM_BROWSER = 'data from the browser';
const PARTS = 'application/x-ndjson, application/json';
const INSIDE = 'Only the page inside this one was asked for';

/** Asks for a fragment the way the app's `fetch` does, for a level when one is given. */
const ask = (
  request: APIRequestContext,
  path: string,
  level?: number,
  headers: Record<string, string> = {},
): Promise<APIResponse> =>
  request.get(`/_fragment${path}`, {
    headers: {
      accept: PARTS,
      ...(level === undefined ? {} : { 'x-fragment-level': String(level) }),
      ...headers,
    },
  });

/** A query no other test and no earlier run has used: its page has not been rendered. */
const unused = (): string => `?run=${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** The first line of a fragment's answer. */
const first = async (response: APIResponse): Promise<Record<string, unknown>> =>
  JSON.parse((await response.text()).split('\n')[0] ?? '{}') as Record<string, unknown>;

/** The region's page: what stays when a click changes the page inside it. */
const region = (page: Page): Locator => main(page).locator('demo-region');

/** A link from one inner page to the other. */
const inside = (page: Page, name: string): Locator =>
  page.getByRole('navigation', { name: 'In this region' }).getByRole('link', { name });

/** What the region's page has counted: it starts over when the page is created again. */
const counted = (page: Page): Locator => region(page).locator('.save span');

/** The requests for fragments of region pages, as `page level only`. */
const asked = (fragments: FragmentRequest[]): string[] =>
  fragments
    .filter((fragment) => fragment.page.startsWith('/region/'))
    .map((fragment) => `${fragment.page} ${fragment.level} ${fragment.only}`);

/**
 * Marks the region's page as it is now, and says later whether the element on
 * the page is still that one.
 */
async function markRegion(page: Page): Promise<() => Promise<boolean>> {
  await region(page).evaluate((element) => {
    (window as unknown as { __region: Element }).__region = element;
  });
  return () =>
    page.evaluate(() => {
      const marked = (window as unknown as { __region: Element }).__region;
      return marked.isConnected && marked === document.querySelector('demo-region');
    });
}

test.describe('a fragment for one route level', () => {
  test('is that level’s component, and nothing of the page around it', async ({ request }) => {
    const whole = await ask(request, '/region/north-range/huts');
    expect(whole.status()).toBe(200);
    const page = await first(whole);
    expect(page['level']).toBeUndefined();
    expect(page['markup']).toMatch(/^<demo-region[ >]/);
    expect(page['markup']).toContain('<demo-region-huts');
    // What a document needs of the root outlet's page.
    expect(typeof page['component']).toBe('string');

    const inner = await ask(request, '/region/north-range/huts', 1);
    expect(inner.status()).toBe(200);
    expect(inner.headers()['vary']).toContain('x-fragment-level');
    const level = await first(inner);
    expect(level).toMatchObject({ url: '/region/north-range/huts', level: 1 });
    expect(level['markup']).toMatch(/^<demo-region-huts[ >]/);
    expect(level['markup']).toContain('Saddle Hut');
    expect(level['markup']).not.toContain('This part stays');
    expect(level['component']).toBeUndefined();
    expect(level['head']).toBeUndefined();
  });

  test('has none where the URL does not go that deep, or the level is none', async ({
    request,
  }) => {
    expect((await ask(request, '/region/north-range', 2)).status()).toBe(404);
    expect((await ask(request, '/today', 1)).status()).toBe(404);
    for (const level of ['x', '-1', '1.5', '99']) {
      const refused = await request.get('/_fragment/today', {
        headers: { accept: PARTS, 'x-fragment-level': level },
      });
      expect(refused.status(), level).toBe(400);
      expect(refused.headers()['cache-control']).toBe('no-store');
    }
    // Level 0 is the root outlet's, said or not.
    const root = await first(await ask(request, '/today', 0));
    expect(root['level']).toBeUndefined();
    expect(root['markup']).toMatch(/^<demo-today[ >]/);
  });

  test('is kept by itself, for as long as its own routes say', async ({ request }) => {
    const path = `/region/foothills${unused()}`;
    const rendered = await ask(request, path, 1);
    expect(rendered.headers()['cache-control']).toBe('no-store');
    // The inner route says five minutes; the region's page, one.
    expect(await first(rendered)).toMatchObject({ level: 1, maxAge: 300 });
    const kept = await ask(request, path, 1);
    expect(kept.headers()['cache-control']).toBe('public, max-age=300');
    expect(Number(kept.headers()['age'])).toBeGreaterThanOrEqual(0);
    expect(await first(kept)).toMatchObject({ level: 1 });

    // The root outlet's page at the same URL is another answer, with the
    // shortest time of the two routes in it.
    const whole = await ask(request, path);
    expect(whole.headers()['age']).toBeUndefined();
    const page = await first(whole);
    expect(page['level']).toBeUndefined();
    expect(page['maxAge']).toBe(60);
    expect(page['markup']).toMatch(/^<demo-region[ >]/);
  });

  test('is not kept when its route does not say so, whatever the page around it says', async ({
    request,
  }) => {
    const path = `/region/foothills/huts${unused()}`;
    for (const level of [1, 0]) {
      await ask(request, path, level);
      const again = await ask(request, path, level);
      expect(again.headers()['cache-control'], `level ${level}`).toBe('no-store');
      expect(again.headers()['age'], `level ${level}`).toBeUndefined();
    }
  });

  test('has a skeleton of its own, the same for every region', async ({ request }) => {
    const skeleton = async (path: string) => {
      const response = await ask(request, path, 1, { 'x-fragment-only': 'skeleton' });
      expect(response.status(), path).toBe(200);
      return (await response.json()) as Record<string, unknown>;
    };
    const one = await skeleton('/region/north-range');
    const other = await skeleton('/region/lowlands');
    expect(one).toMatchObject({ level: 1, skeleton: '#1/region/:slug' });
    expect(one['markup']).toMatch(/^<demo-region-trails[ >]/);
    expect(one['markup']).toBe(other['markup']);
    expect(one['mark']).toBe(other['mark']);

    const content = await first(
      await ask(request, '/region/lowlands', 1, { 'x-fragment-only': 'content' }),
    );
    expect(content).toMatchObject({ level: 1, mark: one['mark'] });
  });

  test('gives the page around it no skeleton: that one shows the region’s name', async ({
    request,
  }) => {
    // Only the inner route says `routeSkeleton()`, and it speaks for itself.
    const whole = await ask(request, '/region/north-range', 0, { 'x-fragment-only': 'skeleton' });
    expect(whole.status()).toBe(404);
  });
});

test.describe('a click that keeps the page around it', () => {
  test('asks for the inner page alone, and the region’s page stays', async ({ page }) => {
    await withoutFetchingAhead(page);
    const fragments = watchFragments(page);
    await open(page, '/region/north-range');
    await expect(answers(page)).toHaveText([FROM_SERVER]);
    await region(page).getByRole('button', { name: 'Count a click' }).click();
    await region(page).getByRole('button', { name: 'Count a click' }).click();
    await expect(counted(page)).toContainText('2 counted');
    const same = await markRegion(page);

    await inside(page, 'Huts').click();

    await expect(main(page).getByRole('heading', { name: 'Huts' })).toBeVisible();
    await expect(page).toHaveTitle(/^Huts of a region/);
    await expect(title(page)).toHaveText('North range');
    expect(await same(), 'the region’s page is the element it was').toBe(true);
    await expect(counted(page)).toContainText('2 counted');
    await expect(inside(page, 'Huts')).toHaveAttribute('aria-current', 'page');
    await expect(inside(page, 'Trails')).not.toHaveAttribute('aria-current');

    const entry = log(page).first();
    await expect(entry.locator('.tag')).toHaveText('fragment');
    await expect(entry).toContainText(INSIDE);
    await expect(entry).toContainText('API requests from the browser: 0');
    await expect(answers(page)).toHaveText([FROM_SERVER]);
    expect(asked(fragments)).toEqual(['/region/north-range/huts 1 fragment']);
    const sent = await readBack(fragments[0]!);
    expect(sent.lines[0]).toMatchObject({ level: 1 });
    expect(sent.lines[0]?.['markup']).toMatch(/^<demo-region-huts[ >]/);

    // The inner page is live: its listener runs.
    const huts = main(page).locator('demo-region-huts');
    await expect(huts.locator('.cards > li')).toHaveCount(3);
    await huts.getByRole('button', { name: 'Only huts with a free bed' }).click();
    await expect(huts.locator('.cards > li')).toHaveCount(2);
  });

  test('leaves the window where it was scrolled to', async ({ page }) => {
    // The app scrolls to the top on a navigation; the two links say `scroll="manual"`.
    await page.setViewportSize({ width: 1280, height: 480 });
    await withoutFetchingAhead(page);
    await open(page, '/region/north-range');
    await expect(answers(page)).toHaveText([FROM_SERVER]);
    // Down to the two links, a little below the window's top.
    await inside(page, 'Huts').evaluate((link) =>
      window.scrollTo(0, link.getBoundingClientRect().top + window.scrollY - 100),
    );
    const before = await page.evaluate(() => Math.round(window.scrollY));
    expect(before).toBeGreaterThan(100);

    await inside(page, 'Huts').click();
    await expect(main(page).getByRole('heading', { name: 'Huts' })).toBeVisible();
    expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(before);
    await expect(inside(page, 'Huts')).toBeInViewport();

    // Back to the shorter inner page from the end of the taller one: the place for an inner
    // page keeps its height, so the document is no shorter and the browser moves nothing.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const atTheEnd = await page.evaluate(() => Math.round(window.scrollY));
    expect(atTheEnd).toBeGreaterThan(before);
    await inside(page, 'Trails').evaluate((link: HTMLElement) => link.click());
    await expect(main(page).getByRole('heading', { name: 'Trails' })).toBeVisible();
    await expect(answers(page)).toHaveText([FROM_SERVER]);
    expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(atTheEnd);

    // Another region keeps the region's page as well. Its text above may wrap to another number
    // of lines, which changes `scrollY` by as much: what counts is that the links stay where
    // they are in the window.
    const onward = main(page).getByRole('navigation', { name: 'Other regions' });
    const top = (): Promise<number> =>
      onward.evaluate((nav) => Math.round(nav.getBoundingClientRect().top));
    const place = await top();
    await onward
      .getByRole('link', { name: 'Foothills' })
      .evaluate((link: HTMLElement) => link.click());
    await expect(title(page)).toHaveText('Foothills');
    expect(await top()).toBe(place);
    expect(await page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(before);

    // A click that changes the page in the root outlet starts at the top, as before.
    await menu(page, 'Today').click();
    await expect(title(page)).toHaveText('Open today');
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(0);
  });

  test('takes an inner page in parts, as it does a page', async ({ page }) => {
    await withoutFetchingAhead(page);
    const fragments = watchFragments(page);
    await open(page, '/region/north-range/huts');
    const same = await markRegion(page);

    await inside(page, 'Trails').click();

    await expect(main(page).getByRole('link', { name: 'Three Tarns' })).toBeVisible();
    await expect(answers(page)).toHaveText([FROM_SERVER]);
    expect(await same()).toBe(true);
    await expect(log(page).first()).toContainText(INSIDE);
    await expect(log(page).first()).toContainText('API requests from the browser: 0');
    expect(asked(fragments)).toEqual(['/region/north-range 1 fragment']);
    const sent = await readBack(fragments[0]!);
    expect(sent.type).toContain('application/x-ndjson');
    expect(sent.lines[0]).toMatchObject({ level: 1 });
    expect(sent.lines[0]?.['markup']).toMatch(/^<demo-region-trails[ >]/);
    expect(isLastPart(sent.lines.at(-1))).toBe(true);
  });

  test('to another region changes the inner page, and the region’s page takes the new region', async ({
    page,
  }) => {
    await withoutFetchingAhead(page);
    const fragments = watchFragments(page);
    await open(page, '/region/north-range/huts');
    const same = await markRegion(page);

    await main(page).getByRole('link', { name: 'Foothills' }).click();

    await expect(title(page)).toHaveText('Foothills');
    await expect(main(page).getByRole('link', { name: 'Mill Valley Loop' })).toBeVisible();
    expect(await same()).toBe(true);
    await expect(log(page).first()).toContainText(INSIDE);
    expect(asked(fragments)).toEqual(['/region/foothills 1 fragment']);
  });

  test('is the router’s own when the inner page stays too', async ({ page }) => {
    await withoutFetchingAhead(page);
    const fragments = watchFragments(page);
    await open(page, '/region/north-range');
    await expect(answers(page)).toHaveText([FROM_SERVER]);

    await main(page).getByRole('link', { name: 'Foothills' }).click();

    await expect(title(page)).toHaveText('Foothills');
    await expect(main(page).getByRole('link', { name: 'Mill Valley Loop' })).toBeVisible();
    await expect(log(page).first()).toContainText('The router kept the component');
    await expect(answers(page)).toHaveText([FROM_BROWSER]);
    expect(asked(fragments)).toEqual([]);
  });

  test('gets what the server kept for the inner page', async ({ page }) => {
    await withoutFetchingAhead(page);
    await withKeptAnswers(page);
    await open(page, '/region/east-wall/huts');
    await inside(page, 'Trails').click();
    await expect(main(page).getByRole('link', { name: 'Granite Steps' })).toBeVisible();
    await inside(page, 'Huts').click();
    await expect(main(page).getByRole('heading', { name: 'Huts' })).toBeVisible();
    // Never kept: its route does not say so.
    await expect(log(page).first()).not.toContainText('it had kept');

    // The browser has the trails' page from its own click, and would not ask
    // again. A visitor who has just arrived does.
    await open(page, '/region/east-wall/huts');
    await inside(page, 'Trails').click();

    await expect(main(page).getByRole('link', { name: 'Granite Steps' })).toBeVisible();
    const entry = log(page).first();
    await expect(entry).toContainText(INSIDE);
    await expect(entry).toContainText('it sent what it had kept for this URL');
    await expect(entry).toContainText('API requests from the browser: 0');
  });

  test('has an inner page it was asked for before, and asks for nothing', async ({ page }) => {
    await withoutFetchingAhead(page);
    const fragments = watchFragments(page);
    await open(page, '/region/east-wall/huts');
    await inside(page, 'Trails').click();
    await expect(main(page).getByRole('link', { name: 'Granite Steps' })).toBeVisible();
    await inside(page, 'Huts').click();
    await expect(main(page).getByRole('heading', { name: 'Huts' })).toBeVisible();
    const before = fragments.length;

    // The trails' route says `routeCache()`: what a click brought is as good
    // here as it is on the server.
    await inside(page, 'Trails').click();

    await expect(main(page).getByRole('link', { name: 'Granite Steps' })).toBeVisible();
    const entry = log(page).first();
    await expect(entry).toContainText(INSIDE);
    await expect(entry).toContainText('for a click before this one');
    await expect(entry).toContainText('API requests from the browser: 0');
    expect(fragments.slice(before)).toEqual([]);

    // The huts' route does not, so that page is asked for each time.
    await inside(page, 'Huts').click();
    await expect(main(page).getByRole('heading', { name: 'Huts' })).toBeVisible();
    expect(fragments.slice(before).map((fragment) => fragment.page)).toEqual([
      '/region/east-wall/huts',
    ]);
  });

  test('shows an inner page that was fetched ahead, without asking', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/region/lowlands/huts');
    // The link to the trails is in view, and says `speculate`.
    await expect(held(page).filter({ hasText: '#1/region/:slug' })).toContainText('skeleton');
    const ahead = held(page).filter({ hasText: 'inner page' });
    await expect(ahead).toContainText('/region/lowlands');
    await expect(ahead).toContainText('ready');
    expect(asked(fragments)).toEqual(['/region/lowlands 1 skeleton', '/region/lowlands 1 content']);
    const same = await markRegion(page);
    const before = fragments.length;

    await inside(page, 'Trails').click();

    await expect(main(page).getByRole('link', { name: 'Heron Marsh Boardwalk' })).toBeVisible();
    expect(await same()).toBe(true);
    const entry = log(page).first();
    await expect(entry).toContainText(INSIDE);
    await expect(entry).toContainText('Fetched before the click');
    await expect(entry).toContainText('API requests from the browser: 0');
    expect(asked(fragments.slice(before))).toEqual([]);
  });

  test('is rendered by the browser when the answer is for another level, and then not asked again', async ({
    page,
  }) => {
    await withoutFetchingAhead(page);
    // A server, or something in front of it, that knows of no levels: it
    // answers with the root outlet's page whatever was asked.
    await page.route('**/_fragment/**', async (route) => {
      const { 'x-fragment-level': _level, ...headers } = route.request().headers();
      await route.fulfill({ response: await route.fetch({ headers }) });
    });
    const fragments = watchFragments(page);
    await open(page, '/region/north-range');
    const same = await markRegion(page);

    await inside(page, 'Huts').click();

    const huts = main(page).locator('demo-region-huts');
    await expect(huts.locator('.cards > li')).toHaveCount(3);
    expect(await same()).toBe(true);
    await expect(main(page).locator('demo-region')).toHaveCount(1);
    const entry = log(page).first();
    await expect(entry.locator('.tag')).toHaveText('browser');
    await expect(entry).toContainText('no fragment');
    await expect(answers(page)).toHaveText([FROM_BROWSER]);
    await huts.getByRole('button', { name: 'Only huts with a free bed' }).click();
    await expect(huts.locator('.cards > li')).toHaveCount(2);
    expect(asked(fragments)).toEqual(['/region/north-range/huts 1 fragment']);

    // The route gave no fragment a moment ago: the next click to it does not ask.
    await inside(page, 'Trails').click();
    await expect(main(page).getByRole('link', { name: 'Three Tarns' })).toBeVisible();
    const before = fragments.length;
    await inside(page, 'Huts').click();
    await expect(huts.locator('.cards > li')).toHaveCount(3);
    await expect(log(page).first()).toContainText('no fragment');
    expect(asked(fragments.slice(before))).toEqual([]);
  });
});

test.describe('a page with pages inside it, from outside', () => {
  test('is one fragment for the root outlet, the inner page in it', async ({ page }) => {
    await withoutFetchingAhead(page);
    const fragments = watchFragments(page);
    await open(page, '/today');

    await menu(page, 'Regions').click();

    await expect(title(page)).toHaveText('North range');
    await expect(main(page).getByRole('link', { name: 'Three Tarns' })).toBeVisible();
    await expect(answers(page)).toHaveText([FROM_SERVER]);
    const entry = log(page).first();
    await expect(entry.locator('.tag')).toHaveText('fragment');
    await expect(entry).not.toContainText(INSIDE);
    await expect(entry).toContainText('API requests from the browser: 0');
    expect(asked(fragments)).toEqual(['/region/north-range 0 fragment']);
    const sent = await readBack(fragments[0]!);
    expect(sent.lines[0]?.['level']).toBeUndefined();
    expect(sent.lines[0]?.['markup']).toMatch(/^<demo-region[ >]/);
    expect(sent.lines[0]?.['markup']).toContain('<demo-region-trails');

    // Both pages are live, and the next click is for the inner one alone.
    await region(page).getByRole('button', { name: 'Count a click' }).click();
    await expect(counted(page)).toContainText('1 counted');
    const same = await markRegion(page);
    await inside(page, 'Huts').click();
    await expect(main(page).getByRole('heading', { name: 'Huts' })).toBeVisible();
    expect(await same()).toBe(true);
    await expect(counted(page)).toContainText('1 counted');
    expect(asked(fragments).slice(1)).toEqual(['/region/north-range/huts 1 fragment']);
  });

  test('loads as a document with both pages hydrated', async ({ page }) => {
    await withoutFetchingAhead(page);
    await open(page, '/region/north-range/huts');

    await expect(title(page)).toHaveText('North range');
    await expect(answers(page)).toHaveText([FROM_SERVER]);
    await region(page).getByRole('button', { name: 'Count a click' }).click();
    await expect(counted(page)).toContainText('1 counted');
    const huts = main(page).locator('demo-region-huts');
    await huts.getByRole('button', { name: 'Only huts with a free bed' }).click();
    await expect(huts.locator('.cards > li')).toHaveCount(2);
  });

  test('is left for another page, and come back to', async ({ page }) => {
    await withoutFetchingAhead(page);
    await open(page, '/region/north-range');
    await inside(page, 'Huts').click();
    await expect(main(page).getByRole('heading', { name: 'Huts' })).toBeVisible();
    await menu(page, 'How it works').click();
    await expect(title(page)).toHaveText('How a navigation works');

    await page.goBack();
    await expect(title(page)).toHaveText('North range');
    await expect(main(page).getByRole('heading', { name: 'Huts' })).toBeVisible();
    await expect(log(page).first().locator('.tag')).toHaveText('fragment');
    await expect(log(page).first()).not.toContainText(INSIDE);

    await page.goBack();
    await expect(main(page).getByRole('link', { name: 'Three Tarns' })).toBeVisible();
    await expect(log(page).first()).toContainText(INSIDE);
  });
});

test.describe('an outlet of Angular’s own inside a page', () => {
  test('is left to the browser, as it was', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/plain');
    await expect(main(page).getByRole('heading', { name: 'The first inner page' })).toBeVisible();
    // Both links say `speculate` and are in view: nothing is fetched for them.
    await page.waitForTimeout(300);

    await main(page).getByRole('link', { name: 'Second' }).click();

    await expect(main(page).getByRole('heading', { name: 'The second inner page' })).toBeVisible();
    const entry = log(page).first();
    await expect(entry.locator('.tag')).toHaveText('browser');
    await expect(entry).toContainText('The router kept the component');
    expect(fragments.map((fragment) => fragment.page)).toEqual([]);
  });
});
