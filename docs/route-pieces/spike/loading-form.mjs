// A gateway in front of the movie browser (apps/demos/movies) that keeps one
// thing: what a movie page sends before any of its data is there. That part is
// the same for every movie, so it is stored once for the route
// `detail/movie/:id` and sent at once to whoever asks for any movie. The render
// still runs; of its answer only what follows the first part is passed on.
//
//   pnpm exec vp dev --port 4731 --strictPort   in apps/demos/movies
//   node loading-form.mjs                        this gateway, on 4612
//
//   GET /_loading            what is stored and what every request did
//   GET /_loading/hold?ms=N  hold the rendered part back by N ms (to look at
//                            the loading form)
//   GET /_loading/forget     drop what is stored
//   GET /_loading/form?path=/list/category/popular
//                            the first part of any page, and nothing after it
import { createServer } from 'node:http';
import { connect } from 'node:net';

const ORIGIN = new URL(process.env.ORIGIN ?? 'http://localhost:4731');
const PORT = Number(process.env.PORT ?? 4612);
const ROUTE = /^\/detail\/movie\/(\d+)$/;
const BLANK = '\u0001';

/** A form seen once is a candidate. It is kept when another movie gives the same bytes. */
const store = { candidate: undefined, kept: undefined, headers: undefined };
const log = [];
let hold = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The one line of the first part that names the movie: the list of requests
 * whose answers follow. The id in it is taken out, and put back when the form
 * is sent.
 */
const PENDING = /"p":\[[^\]]*\]/;
const blank = (form, id) =>
  form.replace(PENDING, (list) => list.replaceAll(`/movie/${id}`, `/movie/${BLANK}`));
const fill = (form, id) => form.replaceAll(BLANK, id);

/** Where the first part of a streamed page ends: after the inline runtime and the entry scripts. */
function endOfForm(html) {
  const runtime = html.indexOf('window.__ngs=');
  if (runtime < 0) return -1;
  const close = html.indexOf('</script>', runtime);
  if (close < 0) return -1;
  let end = close + '</script>'.length;
  const entry = /<script[^>]*><\/script>/y;
  for (;;) {
    entry.lastIndex = end;
    if (!entry.test(html)) break;
    end = entry.lastIndex;
  }
  // The rest may still be on its way: only sure when something else follows,
  // or the text stops at the end of a tag.
  return end < html.length || html.endsWith('</script>') ? end : -1;
}

function upstream(request, path) {
  const headers = { ...request.headers, host: ORIGIN.host, 'accept-encoding': 'identity' };
  delete headers.connection;
  return fetch(new URL(path, ORIGIN), { method: request.method, headers, redirect: 'manual' });
}

async function passThrough(request, response) {
  const answer = await upstream(request, request.url);
  const headers = Object.fromEntries(answer.headers);
  delete headers['content-encoding'];
  delete headers['content-length'];
  delete headers['transfer-encoding'];
  response.writeHead(answer.status, headers);
  if (!answer.body) return response.end();
  for await (const part of answer.body) response.write(part);
  response.end();
}

async function moviePage(request, response, id) {
  const started = performance.now();
  const since = () => Math.round((performance.now() - started) * 10) / 10;
  const entry = {
    id,
    form: 'rendered',
    firstByte: undefined,
    rendered: undefined,
    same: undefined,
  };
  log.push(entry);

  const stored = store.kept;
  if (stored !== undefined) {
    response.writeHead(200, store.headers);
    response.write(fill(stored, id));
    entry.form = 'stored';
    entry.firstByte = since();
  }

  const answer = await upstream(request, request.url);
  const decoder = new TextDecoder();
  let buffer = '';
  let cut = false;
  for await (const part of answer.body) {
    const text = decoder.decode(part, { stream: true });
    if (cut) {
      response.write(text);
      continue;
    }
    buffer += text;
    const end = endOfForm(buffer);
    if (end < 0) continue;
    cut = true;
    entry.rendered = since();
    const form = blank(buffer.slice(0, end), id);
    const rest = buffer.slice(end);
    if (stored === undefined) {
      const headers = Object.fromEntries(answer.headers);
      delete headers['content-encoding'];
      delete headers['content-length'];
      delete headers['transfer-encoding'];
      response.writeHead(answer.status, headers);
      response.write(buffer.slice(0, end));
      entry.firstByte = since();
      if (store.candidate !== undefined && store.candidate.id !== id) {
        entry.same = store.candidate.form === form;
        if (entry.same) {
          store.kept = form;
          store.headers = headers;
        }
      }
      if (store.kept === undefined) store.candidate = { id, form };
    } else {
      entry.same = stored === form;
      if (hold > 0) await sleep(hold);
    }
    response.write(rest);
  }
  if (!cut) {
    // Not a streamed page (the buffered fallback, an error): nothing to cut.
    if (stored === undefined) response.writeHead(answer.status, { 'content-type': 'text/html' });
    response.write(buffer);
    entry.rendered = since();
    entry.form = stored === undefined ? 'not streamed' : 'stored, and the render was not streamed';
  }
  entry.done = since();
  response.end();
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/_loading') {
      response.writeHead(200, { 'content-type': 'application/json' });
      return response.end(
        JSON.stringify({
          kept: store.kept === undefined ? null : { bytes: Buffer.byteLength(store.kept) },
          candidate: store.candidate?.id ?? null,
          hold,
          requests: log,
        }),
      );
    }
    if (url.pathname === '/_loading/hold') {
      hold = Number(url.searchParams.get('ms') ?? 0);
      return response.end(String(hold));
    }
    if (url.pathname === '/_loading/form') {
      // The first part of any page and nothing after it: what the page looks
      // like while it loads. Look at it with scripts off.
      const answer = await upstream(request, url.searchParams.get('path') ?? '/');
      const html = await answer.text();
      const end = endOfForm(html);
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return response.end(end < 0 ? html : `${html.slice(0, end)}</body></html>`);
    }
    if (url.pathname === '/_loading/forget') {
      store.candidate = store.kept = store.headers = undefined;
      log.length = 0;
      return response.end('forgotten');
    }
    const movie = request.method === 'GET' && ROUTE.exec(url.pathname);
    if (movie && (request.headers.accept ?? '').includes('text/html')) {
      return await moviePage(request, response, movie[1]);
    }
    await passThrough(request, response);
  } catch (error) {
    if (!response.headersSent) response.writeHead(502);
    response.end(String(error));
  }
});

// The dev server's socket for reloads, so the page's console stays clean.
server.on('upgrade', (request, socket, head) => {
  const target = connect(Number(ORIGIN.port), ORIGIN.hostname, () => {
    const lines = [`${request.method} ${request.url} HTTP/1.1`];
    for (let index = 0; index < request.rawHeaders.length; index += 2) {
      const name = request.rawHeaders[index];
      const value = name.toLowerCase() === 'host' ? ORIGIN.host : request.rawHeaders[index + 1];
      lines.push(`${name}: ${value}`);
    }
    target.write(`${lines.join('\r\n')}\r\n\r\n`);
    target.write(head);
    socket.pipe(target).pipe(socket);
  });
  target.on('error', () => socket.destroy());
  socket.on('error', () => target.destroy());
});

server.listen(PORT, () =>
  console.log(`loading-form gateway on http://localhost:${PORT} → ${ORIGIN.origin}`),
);
