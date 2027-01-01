import type { Page } from '@playwright/test';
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
  withoutFetchingAhead,
} from './demo';

const FROM_SERVER = 'data from the server';
const TRAIL_SKELETON = '/trail/:id';

/** The requests for one half of a fragment, or for a whole one, by the page each is for. */
const asked = (fragments: FragmentRequest[], only: FragmentRequest['only']): string[] =>
  fragments.filter((fragment) => fragment.only === only).map((fragment) => fragment.page);

/**
 * Notes what the routed page shows in each frame from here on, where it is not
 * what the frame before showed: the title, and whether a skeleton is on
 * screen. A skeleton that is replaced before the next frame was never shown.
 */
async function watchPage(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = [];
    const note = (): void => {
      const main = document.querySelector('main');
      const heading = main?.querySelector('h1')?.textContent?.trim() ?? 'no title';
      const skeleton = main?.querySelector('demo-trail-skeleton') ? 'skeleton' : 'no skeleton';
      const state = `${heading}, ${skeleton}`;
      if (seen[seen.length - 1] !== state) {
        seen.push(state);
      }
      requestAnimationFrame(note);
    };
    (window as unknown as { __seen: string[] }).__seen = seen;
    requestAnimationFrame(note);
  });
  return () => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
}

test.describe('the two halves of a fragment', () => {
  test('a route’s skeleton is the same for every URL, and has none of its data', async ({
    request,
  }) => {
    const skeleton = async (path: string) => {
      const response = await request.get(`/_fragment${path}`, {
        headers: { 'x-fragment-only': 'skeleton' },
      });
      expect(response.status(), path).toBe(200);
      expect(response.headers()['content-type']).toContain('application/json');
      return (await response.json()) as Record<string, unknown>;
    };
    const one = await skeleton('/trail/1');
    const three = await skeleton('/trail/3');

    expect(one['skeleton']).toBe(TRAIL_SKELETON);
    expect(three['skeleton']).toBe(TRAIL_SKELETON);
    expect(one['markup']).toBe(three['markup']);
    expect(one['mark']).toBe(three['mark']);
    expect(one['state']).toEqual(three['state']);
    expect(String(one['markup'])).toContain('<demo-trail-skeleton');
    expect(String(one['markup'])).not.toContain('Larch Saddle');
    // Its requests were never made, so none is said to be on its way.
    expect(one['pending']).toBeUndefined();
  });

  test('the content is what follows that skeleton for one URL', async ({ request }) => {
    const skeleton = (await (
      await request.get('/_fragment/trail/1', { headers: { 'x-fragment-only': 'skeleton' } })
    ).json()) as Record<string, unknown>;
    const response = await request.get('/_fragment/trail/3', {
      headers: { 'x-fragment-only': 'content' },
    });
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/x-ndjson');
    const lines = (await response.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);

    // What the server says first, then the trail, then its reports.
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({
      url: '/trail/3',
      mark: skeleton['mark'],
      pending: ['GET /api/trails/3', 'GET /api/trails/3/reports'],
    });
    expect(lines[0]?.['markup']).toBeUndefined();
    expect(JSON.stringify(lines[1]?.['markup'])).toContain('Mill Valley Loop');
    expect(isLastPart(lines[1])).toBe(false);
    expect(isLastPart(lines[2])).toBe(true);
  });

  test('a route without routeSkeleton() has neither', async ({ request }) => {
    for (const only of ['skeleton', 'content']) {
      const response = await request.get('/_fragment/how', {
        headers: { 'x-fragment-only': only },
      });
      expect(response.status(), only).toBe(404);
    }
  });
});

