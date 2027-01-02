import { type Page, expect, test as base } from '@playwright/test';

/** What the browser asked the server for, in order: pages' HTML and data. A skeleton says so. */
type Asked = string[];

const test = base.extend<{ asked: Asked }>({
  /** Fails a test when the console has an error or a warning, as a hydration mismatch is one. */
  page: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      // Chrome says so of every answer that is an error, and this one is meant to be.
      if (message.location().url.includes('/_fragment/fails/')) {
        return;
      }
      if (message.type() === 'error' || message.type() === 'warning') {
        problems.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
    // The fonts are the one thing the demo asks another host for.
    await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
      route.fulfill({ contentType: 'text/css', body: '' }),
    );
    await use(page);
    expect(problems, 'errors and warnings in the console').toEqual([]);
  },
  asked: async ({ page }, use) => {
    const asked: Asked = [];
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (/^\/(_fragment|api)\//.test(pathname)) {
        const only = request.headers()['x-fragment-only'];
        asked.push(only === 'skeleton' ? `${pathname}, skeleton` : pathname);
      }
    });
    await use(asked);
  },
});

type By = 'browser' | 'server';

const AHEAD = '/_fragment/ahead/server';
const SKELETON = '/_fragment/skeleton/server, skeleton';
/** What the start page has fetched for its links in view: no click's doing. */
const forTheClick = (path: string) => path !== AHEAD && path !== SKELETON;
const main = (page: Page) => page.getByRole('main');
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const entries = (page: Page) =>
  page.getByRole('complementary', { name: 'Navigation log' }).locator('ol > li');

/** The bars of the newest entry: what the click waited for, in the order it was asked for. */
const waits = async (page: Page): Promise<string[]> => {
  const lines = await entries(page).first().getByRole('listitem').allInnerTexts();
  return lines.map((line) => line.replace(/\s+/g, ' '));
};

/** Opens a case from the start page, and says what the click led the browser to ask for. */
async function open(page: Page, asked: Asked, name: string, by: By): Promise<Asked> {
  await page.goto('/');
  const before = asked.length;
  await main(page)
    .getByRole('link', { name: `${name}, ${by}`, exact: true })
    .click();
  await expect(title(page)).toHaveText(name);
  await expect(main(page).getByText(`${by} navigation`)).toBeVisible();
  await expect(entries(page)).toHaveCount(2);
  await expect(entries(page).first()).toContainText(by);
  return asked.slice(before).filter(forTheClick);
}

async function expectLive(page: Page): Promise<void> {
  await main(page).getByRole('button', { name: 'Count a click' }).click();
  await expect(main(page).getByText('1 counted')).toBeVisible();
}

const dataFrom = (page: Page, by: By) =>
  expect(main(page).getByText(`loaded by the ${by}`)).toBeVisible();

test('starts with fourteen cases, each to open either way', async ({ page }) => {
  await page.goto('/');
  await expect(main(page).getByRole('heading', { level: 3 })).toHaveText([
    'Plain page',
    'Lazy code',
    'Data',
    'Lazy code and data',
    'Waits for its data',
    'Sent in parts',
    'Nested pages',
    'Next item',
    'Skeleton loaded ahead',
    'Loaded ahead',
    'Loaded ahead on hover',
    'Kept for a minute',
    'Server until loaded',
    'The server fails',
  ]);
  await expect(main(page).getByRole('link')).toHaveCount(28);
  await expect(entries(page)).toContainText('The page load.');
});

test('Plain page: only the server’s way waits', async ({ page, asked }) => {
  expect(await open(page, asked, 'Plain page', 'browser')).toEqual([]);
  await expect.poll(() => waits(page)).toEqual(['waited for nothing']);
  await expectLive(page);

  expect(await open(page, asked, 'Plain page', 'server')).toEqual(['/_fragment/plain/server']);
  await expect.poll(() => waits(page)).toEqual([expect.stringMatching(/^HTML \d+ ms$/)]);
  await expectLive(page);
});

