// Loads pages of the spike in headless Chrome, in every order a piece can
// arrive in, and reports what hydration did with each piece.
//
//   node gateway.mjs      (in another terminal)
//   node check.mjs        every scenario, twice
//   node check.mjs late-page click-during-arrival
//
// Angular runs in dev mode in the browser, which is the only mode in which it
// checks every node it hydrates. For each piece on the page a row says:
//   elements   the elements of the piece's own markup
//   kept       those that are the objects the server's markup was parsed into (not re-created)
//   hydrated   those Angular claimed while hydrating
import { openChrome } from '../../partial-html-updates/spike/navigation/cdp.mjs';

const ORIGIN = process.env.ORIGIN ?? 'http://localhost:4610';
const ORDER = 'account/orders/:id';
const chrome = await openChrome(9361);
const { send, evaluate, sleep } = chrome;

async function setup({ user = 'Ada', locale = 'en', lab = {}, clear = 'store' }) {
  if (clear !== 'nothing') {
    await fetch(`${ORIGIN}/_store${clear === 'all' ? '?plans' : ''}`, { method: 'DELETE' });
  }
  for (const [name, value] of Object.entries({ user, locale, lab: JSON.stringify(lab) })) {
    await send('Network.setCookie', { name, value: encodeURIComponent(value), url: ORIGIN });
  }
}
const serverStats = async () => (await (await fetch(`${ORIGIN}/_store`)).json()).stats;

const inspect = `(() => {
  const P = window.__pieces;
  const pieces = [...document.querySelectorAll('[data-piece-level]')].map((host) => {
    const level = Number(host.getAttribute('data-piece-level'));
    const mine = [host, ...host.querySelectorAll('*')].filter(
      (element) => element.closest('[data-piece-level]') === host,
    );
    return {
      level,
      id: host.getAttribute('data-piece') ?? host.localName,
      source: host.getAttribute('data-piece-source'),
      at: Number(host.getAttribute('data-piece-at') ?? -1),
      elements: mine.length,
      kept: mine.filter((element) => element.__fromServer === level).length,
      hydrated: mine.filter((element) => element.__ngDebugHydrationInfo__?.status === 'hydrated').length,
    };
  });
  return {
    title: document.title,
    description: document.querySelector('meta[name=description]')?.content ?? null,
    pieces,
    log: P.log,
    nav: window.__navLog ?? [],
    booted: window.__hydrated === true,
    holding: document.querySelectorAll('piece-outlet.holding').length,
    leftInOutlets: [...document.querySelectorAll('piece-outlet')].filter((o) => o.firstElementChild).length,
    removedViews: typeof ngDevMode === 'object' ? ngDevMode.dehydratedViewsRemoved : null,
    who: document.querySelector('.who strong')?.textContent ?? null,
    heading: document.querySelector('h1')?.textContent ?? null,
  };
})()`;

/** Clicks every counter button, and says whether each one counted. */
const clickCounters = `(async () => {
  const buttons = [...document.querySelectorAll('button.count')];
  buttons.forEach((button) => button.click());
  await new Promise((resolve) => setTimeout(resolve, 100));
  return buttons.map((button) => button.textContent.trim());
})()`;

const clickLink = (text) =>
  `[...document.querySelectorAll('a')].find((a) => a.textContent.trim() === ${JSON.stringify(text)}).click()`;

