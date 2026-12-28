// The gateway of the route pieces spike. It has no Angular in it.
//
// For a URL it knows the plan (which pieces the URL leads to, and what each
// one's key is made of), looks every piece up in its store, sends what is
// there at once, and asks renderers for the rest: `renderer.mjs`, in processes
// of their own. Each piece goes into the response when it is ready.
//
//   node gateway.mjs                 http://localhost:4610/   and the lab at /_lab
//   RENDERERS=4 PORT=4611 node gateway.mjs
//
// How a response is made is set per browser, in the cookie `lab` (JSON):
//   wait     { [piece id]: ms }  the piece waits that long for its data
//   cpu      { [piece id]: ms }  the piece costs that much work in its renderer
//   spread   true: every missing piece is rendered by another renderer; false: one renders all
//   store    false: nothing is read from the store or put into it
//   fail     [piece id]  pieces whose render never answers
//   hold     ms  the browser's script is sent that much later, so Angular starts late
//   waitHead true: nothing is sent until every piece is there, so the head is complete
// and who is asking, in the cookies `user` and `locale`.
import { fork } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { build } from 'esbuild';

const PORT = Number(process.env.PORT ?? 4610);
const ORIGIN = `http://localhost:${PORT}`;
const RENDERERS = Number(process.env.RENDERERS ?? 3);
/** A piece is only right for the components that rendered it. */
const BUILD = 'b1';
const here = (file) => new URL(file, import.meta.url).pathname;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- the browser's script ---------------------------------------------------------

const client = await build({
  entryPoints: [here('./client.mjs')],
  bundle: true,
  format: 'esm',
  write: false,
  logLevel: 'error',
  // The browser bundle is not a server. Unset, Angular treats it as one.
  define: { ngServerMode: 'false' },
});
const clientScript = client.outputFiles[0].text;

// --- renderers ----------------------------------------------------------------------

let nextJob = 0;
const jobs = new Map();
const stats = { jobs: 0, pieces: 0, hits: 0 };