test.describe('links that are in view', () => {
  test('fetch one skeleton for their route, and a page each', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/');

    await expect(held(page).filter({ hasText: 'ready' })).toHaveCount(6);
    await expect(held(page).filter({ hasText: 'skeleton' })).toHaveText([
      `skeleton${TRAIL_SKELETON}`,
    ]);
    // Six links to the route, one request for what they share.
    expect(asked(fragments, 'skeleton')).toHaveLength(1);
    expect(asked(fragments, 'content').sort()).toEqual(
      [1, 2, 3, 4, 5, 6].map((id) => `/trail/${id}`),
    );
    expect(asked(fragments, 'fragment')).toEqual([]);
  });

  test('a click on one of them asks the server for nothing', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/');
    await expect(held(page).filter({ hasText: 'ready' })).toHaveCount(6);
    const before = fragments.length;
    const seen = await watchPage(page);

    await main(page).getByRole('link', { name: 'Three Tarns' }).click();

    await expect(title(page)).toHaveText('Three Tarns');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    const entry = log(page).first();
    await expect(entry.locator('.tag')).toHaveText('fragment');
    await expect(entry).toContainText('Fetched before the click');
    await expect(entry).toContainText('API requests from the browser: 0');
    // Nothing for the trail. Its link back to the list is another matter, once it is in view.
    expect(fragments.slice(before).filter((fragment) => fragment.page !== '/')).toEqual([]);
    // The skeleton and its parts went in together: the skeleton was never what the page showed.
    expect(await seen()).not.toContain('no title, skeleton');

    await main(page).getByRole('button', { name: 'Save this trail' }).click();
    await expect(main(page).getByRole('button', { name: 'Saved' })).toBeVisible();
  });

  test('a page that was fetched ahead is used again after going back', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/');
    await expect(held(page).filter({ hasText: 'ready' })).toHaveCount(6);

    await main(page).getByRole('link', { name: 'Granite Steps' }).click();
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    await page.goBack();
    await expect(title(page)).toHaveText('Open a trail');
    await main(page).getByRole('link', { name: 'Granite Steps' }).click();

    await expect(title(page)).toHaveText('Granite Steps');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    expect(asked(fragments, 'content').filter((url) => url === '/trail/4')).toHaveLength(1);
    await main(page).getByRole('button', { name: 'Save this trail' }).click();
    await expect(main(page).getByRole('button', { name: 'Saved' })).toBeVisible();
  });
});

test.describe('a page that was asked for with the click', () => {
  test('is kept while the server keeps its answer: going back asks for nothing', async ({
    page,
  }) => {
    // Nothing is fetched ahead: what is here is what the clicks brought.
    await withoutFetchingAhead(page);
    const fragments = watchFragments(page);
    await open(page, '/how');
    await menu(page, 'Regions').click();
    await expect(title(page)).toHaveText('North range');
    await menu(page, 'Today').click();
    await expect(title(page)).toHaveText('Open today');
    expect(asked(fragments, 'fragment')).toEqual(['/region/north-range', '/today']);

    // The region says `routeCache()`: its page is as good here as on the server.
    await page.goBack();
    await expect(title(page)).toHaveText('North range');
    await expect(log(page).first().locator('.tag')).toHaveText('fragment');
    await expect(answers(page).first()).toHaveText(FROM_SERVER);
    expect(asked(fragments, 'fragment')).toEqual(['/region/north-range', '/today']);

    // `/today` says nothing of the kind, so it is asked for each time.
    await page.goForward();
    await expect(title(page)).toHaveText('Open today');
    expect(asked(fragments, 'fragment')).toEqual(['/region/north-range', '/today', '/today']);
  });
});

test.describe('a link to the route that is up', () => {
  test('fetches nothing: the router keeps the page, and the browser renders it', async ({
    page,
  }) => {
    const fragments = watchFragments(page);
    await open(page, '/trail/1');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    const onward = main(page).getByRole('navigation', { name: 'More trails' });
    await onward.scrollIntoViewIfNeeded();

    // The list is another route: its skeleton and its page are fetched.
    await expect(held(page).filter({ hasText: 'ready' })).toHaveText(['ready/']);
    expect(asked(fragments, 'skeleton')).toEqual(['/']);
    expect(asked(fragments, 'content')).toEqual(['/']);

    await onward.getByRole('link', { name: /^Next/ }).click();
    await expect(title(page)).toHaveText('Three Tarns');
    await expect(log(page).first().locator('.tag')).toHaveText('browser');
    await onward.scrollIntoViewIfNeeded();
    await expect(onward.getByRole('link', { name: /^Next/ })).toBeVisible();
    // Still on the route, so still nothing for a trail.
    expect(asked(fragments, 'content')).toEqual(['/']);

    await onward.getByRole('link', { name: 'All trails' }).click();
    await expect(title(page)).toHaveText('Open a trail');
    await expect(answers(page)).toHaveText([FROM_SERVER]);
    await expect(log(page).first()).toContainText('Fetched before the click');
    expect(asked(fragments, 'content')).toEqual(['/']);
  });
});