test('Lazy code: the server renders while the code loads', async ({ page, asked }) => {
  expect(await open(page, asked, 'Lazy code', 'browser')).toEqual([]);
  await expect.poll(() => waits(page)).toEqual([expect.stringMatching(/^Code \d+ ms$/)]);
  await expectLive(page);

  expect(await open(page, asked, 'Lazy code', 'server')).toEqual(['/_fragment/lazy/server']);
  await expect
    .poll(async () => (await waits(page)).map((line) => line.slice(0, 4)).sort())
    .toEqual(['Code', 'HTML']);
  await expectLive(page);
});

test('Data: the browser asks for it, or it comes in the HTML', async ({ page, asked }) => {
  await open(page, asked, 'Data', 'browser');
  await expect(main(page).getByText('The data is on its way.')).toBeAttached();
  expect(await waits(page), 'nothing is said while the data loads').toEqual([]);
  // The skeleton is as tall as what replaces it.
  const cards = main(page).locator('.cards');
  const before = await cards.boundingBox();
  await dataFrom(page, 'browser');
  expect(await cards.boundingBox()).toEqual(before);
  expect(asked.filter(forTheClick)).toEqual(['/api/data']);
  await expect.poll(() => waits(page)).toEqual([expect.stringMatching(/^Data \d+ ms$/)]);
  await expectLive(page);

  expect(await open(page, asked, 'Data', 'server')).toEqual(['/_fragment/data/server']);
  await dataFrom(page, 'server');
  await expectLive(page);
  expect(asked.filter((path) => path === '/api/data')).toHaveLength(1);
});

test('Lazy code and data: one after the other, or together', async ({ page, asked }) => {
  const dataAfter = async (): Promise<number> => {
    const text = await entries(page).first().innerText();
    const [, ms] = /its data after (\d+) ms/.exec(text) ?? /page shown after (\d+) ms/.exec(text)!;
    return Number(ms);
  };
  await open(page, asked, 'Lazy code and data', 'browser');
  await dataFrom(page, 'browser');
  await expect
    .poll(async () => (await waits(page)).map((line) => line.slice(0, 4)))
    .toEqual(['Code', 'Data']);
  const inTheBrowser = await dataAfter();
  // The two delays, 400 and 600 ms: neither can be shorter.
  expect(inTheBrowser).toBeGreaterThanOrEqual(990);

  await open(page, asked, 'Lazy code and data', 'server');
  await dataFrom(page, 'server');
  await expectLive(page);
  await expect.poll(async () => (await waits(page)).length).toBe(2);
  expect(await dataAfter()).toBeLessThan(inTheBrowser);
  expect(asked.filter((path) => path === '/api/data')).toHaveLength(1);
});

for (const by of ['browser', 'server'] as const) {
  test(`Waits for its data, ${by}: the last page stays until the data is here`, async ({
    page,
    asked,
  }) => {
    await page.goto('/');
    await main(page)
      .getByRole('link', { name: `Waits for its data, ${by}` })
      .click();
    // Half of the 600 ms the data takes.
    await page.waitForTimeout(300);
    await expect(title(page)).toHaveText('Pick a navigation', { timeout: 1 });
    await expect(title(page)).toHaveText('Waits for its data');
    // No skeleton: the data is there with the page.
    await expect(main(page).getByText(`loaded by the ${by}`)).toBeVisible({ timeout: 100 });
    await expectLive(page);

    await expect
      .poll(() => waits(page))
      .toEqual([expect.stringMatching(by === 'server' ? /^HTML \d+ ms$/ : /^Data \d+ ms$/)]);
    const [, shown] = /page shown after (\d+) ms/.exec(await entries(page).first().innerText())!;
    expect(Number(shown)).toBeGreaterThanOrEqual(590);
    expect(asked.filter(forTheClick)).toEqual([
      by === 'server' ? '/_fragment/waits/server' : '/api/data',
    ]);
  });
}