const renderers = await Promise.all(
  Array.from({ length: RENDERERS }, (_, index) => {
    const child = fork(here('./renderer.mjs'), { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    return new Promise((resolve) => {
      child.on('message', (message) => {
        if (message.type === 'ready') {
          resolve({ index, child });
        } else {
          jobs.get(message.job)?.(message);
        }
      });
    });
  }),
);
process.on('exit', () => renderers.forEach(({ child }) => child.kill()));
let turn = 0;

/** Asks one renderer for pieces of a URL. `onPiece` is called for each as it is ready. */
function startJob(renderer, request, onPiece = () => {}) {
  const job = ++nextJob;
  stats.jobs++;
  let resolvePlan, rejectPlan, resolveDone;
  const plan = new Promise((resolve, reject) => ((resolvePlan = resolve), (rejectPlan = reject)));
  const done = new Promise((resolve) => (resolveDone = resolve));
  plan.catch(() => {});
  jobs.set(job, (message) => {
    if (message.type === 'plan') {
      resolvePlan(message.chain);
    } else if (message.type === 'piece') {
      stats.pieces++;
      onPiece({ ...message.piece, renderer: renderer.index });
    } else {
      jobs.delete(job);
      rejectPlan(new Error(message.message ?? 'the render ended without a plan'));
      resolveDone();
    }
  });
  renderer.child.send({ job, ...request });
  return { plan, done };
}

// --- the plan, the keys and the store --------------------------------------------------

/** What a path leads to: its levels, and what each one's markup depends on. Learned from the first render. */
const plans = new Map();
/** Pieces by key. */
const store = new Map();

/**
 * A key for every level. A piece depends on what it says (`vary`) and on what
 * the pieces around it depend on, unless it is `isolated`. A level whose route
 * says nothing about itself has no key, and is rendered every time.
 */
function keysOf(chain, values) {
  let inherited = [];
  return chain.map((level) => {
    if (level.vary === null) {
      return null;
    }
    const own = level.vary.map((name) => {
      const value = name.startsWith('param:') ? level.params[name.slice(6)] : values[name];
      return `${name}=${value}`;
    });
    const all = [...new Set(level.isolated ? own : [...inherited, ...own])].sort((a, b) =>
      a.localeCompare(b),
    );
    inherited = [...new Set([...inherited, ...own])];
    return `${BUILD}|${level.id}|${all.join('&')}`;
  });
}

/** An async queue: pieces are pushed as renderers send them, and read in that order. */
function channel() {
  const items = [];
  let closed = false;
  let wake = null;
  return {
    push(item) {
      items.push(item);
      wake?.();
    },
    close() {
      closed = true;
      wake?.();
    },
    async *[Symbol.asyncIterator]() {
      for (;;) {
        while (items.length > 0) {
          yield items.shift();
        }
        if (closed) {
          return;
        }
        await new Promise((resolve) => (wake = resolve));
        wake = null;
      }
    },
  };
}

/**
 * Everything a URL needs from level `from` down: what the store has, now, and
 * what has to be rendered, as it arrives.
 */
async function deliver({ pathname, values, lab, from = 0 }) {
  const url = ORIGIN + pathname;
  const started = performance.now();
  let chain = plans.get(pathname);
  let planned = 'known';
  if (chain === undefined) {
    // Nothing is known about this path yet. A renderer runs the router and
    // builds nothing: what the URL leads to is all that is asked.
    planned = 'asked';
    chain = await startJob(renderers[turn++ % RENDERERS], { url, wanted: [], values }).plan;
    plans.set(pathname, chain);
  }
  const keys = keysOf(chain, values);
  const useStore = lab.store !== false;
  const stored = [];
  const missing = [];
  for (const level of chain.filter((entry) => entry.level >= from)) {
    const key = keys[level.level];
    const hit = useStore && key !== null ? store.get(key) : undefined;
    if (hit === undefined) {
      missing.push(level);
    } else {
      stats.hits++;
      stored.push({ ...hit, key, source: 'stored', ms: 0 });
    }
  }

  const late = channel();
  if (missing.length === 0) {
    late.close();
  } else {
    // One renderer for all of them, or one each.
    const groups = lab.spread === true ? missing.map((level) => [level]) : [missing];
    let open = groups.length;
    const first = turn;
    turn += groups.length;
    groups.forEach((group, index) => {
      const job = startJob(
        renderers[(first + index) % RENDERERS],
        {
          url,
          wanted: group.map((level) => level.id),
          values,
          wait: lab.wait ?? {},
          cpu: lab.cpu ?? {},
          fail: lab.fail ?? [],
        },
        (piece) => {
          const key = keys[piece.level];
          const ms = Math.round(performance.now() - started);
          if (useStore && key !== null) {
            const { ms: _ms, renderer: _renderer, ...kept } = piece;
            store.set(key, kept);
          }
          late.push({ ...piece, key, source: 'rendered', ms });
        },
      );
      void job.done.then(() => {
        if (--open === 0) {
          late.close();
        }
      });
    });
  }
  return {
    chain,
    keys,
    stored,
    late,
    planned,
    levels: chain
      .filter((entry) => entry.level >= from)
      .map(({ level, id }) => ({
        level,
        id,
        key: keys[level],
        source: stored.some((piece) => piece.level === level) ? 'stored' : 'rendered',
      })),
  };
}

// --- the response -------------------------------------------------------------------------

/** JSON that is safe inside an inline `<script>`. */
const scriptJson = (value) =>
  JSON.stringify(value).replace(
    /[<\u2028\u2029]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
const escapeHtml = (text) =>
  String(text).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  );

const css = readFileSync(here('./page.css'), 'utf8');
const runtime = readFileSync(here('./runtime.js'), 'utf8');

/** Everything a piece is, without its markup: what travels in a script. */
const dataOf = ({ markup: _markup, ...data }) => data;

/** A piece that comes after the document's own markup: a template, and the script that takes it in. */
const frame = (piece) =>
  `<template data-piece-frame="${piece.level}">${piece.markup}</template>` +
  `<script>__pieces.push(${scriptJson(dataOf(piece))})</script>`;

/**
 * Pieces in an unbroken chain from the root, written one inside the other's
 * outlet element: markup a browser shows without running anything.
 */
function stitch(pieces) {
  let html = '';
  for (const piece of [...pieces].reverse()) {
    if (html === '') {
      html = piece.markup;
      continue;
    }
    const outlet = new RegExp(`(<piece-outlet data-level="${piece.level + 1}"[^>]*>)`);
    html = piece.markup.replace(outlet, (open) => open + html);
  }
  return html;
}

/** The title and the meta tags of the pieces that are known: the deepest title wins. */
function headOf(pieces) {
  let title = null;
  const meta = new Map();
  for (const piece of [...pieces].sort((a, b) => a.level - b.level)) {
    title = piece.head?.title ?? title;
    for (const tag of piece.head?.meta ?? []) {
      meta.set(tag.name, tag);
    }
  }
  return (
    `<title>${escapeHtml(title ?? 'Pieces')}</title>` +
    [...meta.values()]
      .map((tag) => `<meta name="${escapeHtml(tag.name)}" content="${escapeHtml(tag.content)}">`)
      .join('')
  );
}

async function page(request, response, url, values, lab) {
  const started = performance.now();
  const delivery = await deliver({ pathname: url.pathname, values, lab });
  const known = [...delivery.stored];
  let late = delivery.late;
  if (lab.waitHead === true) {
    // The whole page in document order, with a head that says everything:
    // what a reader that runs no scripts needs.
    for await (const piece of late) {
      known.push(piece);
    }
    late = [];
  }
  const byLevel = new Map(known.map((piece) => [piece.level, piece]));
  const inline = [];
  for (let level = 0; byLevel.has(level); level++) {
    inline.push(byLevel.get(level));
  }
  const framed = known.filter((piece) => !inline.includes(piece));
  const manifest = {
    url: url.pathname,
    levels: delivery.levels,
    inline: inline.map(dataOf),
    planned: delivery.planned,
    server: Math.round((performance.now() - started) * 10) / 10,
  };

  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.write(
    `<!doctype html><html lang="${escapeHtml(values.locale)}"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">${headOf(known)}` +
      // The comment is what Angular's server puts first in a body it rendered,
      // and what its hydration looks for before it trusts the markup.
      `<style>${css}</style></head><body><!--nghm-->` +
      (inline.length > 0 ? stitch(inline) : '<piece-root></piece-root>') +
      `<script>window.__piecesInit=${scriptJson(manifest)};${runtime}</script>` +
      // `async`: a module script waits for the parser otherwise, and the
      // parser is not done until the last piece has arrived.
      '<script type="module" async src="/client.js"></script>' +
      framed.map(frame).join(''),
  );
  for await (const piece of late) {
    if (response.destroyed) {
      return;
    }
    response.write(frame(piece));
  }
  response.end('<script>__pieces.end()</script></body></html>');
}

/** The pieces a navigation in the browser needs: a line of JSON for the plan, then one for each piece. */
async function pieces(response, url, values, lab) {
  const target = new URL(url.searchParams.get('url') ?? '/', ORIGIN);
  const from = Number(url.searchParams.get('from') ?? 1);
  const delivery = await deliver({ pathname: target.pathname, values, lab, from });
  response.writeHead(200, {
    'content-type': 'application/x-ndjson',
    'cache-control': 'no-store',
  });
  response.write(`${JSON.stringify({ url: target.pathname, levels: delivery.levels })}\n`);
  for (const piece of delivery.stored) {
    response.write(`${JSON.stringify(piece)}\n`);
  }
  for await (const piece of delivery.late) {
    if (response.destroyed) {
      return;
    }
    response.write(`${JSON.stringify(piece)}\n`);
  }
  response.end(`${JSON.stringify({ done: true })}\n`);
}

function cookies(request) {
  const all = {};
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0) {
      all[part.slice(0, at).trim()] = decodeURIComponent(part.slice(at + 1).trim());
    }
  }
  return all;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, ORIGIN);
  const jar = cookies(request);
  let lab = {};
  try {
    lab = JSON.parse(jar.lab ?? '{}');
  } catch {}
  const values = { locale: jar.locale ?? 'en', user: jar.user ?? 'guest' };
  try {
    if (url.pathname === '/client.js') {
      await sleep(lab.hold ?? 0);
      response.writeHead(200, { 'content-type': 'text/javascript' }).end(clientScript);
    } else if (url.pathname === '/_lab') {
      response
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(readFileSync(here('./lab.html'), 'utf8'));
    } else if (url.pathname === '/_store') {
      if (request.method === 'DELETE') {
        store.clear();
        if (url.searchParams.has('plans')) {
          plans.clear();
        }
      }
      response.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          stats,
          renderers: RENDERERS,
          plans: [...plans.keys()],
          store: [...store.entries()].map(([key, piece]) => ({
            key,
            level: piece.level,
            bytes: piece.markup.length,
          })),
        }),
      );
    } else if (url.pathname === '/_pieces') {
      await pieces(response, url, values, lab);
    } else if (url.pathname === '/favicon.ico') {
      response.writeHead(204).end();
    } else {
      await page(request, response, url, values, lab);
    }
  } catch (error) {
    console.error(error);
    if (!response.headersSent) {
      response.writeHead(500);
    }
    response.end(String(error?.stack ?? error));
  }
});
server.listen(PORT, () => console.log(`${ORIGIN}/  (lab: ${ORIGIN}/_lab, ${RENDERERS} renderers)`));