test.describe('a link to the route that is up, where each URL is a page of its own', () => {
  test('is fetched ahead, and the server renders the next page', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/walk/1');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    const first = await main(page).locator('demo-trail').elementHandle();
    const onward = main(page).getByRole('navigation', { name: 'More trails' });
    await onward.scrollIntoViewIfNeeded();

    // The next trail is the same route, and it is fetched like the list.
    await expect(held(page).filter({ hasText: 'ready' })).toHaveText(['ready/', 'ready/walk/2']);
    expect(asked(fragments, 'skeleton').sort()).toEqual(['/', '/walk/2']);
    expect(asked(fragments, 'content').sort()).toEqual(['/', '/walk/2']);
    const before = fragments.length;

    await onward.getByRole('link', { name: /^Next/ }).click();

    await expect(title(page)).toHaveText('Three Tarns');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    await expect(log(page).first()).toContainText('Fetched before the click');
    expect(fragments.slice(before).filter((fragment) => fragment.page === '/walk/2')).toEqual([]);
    // Another component, not the first one with new parameters.
    expect(
      await main(page)
        .locator('demo-trail')
        .evaluate((now, was) => now === was, first),
    ).toBe(false);

    await main(page).getByRole('button', { name: 'Save this trail' }).click();
    await expect(main(page).getByRole('button', { name: 'Saved' })).toBeVisible();
  });

  test('keeps the component when the link leads to the page that is up', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/walk/1');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    const first = await main(page).locator('demo-trail').elementHandle();

    await page.evaluate(() => {
      history.pushState(history.state, '', '/walk/1?seen=1');
      dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    });
    await expect(page).toHaveURL(/seen=1/);
    await page.waitForTimeout(300);

    // Only the query changed: the route's own part of the URL is what it was.
    expect(
      await main(page)
        .locator('demo-trail')
        .evaluate((now, was) => now === was, first),
    ).toBe(true);
    expect(asked(fragments, 'fragment')).toEqual([]);
  });
});

