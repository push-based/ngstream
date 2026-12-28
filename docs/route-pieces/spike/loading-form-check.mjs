// Loads movie pages in headless Chrome twice each: straight from the movie
// browser's dev server, and through loading-form.mjs, which sends the stored
// loading form first. Both must hydrate to the same page. Then it holds the
// rendered part back and takes two pictures: the loading form, and the page.
//
//   node loading-form-check.mjs [outdir for the pictures]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openChrome } from '../../partial-html-updates/spike/navigation/cdp.mjs';

const DIRECT = process.env.ORIGIN ?? 'http://localhost:4731';
const GATEWAY = process.env.GATEWAY ?? 'http://localhost:4612';
const out = process.argv[2];
const MOVIES = ['550', '27205', '13', '680', '155', '278'];

const chrome = await openChrome(Number(process.env.CHROME_PORT ?? 9367));
const { send, evaluate, sleep } = chrome;
await send('Emulation.setDeviceMetricsOverride', {
  width: 1280,
  height: 800,
  deviceScaleFactor: 1,
  mobile: false,
});

const state = `(() => {
  const hydrated = [...document.querySelectorAll('*')].filter(
    (node) => node.__ngDebugHydrationInfo__?.status === 'hydrated',
  ).length;
  const mismatched = [...document.querySelectorAll('*')].filter(
    (node) => node.__ngDebugHydrationInfo__?.status === 'mismatched',
  ).length;
  return {
    title: document.title,
    heading: document.querySelector('h1')?.textContent.trim() ?? null,
    done: window.__ngs?.done ?? null,
    hydrated,
    mismatched,
    components: window.ngDevMode?.hydratedComponents ?? null,
    removed: window.ngDevMode?.dehydratedViewsRemoved ?? null,
    cast: document.querySelectorAll('ui-cast-list a').length,
    more: document.querySelectorAll('.recommendations ui-movie-list a').length,
    skeletons: document.querySelectorAll(
      'ui-detail-skeleton, ui-movie-list-skeleton, ui-cast-list-skeleton',
    ).length,
  };
})()`;

async function load(origin, id) {
  chrome.console.length = 0;
  chrome.requests.length = 0;
  await chrome.goto(`${origin}/detail/movie/${id}`, 3500);
  const page = await evaluate(state);
  page.api = chrome.requests.filter((url) => url.includes('api.themoviedb.org')).length;
  // Not about hydration: NgOptimizedImage's hints in dev mode (no preconnect
  // for the image host; the largest image is not marked priority).
  page.console = chrome.console.filter((line) => !/NG0295[56]/.test(line));
  return page;
}

await fetch(`${GATEWAY}/_loading/forget`);
await fetch(`${GATEWAY}/_loading/hold?ms=0`);
let failed = 0;
const rows = [];
for (const id of MOVIES) {
  const direct = await load(DIRECT, id);
  const first = await load(GATEWAY, id);
  const again = await load(GATEWAY, id);
  for (const [name, page] of [
    ['first', first],
    ['again', again],
  ]) {
    const same = JSON.stringify(page) === JSON.stringify(direct);
    if (!same || page.mismatched > 0 || page.console.length > 0 || page.done !== true) failed++;
    rows.push({ id, through: name, same, ...page, console: page.console.length });
  }
  rows.push({ id, through: 'direct', same: true, ...direct, console: direct.console.length });
  for (const line of [...direct.console, ...first.console, ...again.console])
    console.log(' ', line);
}
console.table(rows);
const gateway = await (await fetch(`${GATEWAY}/_loading`)).json();
console.table(gateway.requests);
const stored = gateway.requests.filter((request) => request.form === 'stored');
console.log(
  `${stored.length} of ${gateway.requests.length} requests got the stored form;`,
  `${stored.filter((request) => request.same).length} of those renders began with the same bytes`,
);
if (stored.some((request) => !request.same)) failed++;

if (out !== undefined) {
  mkdirSync(out, { recursive: true });
  await fetch(`${GATEWAY}/_loading/hold?ms=1500`);
  const shot = async (name) => {
    const { result } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, name), Buffer.from(result.data, 'base64'));
  };
  await send('Page.navigate', { url: `${GATEWAY}/detail/movie/157336` });
  await sleep(900);
  const during = await evaluate(state);
  await shot('loading-form.png');
  await sleep(4000);
  const after = await evaluate(state);
  await shot('loading-form-done.png');
  console.table([
    { at: '0.9 s', ...during },
    { at: '4.9 s', ...after },
  ]);
  await fetch(`${GATEWAY}/_loading/hold?ms=0`);
}

chrome.close();
console.log(failed === 0 ? 'ok' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