test('Sent in parts: the page is there before its data, from one request', async ({
  page,
  asked,
}) => {
  // The page is up without its data for some 200 ms: looked at from inside it.
  await page.addInitScript(() => {
    const seen = { placeholder: false, live: false, top: -1 };
    Object.assign(window, { seen });
    new MutationObserver(() => {
      const main = document.querySelector('main');
      const button = main?.querySelector('button');
      if (seen.placeholder || !button || !main?.textContent?.includes('The data is on its way.')) {
        return;
      }
      seen.placeholder = true;
      // After the router is done with the navigation: the page is hydrated then.
      setTimeout(() => {
        // By now it has been drawn: before that, the old page is still being taken out.
        seen.top = main.querySelector('.cards')?.getBoundingClientRect().top ?? -1;
        button.click();
        setTimeout(() => {
          seen.live =
            main.textContent!.includes('1 counted') &&
            main.textContent!.includes('The data is on its way.');
        }, 30);
      }, 30);
    }).observe(document, { childList: true, subtree: true });
  });
  expect(await open(page, asked, 'Sent in parts', 'server')).toEqual(['/_fragment/parts/server']);
  await dataFrom(page, 'server');
  const seen = await page.evaluate(() => ({
    ...(window as unknown as { seen: { placeholder: boolean; live: boolean; top: number } }).seen,
    topNow: document.querySelector('main .cards')!.getBoundingClientRect().top,
  }));
  expect(seen).toEqual({ placeholder: true, live: true, top: seen.topNow, topNow: seen.topNow });
  await expect(main(page).getByText('1 counted')).toBeVisible();

  const entry = entries(page).first();
  await expect(entry).toContainText('before its data was there');
  await expect(entry).toContainText(/its data after \d+ ms/);
  const [, shown, data] = /page shown after (\d+) ms\s+its data after (\d+) ms/.exec(
    await entry.innerText(),
  )!;
  // The code takes 400 ms and the data 600, both from the click on.
  expect(Number(shown)).toBeLessThan(Number(data));
  expect(Number(data)).toBeGreaterThanOrEqual(590);
  expect(asked.filter((path) => path === '/api/data')).toEqual([]);
});

test('Sent in parts, in the browser: the code, and then the data', async ({ page, asked }) => {
  await open(page, asked, 'Sent in parts', 'browser');
  await dataFrom(page, 'browser');
  await expect
    .poll(async () => (await waits(page)).map((line) => line.slice(0, 4)))
    .toEqual(['Code', 'Data']);
  expect(asked.filter(forTheClick)).toEqual(['/api/data']);
});

test('the other pages are sent whole', async ({ request }) => {
  const accept = 'application/x-ndjson, application/json';
  for (const [path, type] of [
    ['lazy-data', 'application/json'],
    ['parts', 'application/x-ndjson'],
  ]) {
    const answer = await request.get(`/_fragment/${path}/server`, { headers: { accept } });
    expect(answer.headers()['content-type']).toContain(type);
    expect(await answer.text()).toContain('Item 1');
  }
});

for (const by of ['browser', 'server'] as const) {
  test(`Nested pages, ${by}: the page around the inner one stays`, async ({ page, asked }) => {
    await open(page, asked, 'Nested pages', by);
    await expect(main(page).getByRole('heading', { name: 'Inner page one' })).toBeVisible();
    await expectLive(page);

    const before = asked.length;
    await main(page).getByRole('link', { name: 'Inner page two' }).click();
    await expect(main(page).getByRole('heading', { name: 'Inner page two' })).toBeVisible();
    await dataFrom(page, by);
    await expect(main(page).getByText('1 counted')).toBeVisible();
    await expect(entries(page).first()).toContainText('rendered the inner page alone');
    expect(asked.slice(before)).toEqual([
      by === 'server' ? '/_fragment/nested/server/two' : '/api/data',
    ]);
  });
}

