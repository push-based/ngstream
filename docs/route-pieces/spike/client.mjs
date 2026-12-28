// The browser's entry.
//
// Where a piece's component comes from, for an outlet:
//
//  - its piece is here: the component is created on the piece's markup, which
//    makes Angular hydrate it. The same whether the page's inline runtime had
//    already put the markup in the document or not;
//  - its piece is on its way: the outlet creates nothing and waits. The router
//    may finish its navigation meanwhile, and nothing is rendered there;
//  - no piece is coming, or the response ended without it: the component is
//    created here, as `<router-outlet>` would.
//
// A click works the same way. When the router has recognized the URL, the
// pieces of the levels that change are asked for (`/_pieces`), and those
// outlets wait for theirs. The navigation itself is not held.
import '@angular/compiler';
import {
  ENVIRONMENT_INITIALIZER,
  TransferState,
  createComponent,
  inject,
  makeStateKey,
  provideZonelessChangeDetection,
  reflectComponentType,
} from '@angular/core';
import { bootstrapApplication, provideClientHydration } from '@angular/platform-browser';
import { RouteReuseStrategy, Router, RoutesRecognized, provideRouter } from '@angular/router';
import { PIECE_HOST, PIECE_STATE, Shell, VALUES, routes } from './app.mjs';

const NGH_DATA = makeStateKey('__nghData__');
const P = window.__pieces;

const cookie = (name, fallback) =>
  decodeURIComponent(
    document.cookie
      .split('; ')
      .find((part) => part.startsWith(`${name}=`))
      ?.slice(name.length + 1) ?? fallback,
  );

/**
 * Moves a piece's `ngh` numbers to where its entries are in the application's
 * list. A piece that sits in one of this piece's outlet elements, waiting for
 * its own turn, has numbers of its own and is left alone.
 */
function rebase(host, base) {
  for (const element of [host, ...host.querySelectorAll('[ngh]')]) {
    const value = element.getAttribute('ngh');
    if (value !== null && element.closest('piece-outlet') === null) {
      element.setAttribute(
        'ngh',
        value
          .split('|')
          .map((part) => (part === '' ? part : String(Number(part) + base)))
          .join('|'),
      );
    }
  }
}

/**
 * Angular's two text markers. It resolves them once, for the whole document,
 * when it bootstraps; markup that was not in the document then has to arrive
 * resolved.
 */
function resolveTextMarkers(host) {
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_COMMENT);
  const markers = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.data === 'ngetn' || node.data === 'ngtns') {
      markers.push(node);
    }
  }
  for (const marker of markers) {
    if (marker.data === 'ngetn') {
      marker.replaceWith(document.createTextNode(''));
    } else {
      marker.remove();
    }
  }
}

const sameParams = (a, b) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(a).every((key) => a[key] === b[key]);
/** Whether a level stays as it is: the same route, with the same parameters. */
const samePiece = (future, current) =>
  future.routeConfig === current.routeConfig && sameParams(future.params, current.params);

/**
 * The router keeps a route's component when only its parameters change, and
 * the component takes the new ones itself. A piece is keyed by them: order 8
 * is another piece than order 7, and may be in the store. So here a route with
 * other parameters is another route.
 */
class PieceReuse {
  shouldDetach() {
    return false;
  }
  store() {}
  shouldAttach() {
    return false;
  }
  retrieve() {
    return null;
  }
  shouldReuseRoute(future, current) {
    return samePiece(future, current);
  }
}

/** The components of a router state, from the root outlet down: one for each level from 1. */
function chainOf(snapshot) {
  const chain = [];
  for (let route = snapshot.firstChild; route !== null; route = route.firstChild) {
    if (route.component !== null) {
      chain.push(route);
    }
  }
  return chain;
}

/** The pieces a navigation asked the server for, a level at a time. */
function fetchPieces(url, from, signal) {
  const waiting = new Map();
  const arrived = new Map();
  let ended = false;
  const started = performance.now();
  /** For the lab: what this navigation was sent, and when. */
  const record = { url, from, levels: null, pieces: [], startedAt: started, endedAt: null };
  window.__navs.push(record);
  const give = (level, piece) => {
    const callback = waiting.get(level);
    if (callback !== undefined) {
      waiting.delete(level);
      callback(piece);
    } else if (piece !== null) {
      arrived.set(level, piece);
    }
  };
  const end = () => {
    ended = true;
    record.endedAt = Math.round(performance.now() - started);
    for (const level of [...waiting.keys()]) {
      give(level, null);
    }
  };
  (async () => {
    const response = await fetch(`/_pieces?url=${encodeURIComponent(url)}&from=${from}`, {
      signal,
    });
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      buffer += value;
      for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
        const line = JSON.parse(buffer.slice(0, at));
        buffer = buffer.slice(at + 1);
        if (Array.isArray(line.levels)) {
          record.levels = line.levels;
        }
        if (typeof line.markup === 'string') {
          line.since = started;
          record.pieces.push(line);
          const template = document.createElement('template');
          template.innerHTML = line.markup;
          line.host = template.content.firstElementChild;
          line.at = Math.round(performance.now() - started);
          line.host.setAttribute('data-piece', line.id);
          line.host.setAttribute('data-piece-level', line.level);
          line.host.setAttribute('data-piece-source', line.source);
          line.host.setAttribute('data-piece-at', Math.round(line.at));
          for (const element of [line.host, ...line.host.querySelectorAll('*')]) {
            element.__fromServer = line.level;
          }
          window.__navLog.push({
            url,
            level: line.level,
            id: line.id,
            source: line.source,
            at: line.at,
            ms: line.ms,
            renderer: line.renderer,
          });
          give(line.level, line);
        }
      }
    }
  })()
    .catch(() => {})
    .finally(end);
  return {
    take(level, callback) {
      if (arrived.has(level)) {
        const piece = arrived.get(level);
        arrived.delete(level);
        callback(piece);
      } else if (ended) {
        callback(null);
      } else {
        waiting.set(level, callback);
        return () => waiting.delete(level);
      }
      return () => {};
    },
  };
}
window.__navLog = [];
window.__navs = [];

