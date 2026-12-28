// Section 3.8. On the movie browser (`pnpm exec vp dev --port 4731 --strictPort`
// in apps/demos/movies): click a movie on the list. Once as it is, and twice
// with the fragment's first line (the page with its skeletons) taken from
// another movie's fragment that was fetched earlier, and only the rest taken
// from the clicked movie's own response. Both must hydrate the same.
//
//   node frame-swap-check.mjs
import { openChrome } from '../../partial-html-updates/spike/navigation/cdp.mjs';
const ORIGIN = 'http://localhost:4731';
const chrome = await openChrome(9371);
const { send, evaluate, sleep } = chrome;
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// The frame: the first line of movie 550's fragment, which is on no list.
const frameOf550 = (
  await (
    await fetch(`${ORIGIN}/_fragment/detail/movie/550`, {
      headers: { accept: 'application/x-ndjson, application/json', 'user-agent': UA },
    })
  ).text()
).split('\n')[0];
const held = JSON.parse(frameOf550);

let swap = false;
const swapped = [];
await send('Fetch.enable', {
  patterns: [{ urlPattern: '*/_fragment/detail/movie/*', requestStage: 'Request' }],
});
chrome.listeners.add(async (message) => {
  if (message.method !== 'Fetch.requestPaused') return;
  const { requestId, request } = message.params;
  if (!swap) return send('Fetch.continueRequest', { requestId });
  const started = performance.now();
  const answer = await fetch(request.url, { method: request.method, headers: request.headers });
  const lines = (await answer.text()).split('\n').filter(Boolean);
  const own = JSON.parse(lines[0]);
  // Everything of the first line from the held frame; only what names the movie from its own.
  const first = { ...held, url: own.url, pending: own.pending };
  swapped.push({
    url: new URL(request.url).pathname,
    lines: lines.length,
    frameSame:
      JSON.stringify({ ...own, url: 0, pending: 0 }) ===
      JSON.stringify({ ...held, url: 0, pending: 0 }),
    ms: Math.round(performance.now() - started),
  });
  const body = [JSON.stringify(first), ...lines.slice(1)].join('\n') + '\n';
  await send('Fetch.fulfillRequest', {
    requestId,
    responseCode: 200,
    responseHeaders: [
      { name: 'content-type', value: answer.headers.get('content-type') ?? 'application/x-ndjson' },
    ],
    body: Buffer.from(body).toString('base64'),
  });
});

const state = `(() => {
  const page = document.querySelector('ct-movie');
  const all = page ? [...page.querySelectorAll('*')] : [];
  return {
    path: location.pathname, title: document.title, heading: document.querySelector('h1')?.textContent.trim() ?? null,
    elements: all.length,
    hydrated: all.filter((n) => n.__ngDebugHydrationInfo__?.status === 'hydrated').length,
    mismatched: [...document.querySelectorAll('*')].filter((n) => n.__ngDebugHydrationInfo__?.status === 'mismatched').length,
    skeletons: document.querySelectorAll('ui-detail-skeleton, ui-movie-list-skeleton, ui-cast-list-skeleton').length,
    cast: document.querySelectorAll('ui-cast-list a').length, more: document.querySelectorAll('.recommendations ui-movie-list a').length,
  };
})()`;

const rows = [];
async function click(index, how) {
  swap = false;
  await chrome.goto(`${ORIGIN}/list/category/popular`, 3500);
  chrome.console.length = 0;
  chrome.requests.length = 0;
  swap = how === 'frame of 550';
  const href = await evaluate(
    `(() => { const a = document.querySelectorAll('ui-movie-list a')[${index}]; a.scrollIntoView(); a.click(); return a.getAttribute('href'); })()`,
  );
  await sleep(3500);
  const page = await evaluate(state);
  rows.push({
    how,
    href,
    ...page,
    api: chrome.requests.filter((url) => url.includes('api.themoviedb.org')).length,
    fragments: chrome.requests.filter((url) => url.includes('/_fragment/')).length,
    console: chrome.console.filter((line) => !/NG0295[56]/.test(line)).length,
  });
  for (const line of chrome.console.filter((line) => !/NG0295[56]/.test(line)))
    console.log('  ', line);
}
for (const index of [0, 3, 7]) {
  await click(index, 'as it is');
  await click(index, 'frame of 550');
  await click(index, 'frame of 550');
}
for (const r of rows)
  console.log(
    r.how.padEnd(13),
    r.href.padEnd(24),
    'hydrated',
    r.hydrated,
    'of',
    r.elements,
    'mismatched',
    r.mismatched,
    'api',
    r.api,
    'fragments',
    r.fragments,
    'console',
    r.console,
    'skeletons',
    r.skeletons,
    'cast',
    r.cast,
    'more',
    r.more,
  );
console.table(swapped);
chrome.close();