test('Skeleton loaded ahead, server: the page is there at once, its data is not', async ({
  page,
  asked,
}) => {
  await page.goto('/');
  const link = main(page).getByRole('link', { name: 'Skeleton loaded ahead, server' });
  await link.scrollIntoViewIfNeeded();
  await expect.poll(() => asked).toContain(SKELETON);
  // Its code is here when it has had its time.
  await page.waitForTimeout(1000);
  expect(asked, 'the data is not asked for before the click').not.toContain(
    '/_fragment/skeleton/server',
  );

  const before = asked.length;
  await link.click();
  await expect(title(page)).toHaveText('Skeleton loaded ahead');
  await expect(main(page).getByText('The data is on its way.')).toBeAttached();
  await expectLive(page);
  await dataFrom(page, 'server');
  await expect(main(page).getByText('1 counted')).toBeVisible();
  expect(asked.slice(before).filter(forTheClick)).toEqual(['/_fragment/skeleton/server']);

  await expect.poll(() => waits(page)).toEqual([expect.stringMatching(/^HTML \d+ ms$/)]);
  const entry = entries(page).first();
  await expect(entry).toContainText('without its data');
  await expect(entry).not.toContainText('first part');
  const [, shown, data] = /page shown after (\d+) ms\s+its data after (\d+) ms/.exec(
    await entry.innerText(),
  )!;
  // The page waits for nothing, and the data takes its 600 ms.
  expect(Number(shown)).toBeLessThan(300);
  expect(Number(data)).toBeGreaterThanOrEqual(590);
});

test('Skeleton loaded ahead, browser: its code is, which has the skeleton in it', async ({
  page,
  asked,
}) => {
  await page.goto('/');
  await page.waitForTimeout(1000);
  await main(page).getByRole('link', { name: 'Skeleton loaded ahead, browser' }).click();
  await dataFrom(page, 'browser');
  await expect.poll(() => waits(page)).toEqual([expect.stringMatching(/^Data \d+ ms$/)]);
  expect(asked.filter((path) => path === '/api/data')).toHaveLength(1);
});

test('Loaded ahead, server: the click asks for nothing', async ({ page, asked }) => {
  await page.goto('/');
  const link = main(page).getByRole('link', { name: 'Loaded ahead, server', exact: true });
  await link.scrollIntoViewIfNeeded();
  await expect.poll(() => asked).toContain(AHEAD);
  // Its code and its HTML are here when both have had their time.
  await page.waitForTimeout(1500);

  const before = asked.length;
  await link.click();
  await expect(title(page)).toHaveText('Loaded ahead');
  await dataFrom(page, 'server');
  await expectLive(page);
  await expect.poll(() => waits(page)).toEqual(['waited for nothing']);
  await expect(entries(page).first()).toContainText('before the click');
  expect(asked.slice(before)).toEqual([]);
});

test('Loaded ahead, browser: the code is, the data is not', async ({ page, asked }) => {
  await page.goto('/');
  await page.waitForTimeout(1000);
  await main(page).getByRole('link', { name: 'Loaded ahead, browser', exact: true }).click();
  await dataFrom(page, 'browser');
  await expect.poll(() => waits(page)).toEqual([expect.stringMatching(/^Data \d+ ms$/)]);
  expect(asked.filter((path) => path === '/api/data')).toHaveLength(1);
});

test('Loaded ahead on hover, server: asked for when the link is pointed at', async ({
  page,
  asked,
}) => {
  const fragment = '/_fragment/hover/server';
  await page.goto('/');
  const link = main(page).getByRole('link', { name: 'Loaded ahead on hover, server' });
  await link.scrollIntoViewIfNeeded();
  // The link above it is asked for in view, so this one would have been by now.
  await expect.poll(() => asked).toContain(AHEAD);
  await page.waitForTimeout(500);
  expect(asked).not.toContain(fragment);

  await link.hover();
  await expect.poll(() => asked).toContain(fragment);
  // Its code and its HTML are here when both have had their time.
  await page.waitForTimeout(1500);
  const before = asked.length;
  await link.click();
  await expect(title(page)).toHaveText('Loaded ahead on hover');
  await dataFrom(page, 'server');
  await expectLive(page);
  await expect.poll(() => waits(page)).toEqual(['waited for nothing']);
  await expect(entries(page).first()).toContainText('when you pointed at its link');
  expect(asked.slice(before)).toEqual([]);
});