test.describe('a link that says when', () => {
  test('never: the skeleton is shown with the click, and the page streams into it', async ({
    page,
  }) => {
    const fragments = watchFragments(page);
    await open(page, '/');
    await expect(held(page).filter({ hasText: 'skeleton' })).toHaveCount(1);
    const link = main(page).getByRole('link', { name: 'Cold Spring, on the click' });
    await link.scrollIntoViewIfNeeded();
    // Long enough for a link in view to have asked, if it were going to.
    await page.waitForTimeout(400);
    expect(asked(fragments, 'content')).not.toContain('/trail/6?fetched=on-click');
    const seen = await watchPage(page);

    await link.click();

    await expect(title(page)).toHaveText('Cold Spring Traverse');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    // First the skeleton, without a title; then the trail.
    const states = await seen();
    expect(states.indexOf('no title, skeleton')).toBeGreaterThanOrEqual(0);
    expect(states.indexOf('no title, skeleton')).toBeLessThan(
      states.indexOf('Cold Spring Traverse, no skeleton'),
    );

    const entry = log(page).first();
    await expect(entry).toContainText('asked for with the click');
    // Every request the page made waited for the server's, though the skeleton
    // could not say which ones the server would make.
    await expect(entry).toContainText('API requests from the browser: 0');

    const content = fragments.filter((fragment) => fragment.page === '/trail/6?fetched=on-click');
    expect(content.map((fragment) => fragment.only)).toEqual(['content']);
    const response = await readBack(content[0] as FragmentRequest);
    expect(response.lines).toHaveLength(3);
    expect(response.lines[0]?.['markup']).toBeUndefined();

    await main(page).getByRole('button', { name: 'Save this trail' }).click();
    await expect(main(page).getByRole('button', { name: 'Saved' })).toBeVisible();
  });

  test('hover: the page is asked for when the link is pointed at', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/');
    await expect(held(page).filter({ hasText: 'skeleton' })).toHaveCount(1);
    const link = main(page).getByRole('link', { name: 'Cold Spring, on hover' });
    await link.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    expect(asked(fragments, 'content')).not.toContain('/trail/6?fetched=on-hover');

    await link.hover();
    await expect(held(page).filter({ hasText: '/trail/6?fetched=on-hover' })).toContainText(
      'ready',
    );
    const before = fragments.length;
    await link.click();

    await expect(title(page)).toHaveText('Cold Spring Traverse');
    await expect(log(page).first()).toContainText('Fetched before the click');
    expect(fragments.slice(before)).toEqual([]);
  });

  test('a page without a skeleton is fetched whole', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/');
    await menu(page, 'How it works').hover();
    await expect(held(page).filter({ hasText: '/how' })).toContainText('ready');
    expect(asked(fragments, 'fragment')).toEqual(['/how']);

    await menu(page, 'How it works').click();

    await expect(title(page)).toHaveText('How a navigation works');
    const entry = log(page).first();
    await expect(entry.locator('.tag')).toHaveText('fragment');
    await expect(entry).toContainText('fetched before the click');
    // The click asked for nothing: the one request is the one from the hover.
    expect(fragments.filter((fragment) => fragment.page === '/how')).toHaveLength(1);
  });

  test('with fetching ahead switched off, a link asks when it is clicked', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/trail/2');
    await page.getByRole('button', { name: 'Fetch ahead: on' }).click();
    await menu(page, 'How it works').hover();
    await page.waitForTimeout(300);
    expect(fragments).toEqual([]);

    await menu(page, 'How it works').click();
    await expect(title(page)).toHaveText('How a navigation works');
    await expect(log(page).first()).toContainText("rendered this page's component alone");
    expect(asked(fragments, 'fragment')).toEqual(['/how']);
  });
});

test.describe('where nothing can hover, as on a phone', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('a link that says hover is fetched when it is in view', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/');
    expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
    await expect(held(page).filter({ hasText: 'skeleton' })).toHaveCount(1);
    const link = main(page).getByRole('link', { name: 'Cold Spring, on hover' });
    await link.scrollIntoViewIfNeeded();

    // Nobody pointed at it.
    await expect(held(page).filter({ hasText: '/trail/6?fetched=on-hover' })).toContainText(
      'ready',
    );
    // What says `never` still waits for its click.
    expect(asked(fragments, 'content')).not.toContain('/trail/6?fetched=on-click');
    const before = fragments.length;

    await link.tap();

    await expect(title(page)).toHaveText('Cold Spring Traverse');
    await expect(log(page).first()).toContainText('Fetched before the click');
    // The finger asked for nothing, and gave nothing up.
    expect(fragments.slice(before)).toEqual([]);
  });
});

