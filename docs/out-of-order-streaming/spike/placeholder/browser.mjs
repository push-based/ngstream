// PROTOTYPE check for `@placeholder` on the server. Loads a page of
// apps/examples/node (or apps/examples/angular-cli) twice in headless Chrome
// and reports, per section, what it showed over time, Angular's dev-mode
// hydration status, whether the button the server sent is the one that is
// left, and whether it answers a click.
//
//   (cd apps/examples/node && pnpm vp dev --port 4391)
//   node browser.mjs                      /placeholder
//   PAGE=/pipe node browser.mjs           conditions the server cannot read
//   PAGE=/client node browser.mjs         a block the browser renders itself
//   HOLD=2000 node browser.mjs            keeps the entry script back, so chunks land before Angular starts
//   ORIGIN=http://localhost:4392 …        a production build (no hydration status there)
import { openChrome } from '../../../partial-html-updates/spike/navigation/cdp.mjs';
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:4391';
const PATH = process.env.PAGE ?? '/placeholder';
const HOLD = Number(process.env.HOLD ?? 0);
const WAIT = Number(process.env.WAIT ?? 4500);
const ENTRY = process.env.ENTRY ?? '*/src/main.ts*';
const chrome = await openChrome(Number(process.env.CDP ?? 9377));
const { evaluate, sleep, send } = chrome;

await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `
  window.__seen = {};          // section id -> [ [ms, state], ... ] on change
  window.__fromServer = new WeakSet();
  const t0 = performance.now();
  const state = (section) => [section.querySelector('.placeholder') && 'placeholder', section.querySelector('.loading') && 'loading',
    section.querySelector('li') && 'content'].filter(Boolean).join('+') || 'empty';
  const scan = () => {
    for (const section of document.querySelectorAll('section[id]')) {
      const log = (window.__seen[section.id] ??= []);
      const now = state(section);
      if (log.at(-1)?.[1] !== now) log.push([Math.round(performance.now() - t0), now]);
      // The first button a section gets: if Angular hydrates, it is still the one at the end.
      (window.__firstButton ??= {})[section.id] ??= section.querySelector('button');
    }
  };
  new MutationObserver((records) => {
    // Nodes moved out of a chunk's <template> are the server's too.
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType === 1 && window.__swapping) { window.__fromServer.add(node); for (const el of node.querySelectorAll('*')) window.__fromServer.add(el); }
    }
    scan();
  }).observe(document, { childList: true, subtree: true });
  // The inline runtime swaps markup inside __ngs.push.
  let ngs;
  Object.defineProperty(window, '__ngs', { configurable: true, get: () => ngs, set(value) {
    ngs = value;
    let original;
    const wrapped = (chunk) => {
      (window.__chunks ??= []).push([Math.round(performance.now() - t0), chunk.b.map((b) => b.id).join(','), window.__ngs.sink ? 'app' : 'runtime']);
      window.__swapping = true;
      try { return original.call(value, chunk); } finally { queueMicrotask(() => { window.__swapping = false; }); }
    };
    Object.defineProperty(value, 'push', { configurable: true, get: () => original && wrapped, set(fn) { original = fn; } });
  }});
`,
});

if (HOLD > 0) {
  await send('Fetch.enable', { patterns: [{ urlPattern: ENTRY }] });
  chrome.listeners.add((message) => {
    if (message.method === 'Fetch.requestPaused') {
      setTimeout(
        () => send('Fetch.continueRequest', { requestId: message.params.requestId }),
        HOLD,
      );
    }
  });
}

const report = () =>
  evaluate(`(() => {
  const out = {};
  for (const section of document.querySelectorAll('section[id]')) {
    const button = section.querySelector('button');
    const all = [...section.querySelectorAll('*')];
    const status = {};
    for (const el of all) { const s = el.__ngDebugHydrationInfo__?.status ?? 'none'; status[s] = (status[s] ?? 0) + 1; }
    out[section.id] = {
      seen: window.__seen[section.id].map(([ms, s]) => s + '@' + ms).join(' > '),
      elements: all.length,
      status,
      button: button?.textContent.trim() ?? null,
      kept: button !== null && window.__firstButton?.[section.id] === button,
      placeholders: section.querySelectorAll('.placeholder').length,
    };
  }
  return out;
})()`);

for (const round of [1, 2]) {
  chrome.console.length = 0;
  await chrome.goto(ORIGIN + PATH, WAIT + HOLD);
  console.log(`\n===== round ${round}${HOLD ? ` (entry script held ${HOLD} ms)` : ''} =====`);
  console.log(
    'chunks:',
    JSON.stringify(await evaluate('window.__chunks ?? []')),
    'done:',
    await evaluate('window.__ngs?.done'),
  );
  const before = await report();
  await evaluate(`for (const b of document.querySelectorAll('section[id] button')) b.click()`);
  await sleep(300);
  const after = await report();
  for (const [id, info] of Object.entries(before)) {
    console.log(
      `${id.padEnd(7)} ${info.seen}\n        elements ${info.elements}, status ${JSON.stringify(info.status)}, placeholders left ${info.placeholders}, first button kept ${info.kept}, click: ${info.button} -> ${after[id].button}`,
    );
  }
  console.log(
    'ngDevMode:',
    JSON.stringify(
      await evaluate(
        `typeof ngDevMode === 'object' ? { hydratedNodes: ngDevMode.hydratedNodes, hydratedComponents: ngDevMode.hydratedComponents, dehydratedViewsRemoved: ngDevMode.dehydratedViewsRemoved, dehydratedViewsCleanupRuns: ngDevMode.dehydratedViewsCleanupRuns } : null`,
      ),
    ),
  );
  console.log('console:', chrome.console.length ? chrome.console : 'clean');
}
chrome.close();