test('Loaded ahead on hover, browser: nothing is, the code and the data wait for the click', async ({
  page,
  asked,
}) => {
  await page.goto('/');
  await main(page).getByRole('link', { name: 'Loaded ahead on hover, browser' }).hover();
  await page.waitForTimeout(1000);
  await main(page).getByRole('link', { name: 'Loaded ahead on hover, browser' }).click();
  await dataFrom(page, 'browser');
  await expect
    .poll(async () => (await waits(page)).map((line) => line.slice(0, 4)))
    .toEqual(['Code', 'Data']);
  expect(asked.filter(forTheClick)).toEqual(['/api/data']);
});

test('Server until loaded: the server the first time, the browser after that', async ({
  page,
  asked,
}) => {
  expect(await open(page, asked, 'Server until loaded', 'server')).toEqual([
    '/_fragment/until-loaded/server',
  ]);
  await dataFrom(page, 'server');
  await expectLive(page);
  await expect(entries(page).first()).toContainText('did not have this page’s code yet');

  await page.getByRole('link', { name: 'Start', exact: true }).click();
  await expect(title(page)).toHaveText('Pick a navigation');
  const before = asked.length;
  await main(page).getByRole('link', { name: 'Server until loaded, server' }).click();
  await dataFrom(page, 'browser');
  await expectLive(page);
  await expect(entries(page).first()).toContainText('has this page’s code by now');
  await expect.poll(() => waits(page)).toEqual([expect.stringMatching(/^Data \d+ ms$/)]);
  expect(asked.slice(before).filter(forTheClick)).toEqual(['/api/data']);
});

test('Server until loaded, browser: the server is never asked for the page', async ({
  page,
  asked,
}) => {
  await open(page, asked, 'Server until loaded', 'browser');
  await dataFrom(page, 'browser');
  expect(asked.filter(forTheClick)).toEqual(['/api/data']);
});

test('The server fails: the browser renders the page', async ({ page, asked, request }) => {
  expect((await request.get('/_fragment/fails/server')).status()).toBe(500);

  await open(page, asked, 'The server fails', 'server');
  await dataFrom(page, 'browser');
  await expectLive(page);
  expect(asked.filter(forTheClick)).toEqual(['/_fragment/fails/server', '/api/data']);
  await expect(entries(page).first()).toContainText('had none to send');
  await expect
    .poll(async () => (await waits(page)).map((line) => line.slice(0, 4)))
    .toEqual(['HTML', 'Data']);
});

test('The server fails, browser: it is not asked, so nothing does', async ({ page, asked }) => {
  await open(page, asked, 'The server fails', 'browser');
  await dataFrom(page, 'browser');
  expect(asked.filter(forTheClick)).toEqual(['/api/data']);
});

test('Next item, browser: the router keeps the page', async ({ page, asked }) => {
  await open(page, asked, 'Next item', 'browser');
  await expect(main(page).getByText('Item 1, part 1')).toBeVisible();
  await expectLive(page);

  const before = asked.length;
  await main(page).getByRole('link', { name: 'Item 2' }).click();
  await expect(main(page).getByRole('heading', { name: 'Item 2' })).toBeVisible();
  await expect(main(page).getByText('Item 2, part 1')).toBeVisible();
  await dataFrom(page, 'browser');
  await expect(main(page).getByText('1 counted')).toBeVisible();
  await expect(entries(page).first()).toContainText('The router kept the page');
  expect(asked.slice(before)).toEqual(['/api/data']);
});

test('Next item, server: each one is a page of its own', async ({ page, asked }) => {
  await open(page, asked, 'Next item', 'server');
  await expect(main(page).getByText('Item 1, part 1')).toBeVisible();
  await expectLive(page);

  const before = asked.length;
  await main(page).getByRole('link', { name: 'Item 2' }).click();
  await expect(main(page).getByRole('heading', { name: 'Item 2' })).toBeVisible();
  await expect(main(page).getByText('Item 2, part 1')).toBeVisible();
  await dataFrom(page, 'server');
  await expect(main(page).getByText('0 counted'), 'a new page').toBeVisible();
  await expectLive(page);
  await expect(entries(page).first()).toContainText('took the place of the last one');

  await page.goBack();
  await expect(main(page).getByText('Item 1, part 1')).toBeVisible();
  expect(asked.slice(before)).toEqual(['/_fragment/item/server/2', '/_fragment/item/server/1']);
});