class BrowserPieces {
  router = inject(Router);
  transferState = inject(TransferState);
  /** Where each level's piece comes from: the page's own response, until a navigation changes the level. */
  sources = new Map();
  fetching = null;

  constructor() {
    this.router.events.subscribe((event) => {
      if (event instanceof RoutesRecognized && this.router.navigated) {
        this.prepare(event.state);
      }
    });
  }

  /** A navigation is about to change some levels: their pieces are asked for now. */
  prepare(state) {
    const next = chainOf(state.root);
    const now = chainOf(this.router.routerState.snapshot.root);
    let from = 0;
    while (from < next.length && from < now.length && samePiece(next[from], now[from])) {
      from++;
    }
    if (from === next.length) {
      // Every route the URL leads to is kept: the components take the new parameters themselves.
      return;
    }
    this.fetching?.abort();
    this.fetching = new AbortController();
    const source = fetchPieces(state.url, from + 1, this.fetching.signal);
    for (let level = from + 1; level <= Math.max(next.length, now.length); level++) {
      this.sources.set(level, source);
    }
  }

  activate(outlet, request) {
    const source = this.sources.get(request.level) ?? P;
    let cancelled = false;
    outlet.holding.set(true);
    const cancel = source.take(request.level, (piece) => {
      if (cancelled) {
        return;
      }
      const ref =
        (piece === null ? null : this.adopt(outlet, request, piece)) ??
        this.create(outlet, request);
      outlet.show(ref);
    });
    return () => {
      cancelled = true;
      cancel();
    };
  }

  /** Creates the component on the piece's markup. Null when the piece is not this component's. */
  adopt(outlet, request, piece) {
    const views = this.transferState.get(NGH_DATA, null);
    const selector = reflectComponentType(request.component)?.selector;
    if (views === null || selector === undefined || !piece.host.matches(selector)) {
      piece.host.remove();
      return null;
    }
    // Where the view container puts a view: after the outlet's element.
    outlet.element.after(piece.host);
    outlet.element.replaceChildren();
    const base = views.length;
    views.push(...piece.views);
    rebase(piece.host, base);
    resolveTextMarkers(piece.host);
    Object.assign(request.state, piece.state);
    let ref = null;
    try {
      ref = createComponent(request.component, {
        hostElement: piece.host,
        environmentInjector: request.environmentInjector,
        elementInjector: request.injector(),
      });
      outlet.location.insert(ref.hostView);
      piece.hydratedAt = Math.round(performance.now() - (piece.since ?? P.startedAt));
      if (piece.since === undefined) {
        P.hydrated[piece.level] = piece.hydratedAt;
      }
    } catch (error) {
      console.error('[pieces] the piece could not be hydrated, rendering it here', error);
      ref?.destroy();
      piece.host.remove();
      return null;
    }
    return ref;
  }

  create(outlet, request) {
    outlet.element.replaceChildren();
    const ref = outlet.location.createComponent(request.component, {
      injector: request.injector(),
      environmentInjector: request.environmentInjector,
    });
    const host = ref.location.nativeElement;
    host.setAttribute('data-piece-level', request.level);
    host.setAttribute('data-piece-source', 'browser');
    return ref;
  }
}

// The root is a piece too. Until it is here there is nothing to bootstrap on.
const root = await new Promise((resolve) => P.take(0, resolve));
P.sink = true;
if (root === null) {
  (
    document.querySelector('piece-root') ?? document.body.appendChild(document.createElement('i'))
  ).replaceWith(document.createElement('app-root'));
} else {
  if (!root.host.isConnected) {
    document.querySelector('piece-root').replaceWith(root.host);
  }
  // What Angular's server writes at the end of a page: the root's hydration data.
  const state = document.createElement('script');
  state.id = 'ng-state';
  state.type = 'application/json';
  state.textContent = JSON.stringify({ __nghData__: root.views });
  document.body.appendChild(state);
}

window.__app = await bootstrapApplication(Shell, {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(routes),
    { provide: RouteReuseStrategy, useClass: PieceReuse },
    provideClientHydration(),
    {
      provide: VALUES,
      useValue: { locale: cookie('locale', 'en'), user: cookie('user', 'guest') },
    },
    { provide: PIECE_STATE, useValue: { ...root?.state } },
    { provide: PIECE_HOST, useFactory: () => new BrowserPieces() },
    // The router has to exist before the first navigation is recognized.
    { provide: ENVIRONMENT_INITIALIZER, multi: true, useValue: () => inject(PIECE_HOST) },
  ],
});
P.bootedAt = Math.round(performance.now() - P.startedAt);
window.__hydrated = true;