test.describe('the image a page preloads', () => {
  /** The pictures asked for from here on, by the trail each is of. */
  const watchImages = (page: Page): string[] => {
    const images: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === '/favicon.svg' && url.searchParams.has('trail')) {
        images.push(url.searchParams.get('trail') ?? '');
      }
    });
    return images;
  };

  test('is fetched when its link is pointed at, and not when it is in view', async ({ page }) => {
    await open(page, '/picture/1');
    const images = watchImages(page);
    await expect(held(page).filter({ hasText: '/picture/2' })).toContainText('ready');
    await page.waitForTimeout(300);
    expect(images).toEqual([]);

    await main(page).getByRole('link', { name: /^Next/ }).hover();
    await expect.poll(() => images).toEqual(['2']);
  });

  test('is fetched when a finger comes down on its link', async ({ page }) => {
    await open(page, '/picture/1');
    const images = watchImages(page);
    await expect(held(page).filter({ hasText: '/picture/2' })).toContainText('ready');

    // Down only: the click would have the page itself ask for it.
    await main(page)
      .getByRole('link', { name: /^Next/ })
      .dispatchEvent('pointerdown', { pointerType: 'touch' });
    await expect.poll(() => images).toEqual(['2']);
    await expect(title(page)).toHaveText('Larch Saddle');
  });
});

test.describe('a click that is faster than the skeleton', () => {
  test('waits for it, and uses the page that is on its way', async ({ page }) => {
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    await page.route('**/_fragment/**', async (route) => {
      if (route.request().headers()['x-fragment-only'] === 'skeleton') {
        await held;
      }
      await route.continue();
    });
    const fragments = watchFragments(page);
    await open(page, '/');
    await expect.poll(() => asked(fragments, 'content')).toContain('/trail/2');

    await main(page).getByRole('link', { name: 'Three Tarns' }).click();
    await page.waitForTimeout(300);
    await expect(title(page)).toHaveText('Open a trail');
    letGo();

    await expect(title(page)).toHaveText('Three Tarns');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    await expect(log(page).first()).toContainText('Fetched before the click');
    expect(asked(fragments, 'fragment')).toEqual([]);
    expect(asked(fragments, 'content').filter((url) => url === '/trail/2')).toHaveLength(1);
    await main(page).getByRole('button', { name: 'Save this trail' }).click();
    await expect(main(page).getByRole('button', { name: 'Saved' })).toBeVisible();
  });

  test('asks for the whole page when no skeleton comes', async ({ page }) => {
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    await page.route('**/_fragment/**', async (route) => {
      if (route.request().headers()['x-fragment-only'] === 'skeleton') {
        await held;
        // What the handler says to a browser of another build.
        await route.fulfill({ status: 204 });
        return;
      }
      await route.continue();
    });
    const fragments = watchFragments(page);
    await open(page, '/');
    await expect.poll(() => asked(fragments, 'content')).toContain('/trail/2');

    await main(page).getByRole('link', { name: 'Three Tarns' }).click();
    letGo();

    await expect(title(page)).toHaveText('Three Tarns');
    await expect(answers(page)).toHaveText([FROM_SERVER, FROM_SERVER]);
    expect(asked(fragments, 'fragment')).toEqual(['/trail/2']);
  });
});

test.describe('the page a visit starts on', () => {
  test('is fetched once it is left, and Back asks for nothing', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/picture/1');
    await menu(page, 'How it works').click();
    await expect(title(page)).toHaveText('How a navigation works');
    await expect(held(page).filter({ hasText: '/picture/1' })).toContainText('ready');
    const before = fragments.length;

    await page.goBack();

    await expect(title(page)).toHaveText('Larch Saddle');
    await expect(log(page).first()).toContainText('Fetched before the click');
    expect(fragments.slice(before).filter(({ page: of }) => of === '/picture/1')).toEqual([]);
  });

  test('is not, when nobody says that its links have it fetched ahead', async ({ page }) => {
    const fragments = watchFragments(page);
    await open(page, '/today');
    await menu(page, 'How it works').click();
    await expect(title(page)).toHaveText('How a navigation works');
    await page.waitForTimeout(1500);
    expect(fragments.filter(({ page: of }) => of === '/today')).toEqual([]);
  });
});

test.describe('a visitor who asked to save data', () => {
  test('has nothing fetched ahead', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', {
        configurable: true,
        value: { saveData: true },
      });
    });
    const fragments = watchFragments(page);
    await open(page, '/');
    await menu(page, 'How it works').hover();
    await page.waitForTimeout(500);

    expect(fragments).toEqual([]);
    await expect(held(page)).toHaveCount(0);
  });
});