test('Kept for a minute, server: rendered once, and sent again', async ({ request }) => {
  // A URL no other test asks for.
  const url = `/_fragment/kept/server?unused=${Math.random()}`;
  const ask = async () => {
    const start = performance.now();
    const answer = await request.get(url, { headers: { accept: 'application/json' } });
    return {
      age: answer.headers()['age'],
      body: await answer.text(),
      ms: performance.now() - start,
    };
  };
  const rendered = await ask();
  expect(rendered.age).toBeUndefined();
  expect(rendered.ms).toBeGreaterThanOrEqual(590);

  const kept = await ask();
  expect(Number(kept.age)).toBeGreaterThanOrEqual(0);
  expect(kept.body).toBe(rendered.body);
  expect(kept.ms).toBeLessThan(590);
});

test('Kept for a minute, server: the browser has it, and after a reload the server', async ({
  page,
  asked,
  request,
}) => {
  // Its minute starts here, and does not end during the test.
  await request.get('/_fragment/kept/server', {
    headers: { accept: 'application/json', 'cache-control': 'no-cache' },
  });
  // The font stub above has Chrome ask for everything with `no-cache`, which is
  // a new render. Fetched from here, the request goes out as the app wrote it.
  await page.route('**/_fragment/kept/**', async (route) =>
    route.fulfill({ response: await route.fetch() }),
  );
  expect(await open(page, asked, 'Kept for a minute', 'server')).toEqual([
    '/_fragment/kept/server',
  ]);
  await dataFrom(page, 'server');

  await page.getByRole('link', { name: 'Start', exact: true }).click();
  await expect(title(page)).toHaveText('Pick a navigation');
  const before = asked.length;
  await main(page).getByRole('link', { name: 'Kept for a minute, server' }).click();
  await dataFrom(page, 'server');
  await expectLive(page);
  await expect(entries(page).first()).toContainText('The browser still had this page');
  await expect.poll(() => waits(page)).toEqual(['waited for nothing']);
  expect(asked.slice(before).filter(forTheClick)).toEqual([]);

  // A page load, and with it a browser that has nothing.
  expect(await open(page, asked, 'Kept for a minute', 'server')).toEqual([
    '/_fragment/kept/server',
  ]);
  await dataFrom(page, 'server');
  await expectLive(page);
  await expect(entries(page).first()).toContainText('kept from an earlier one');
});

test('Kept for a minute, browser: the data is asked for each time', async ({ page, asked }) => {
  await open(page, asked, 'Kept for a minute', 'browser');
  await dataFrom(page, 'browser');
  await page.getByRole('link', { name: 'Start', exact: true }).click();
  await main(page).getByRole('link', { name: 'Kept for a minute, browser' }).click();
  await expect(main(page).getByText('The data is on its way.')).toBeAttached();
  await dataFrom(page, 'browser');
  expect(asked.filter((path) => path === '/api/data')).toHaveLength(2);
});

test('Nested pages: coming back from the start page is a new page', async ({ page, asked }) => {
  await open(page, asked, 'Nested pages', 'server');
  await page.getByRole('link', { name: 'Start', exact: true }).click();
  await main(page).getByRole('link', { name: 'Nested pages, server' }).click();
  await expect(entries(page)).toHaveCount(3);
  await expect(entries(page).first()).not.toContainText('inner page alone');
});

test('every page also loads by its address', async ({ page }) => {
  for (const path of [
    'plain/server',
    'lazy/server',
    'data/server',
    'lazy-data/server',
    'waits/server',
    'parts/server',
    'nested/server',
    'item/server/2',
    'skeleton/server',
    'ahead/server',
    'hover/server',
    'kept/server',
    'until-loaded/server',
    'fails/server',
  ]) {
    await page.goto(`/${path}`);
    await expect(entries(page)).toHaveCount(1);
    await expect(title(page)).toHaveCount(1);
    // Lazy code hydrates once it is here.
    await expect(async () => {
      await main(page).getByRole('button', { name: 'Count a click' }).click();
      await expect(main(page).getByText(/[1-9]\d* counted/)).toBeVisible({ timeout: 100 });
    }).toPass();
  }
});