const scenarios = {
  // Nothing is stored: three pieces are rendered, and are in the document before Angular starts.
  cold: async () => {
    await setup({ clear: 'all' });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 1500);
  },
  // Everything is stored: the document holds the pieces one inside the other, and no renderer is asked.
  warm: async () => {
    await setup({ clear: 'all' });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 1200);
    const before = await serverStats();
    await chrome.goto(`${ORIGIN}/account/orders/7`, 1200);
    const after = await serverStats();
    return { 'renders for the second load': after.jobs - before.jobs };
  },
  // The page arrives after Angular has hydrated the two pieces around it.
  'late-page': async () => {
    await setup({ lab: { wait: { [ORDER]: 1200 } } });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 500);
    const mid = await evaluate(inspect);
    await sleep(1600);
    return {
      'at 500 ms': `booted ${mid.booted}, pieces ${mid.pieces.map((p) => p.id)}, holding ${mid.holding}`,
    };
  },
  // Another visitor: the shell and the page are stored, the layout is theirs and is rendered late.
  // The page (inside) is here before the layout (around it), and Angular is running by then.
  'late-parent': async () => {
    await setup({ clear: 'all' });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 1200);
    await setup({ user: 'Bob', clear: 'nothing', lab: { wait: { account: 1200 } } });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 500);
    const mid = await evaluate(inspect);
    await sleep(1600);
    return {
      'at 500 ms': `booted ${mid.booted}, pieces ${mid.pieces.map((p) => p.id)}, holding ${mid.holding}`,
    };
  },
  // The same, with Angular starting after everything has arrived.
  'late-parent-before-angular': async () => {
    await setup({ clear: 'all' });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 1200);
    await setup({ user: 'Cy', clear: 'nothing', lab: { hold: 1500, wait: { account: 400 } } });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 1000);
    const mid = await evaluate(inspect);
    await sleep(1800);
    return {
      'at 1000 ms': `booted ${mid.booted}, shows "${mid.heading}" for "${mid.who}", pieces ${mid.pieces.map((p) => p.id)}`,
    };
  },
  // The root is the last piece to arrive: there is nothing to bootstrap on until then.
  'late-root': async () => {
    await setup({ lab: { wait: { shell: 1000 } } });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 2400);
  },
  // Every piece from another renderer, each late by another amount: the page before the layout.
  spread: async () => {
    await setup({ lab: { spread: true, wait: { shell: 300, account: 1100, [ORDER]: 700 } } });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 2600);
  },
  // The render of the page dies: the response ends without it, and the browser renders it.
  'missing-piece': async () => {
    await setup({ lab: { fail: [ORDER] } });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 1800);
  },
  // A click in the shell while a level under it stays: only the inner piece is asked for.
  'click-sibling': async () => {
    await setup({});
    await chrome.goto(`${ORIGIN}/account/orders/7`, 1500);
    await evaluate(`window.__layout = document.querySelector('app-account')`);
    await evaluate(clickLink('Profile'));
    await sleep(800);
    return {
      title: 'Profile of Ada',
      'layout element kept': await evaluate(
        `window.__layout === document.querySelector('app-account')`,
      ),
    };
  },
  // A click to the same route with another parameter: another piece, with another key.
  'click-other-param': async () => {
    await setup({});
    await chrome.goto(`${ORIGIN}/account/orders/7`, 1500);
    await evaluate(`window.__layout = document.querySelector('app-account')`);
    await evaluate(clickLink('Order 8'));
    await sleep(800);
    return {
      title: 'Order 8',
      'layout element kept': await evaluate(
        `window.__layout === document.querySelector('app-account')`,
      ),
    };
  },
  // A click to another top-level page while the first load's page is still on its way:
  // the late piece belongs to a level that has moved on, and is dropped.
  'click-during-arrival': async () => {
    await setup({ lab: { wait: { [ORDER]: 1500 } } });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 600);
    await evaluate(clickLink('About'));
    await sleep(2200);
    return { title: 'About' };
  },
  // A click that changes the page while the layout around it is still on its way. The layout's
  // level is kept, so its piece is still wanted; the page that hydrates in it is the new one.
  'click-under-late-parent': async () => {
    await setup({ clear: 'all' });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 1200);
    await setup({ user: 'Dee', clear: 'nothing', lab: { wait: { account: 1500 } } });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 600);
    await evaluate(clickLink('Profile'));
    await sleep(2200);
    return { title: 'Profile of Dee' };
  },
  // Pieces of one route rendered by different processes, one after the other, in one tab.
  'other-renderer': async () => {
    await setup({ lab: { spread: true } });
    await chrome.goto(`${ORIGIN}/account/orders/7`, 1500);
    await evaluate(clickLink('About'));
    await sleep(600);
    await setup({ clear: 'store', lab: { spread: true } });
    await evaluate(clickLink('Order 8'));
    await sleep(900);
    return { title: 'Order 8' };
  },
};

