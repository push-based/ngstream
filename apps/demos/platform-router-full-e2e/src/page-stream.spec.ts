import type { Page } from '@playwright/test';
import {
  answers,
  expect,
  fragmentAt,
  log,
  test,
  title,
  watchFragments,
  withoutFetchingAhead,
} from './demo';

/**
 * `/trail/2` as a page load is a response that stays open for 600 ms, until the
 * trail's reports are in. Angular has the shell long before that, so a click
 * can start a navigation while the page's own stream is still open: two
 * streams at once, with one transfer cache between them.
 */

// A click's own fragment: nothing is fetched ahead of it here.
test.beforeEach(({ page }) => withoutFetchingAhead(page));

interface Click {
  /** The page's stream was still open when the link was clicked. */
  openAtClick: boolean;
  /** It ended while the catalog's fragment had its first part in and its second still out. */
  endedBetweenParts: boolean;
}

/**
 * Clicks "Trails" in the header, `at` milliseconds after the page's response
 * began, or as soon after that as the router has finished the page load. All
 * of it runs in the page: a round trip per step would miss the moment.
 */
function clickTrails(page: Page, at: number): Promise<Click> {
  return page.evaluate(
    (at) =>
      new Promise<Click>((resolve) => {
        const [load] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
        const due = (load?.responseStart ?? 0) + at;
        const ready = (): boolean =>
          window.__ngs !== undefined &&
          document.querySelector('demo-navigation-log ol li') !== null;

        const wait = (): void => {
          if (!ready() || performance.now() < due) {
            requestAnimationFrame(wait);
            return;
          }
          const link = [...document.querySelectorAll<HTMLElement>('.top-nav a')].find(
            (candidate) => candidate.textContent?.trim() === 'Trails',
          );
          const openAtClick = window.__ngs?.done === false;
          link?.click();

          let endedBetweenParts = false;
          const watch = (): void => {
            const catalog = document.querySelector('main demo-catalog');
            if (catalog === null) {
              requestAnimationFrame(watch);
            } else if (catalog.querySelector('demo-cards-skeleton') !== null) {
              endedBetweenParts ||= window.__ngs?.done === true;
              requestAnimationFrame(watch);
            } else {
              resolve({ openAtClick, endedBetweenParts });
            }
          };
          watch();
        };
        wait();
      }),
    at,
  );
}

/** The catalog, from a fragment, with nothing fetched by the browser. */
async function expectCatalogFromServer(page: Page): Promise<void> {
  await expect(title(page)).toHaveText('Open a trail');
  await expect(log(page).first().locator('.tag')).toHaveText('fragment');
  await expect(answers(page)).toHaveText(['data from the server']);
  // A request the browser makes itself, because the server's answer was not
  // there for it, is answered 150 ms later, and the page says so from then on.
  await page.waitForTimeout(400);
  await expect(answers(page)).toHaveText(['data from the server']);
  await expect(log(page).first()).toContainText('API requests from the browser: 0');
}

test('a fragment in parts while the page’s own stream is open', async ({ page }) => {
  const fragments = watchFragments(page);
  await page.goto('/trail/2', { waitUntil: 'commit' });
  const click = await clickTrails(page, 0);

  expect(click.openAtClick, 'clicked before the page’s stream ended').toBe(true);
  await expectCatalogFromServer(page);
  const fragment = await fragmentAt(fragments, '/_fragment/');
  expect(fragment.type).toContain('application/x-ndjson');
  expect(fragment.lines).toHaveLength(2);
});

test('the page’s own stream ends while a fragment’s parts arrive', async ({ page }) => {
  // The page's stream ends 600 ms after its response began. The catalog's
  // fragment needs 150 ms for its second part, so a click some 80 ms before
  // that end has one part in and one out when the page's stream closes. A slow
  // machine moves the moment, so a few are tried, and each has to end right
  // whether it hit the moment or not.
  let hit = false;
  for (const at of [520, 480, 560, 440]) {
    await page.goto('/trail/2', { waitUntil: 'commit' });
    const click = await clickTrails(page, at);
    await expectCatalogFromServer(page);
    hit ||= click.openAtClick && click.endedBetweenParts;
    if (hit) {
      break;
    }
  }

  expect(hit, 'one click had the page’s stream end between the fragment’s two parts').toBe(true);
});
