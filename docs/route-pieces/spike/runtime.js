// The browser's half of the response, inlined into the page. It exists before
// the application does, and each piece's own script calls into it while the
// parser is still receiving the response.
//
// Until the application is here it puts a piece where it shows: inside the
// outlet element of the piece around it. An element's children are nothing to
// Angular's hydration of that piece, whose template has none there. From then
// on it only hands pieces over: to the outlet that is waiting for one, or to
// `got`, where an outlet that does not exist yet will look.
(() => {
  var P = (window.__pieces = Object.assign(
    { got: {}, placed: {}, taken: {}, waiters: {}, ended: false, sink: false, log: [] },
    window.__piecesInit,
  ));
  var start = (P.startedAt = performance.now());
  /** When Angular created each piece's component, for the lab. */
  P.hydrated = {};

  function outlet(level) {
    return document.querySelector('piece-outlet[data-level="' + level + '"]');
  }

  /** For the lab and the checks: which piece an element came with, and from where. */
  function mark(piece) {
    var host = piece.host;
    var all = host.querySelectorAll('*');
    host.setAttribute('data-piece', piece.id);
    host.setAttribute('data-piece-level', piece.level);
    host.setAttribute('data-piece-source', piece.source);
    host.setAttribute('data-piece-at', Math.round(piece.at));
    host.__fromServer = piece.level;
    for (var i = 0; i < all.length; i++) {
      all[i].__fromServer = piece.level;
    }
  }

  /** A piece's record of what its render did to the head, done again here. The deepest title wins. */
  function head(piece) {
    var record = piece.head || {};
    if (record.title && piece.level >= (P.titleLevel || 0)) {
      P.titleLevel = piece.level;
      document.title = record.title;
    }
    (record.meta || []).forEach(function (tag) {
      var element = document.head.querySelector('meta[name="' + tag.name + '"]');
      if (!element) {
        element = document.head.appendChild(document.createElement('meta'));
        element.setAttribute('name', tag.name);
      }
      element.setAttribute('content', tag.content);
    });
  }

  function place(piece) {
    if (piece.level === 0) {
      var slot = document.querySelector('piece-root');
      if (!slot) return false;
      slot.replaceWith(piece.host);
    } else {
      var into = outlet(piece.level);
      if (!into || into.firstElementChild) return false;
      into.appendChild(piece.host);
    }
    P.placed[piece.level] = true;
    return true;
  }

  /** A piece that has just been placed may hold the outlet another one was waiting for. */
  function settle() {
    for (var again = true; again;) {
      again = false;
      for (var level in P.got) {
        if (!P.placed[level] && !P.taken[level] && place(P.got[level])) again = true;
      }
    }
  }

  function receive(piece) {
    piece.at = performance.now() - start;
    mark(piece);
    // Only until the application runs. From then on a piece's component sets
    // its own title when it is created, and a piece that arrives for a level
    // the visitor has left must not change the title of the page they are on.
    if (!P.sink) head(piece);
    P.got[piece.level] = piece;
    P.log.push({
      level: piece.level,
      id: piece.id,
      source: piece.source,
      at: Math.round(piece.at),
      ms: piece.ms,
      renderer: piece.renderer,
      before: !P.sink,
    });
    var waiter = P.waiters[piece.level];
    if (waiter) {
      delete P.waiters[piece.level];
      waiter(piece);
    } else if (!P.sink) {
      settle();
    }
  }

  // The pieces the document itself holds, one inside the other.
  (P.inline || []).forEach(function (piece) {
    piece.host =
      piece.level === 0
        ? document.body.querySelector(piece.selector)
        : outlet(piece.level).firstElementChild;
    P.placed[piece.level] = true;
    piece.inline = true;
    receive(piece);
  });

  P.push = function (piece) {
    var template = document.querySelector('template[data-piece-frame="' + piece.level + '"]');
    piece.host = template.content.firstElementChild;
    template.remove();
    receive(piece);
    if (document.currentScript) document.currentScript.remove();
  };

  /** Asks for a level's piece: now if it is here, when it comes, or null when it never will. */
  P.take = function (level, callback) {
    var promised = P.levels.some(function (entry) {
      return entry.level === level;
    });
    if (P.taken[level] || !promised) {
      callback(null);
    } else if (P.got[level]) {
      P.taken[level] = true;
      callback(P.got[level]);
    } else if (P.ended) {
      callback(null);
    } else {
      P.waiters[level] = function (piece) {
        if (piece) P.taken[level] = true;
        callback(piece);
      };
      return function () {
        delete P.waiters[level];
      };
    }
    return function () {};
  };

  /** The response is over. Whoever still waits is told that nothing is coming. */
  P.end = function () {
    if (P.ended) return;
    P.ended = true;
    P.endedAt = Math.round(performance.now() - start);
    for (var level in P.waiters) {
      var waiter = P.waiters[level];
      delete P.waiters[level];
      waiter(null);
    }
  };
  // A response that broke off never says that it ended.
  document.addEventListener('DOMContentLoaded', P.end);
})();