const wanted = process.argv.slice(2);
const names = wanted.length > 0 ? wanted : Object.keys(scenarios);
let failed = 0;
try {
  for (const name of names) {
    for (const run of [1, 2]) {
      chrome.console.length = 0;
      const { title = 'Order 7', ...notes } = (await scenarios[name]()) ?? {};
      const state = await evaluate(inspect);
      const counters = await evaluate(clickCounters);
      const fromServer = state.pieces.filter((piece) => piece.source !== 'browser');
      const ok =
        chrome.console.length === 0 &&
        state.title === title &&
        state.holding === 0 &&
        state.leftInOutlets === 0 &&
        fromServer.every((piece) => piece.kept === piece.elements && piece.hydrated > 0) &&
        counters.every((text) => text.endsWith(': 1'));
      failed += ok ? 0 : 1;
      console.log(
        `\n${ok ? 'ok  ' : 'FAIL'} ${name} (run ${run})   title "${state.title}"   ${state.heading} / ${state.who ?? '-'}`,
      );
      for (const piece of state.pieces) {
        console.log(
          `     level ${piece.level}  ${piece.id.padEnd(20)} ${String(piece.source).padEnd(9)} at ${String(piece.at).padStart(5)} ms   ` +
            `elements ${String(piece.elements).padStart(2)}  kept ${String(piece.kept).padStart(2)}  hydrated ${String(piece.hydrated).padStart(2)}`,
        );
      }
      console.log(
        `     arrived: ${state.log.map((e) => `${e.id}@${e.at}${e.before ? ' before Angular' : ' after'}${e.renderer === undefined ? '' : ` r${e.renderer}`}`).join(', ')}`,
      );
      if (state.nav.length > 0) {
        console.log(
          `     clicks:  ${state.nav.map((e) => `${e.url} ${e.id} ${e.source}${e.renderer === undefined ? '' : ` r${e.renderer}`}`).join(', ')}`,
        );
      }
      console.log(
        `     counters ${JSON.stringify(counters)}  holding ${state.holding}  left in outlets ${state.leftInOutlets}  views removed ${state.removedViews}` +
          Object.entries(notes)
            .map(([key, value]) => `\n     ${key}: ${value}`)
            .join(''),
      );
      for (const line of chrome.console) {
        console.log(`     console ${line}`);
      }
    }
  }
} finally {
  chrome.close();
}
// What a reader that runs no scripts is sent: the head, and how much of the page is markup in place.
if (wanted.length === 0) {
  const read = async (lab, user) => {
    const html = await (
      await fetch(`${ORIGIN}/account/orders/7`, {
        headers: { cookie: `user=${user}; lab=${encodeURIComponent(JSON.stringify(lab))}` },
      })
    ).text();
    const body = html.slice(html.indexOf('<body>'), html.indexOf('<script>'));
    return {
      title: /<title>(.*?)<\/title>/.exec(html)[1],
      description: /<meta name="description" content="(.*?)">/.exec(html)?.[1] ?? 'none',
      'pieces in place': ['app-root', 'app-account', 'app-order'].filter((tag) =>
        body.includes(`<${tag}`),
      ).length,
      'pieces in templates': html.split('<template data-piece-frame').length - 1,
    };
  };
  await fetch(`${ORIGIN}/_store?plans`, { method: 'DELETE' });
  console.log('\nwithout scripts, /account/orders/7');
  const rows = {
    'nothing stored': await read({ store: false }, 'Eve'),
    'nothing stored, head waited for': await read({ store: false, waitHead: true }, 'Eve'),
    'first visit (stores)': await read({}, 'Eve'),
    'everything stored': await read({}, 'Eve'),
    'another visitor: layout missing': await read({}, 'Fay'),
  };
  for (const [name, row] of Object.entries(rows)) {
    console.log(`     ${name.padEnd(34)} ${JSON.stringify(row)}`);
  }
}
console.log(`\n${failed === 0 ? 'all ok' : `${failed} failed`}`);
process.exitCode = failed === 0 ? 0 : 1;
