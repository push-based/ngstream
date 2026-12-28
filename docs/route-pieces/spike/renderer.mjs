// A renderer: the only process of the spike that has Angular's server in it.
// It is told which pieces of a URL to render and sends each back when it is
// ready. `gateway.mjs` starts as many as it is asked to, with `fork()`: one
// stands for one isolate, the way one Durable Object would.
//
//   { job, url, wanted, values, wait, cpu, fail }
//       wanted   the ids of the pieces to build, or null for all of them
//       wait     per piece id, milliseconds it waits for its data (the renderer is free meanwhile)
//       cpu      per piece id, milliseconds of work it costs (the renderer is busy meanwhile)
//       fail     the ids of pieces that are never sent, as when a render dies
//   -> { job, type: 'plan', chain }     what the URL leads to: every level, built or not
//   -> { job, type: 'piece', piece }    once for each piece that was built
//   -> { job, type: 'done' }
//
// One application is started for a job, whatever it builds. A level that is
// not wanted still runs, with a renderer that builds nothing: its component is
// constructed, so what it provides is there for the levels below it, and it
// costs no markup. This is "parents, no DOM" from the fragment rendering
// record, for any set of levels.
globalThis.ngServerMode = true;

await import('@angular/compiler');
const {
  ApplicationRef,
  DOCUMENT,
  RendererFactory2,
  TransferState,
  createComponent,
  inject,
  reflectComponentType,
  ɵannotateForHydration,
} = await import('@angular/core');
const { Meta, Title, createApplication, provideClientHydration, ɵDomRendererFactory2 } =
  await import('@angular/platform-browser');
const { INITIAL_CONFIG, platformServer, provideServerRendering } =
  await import('@angular/platform-server');
const { provideRouter } = await import('@angular/router');
const { PIECE_HOST, PIECE_STATE, ROOT_PIECE, Shell, VALUES, pieceId, routes } =
  await import('./app.mjs');
const { nameTemplates } = await import('../../partial-html-updates/spike/template-ids.server.mjs');

const EMPTY_DOCUMENT = '<html><head></head><body></body></html>';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Work, as opposed to waiting: nothing else happens in this process meanwhile. */
function busy(ms) {
  const until = performance.now() + ms;
  while (performance.now() < until);
}

// --- a renderer that builds nothing ----------------------------------------------

const stub = () => ({ skipped: true });
const nothing = () => {};
const nullRenderer = {
  data: {},
  destroy: nothing,
  destroyNode: null,
  createElement: stub,
  createComment: stub,
  createText: stub,
  appendChild: nothing,
  insertBefore: nothing,
  removeChild: nothing,
  selectRootElement: stub,
  parentNode: () => null,
  nextSibling: () => null,
  setAttribute: nothing,
  removeAttribute: nothing,
  addClass: nothing,
  removeClass: nothing,
  setStyle: nothing,
  removeStyle: nothing,
  setProperty: nothing,
  setValue: nothing,
  listen: () => nothing,
};

/** What a piece's render did to the document's head, to be done again wherever the piece goes. */
function headRecorder() {
  const head = { title: null, meta: [] };
  const title = { setTitle: (value) => (head.title = value), getTitle: () => head.title ?? '' };
  const meta = {
    updateTag: (tag) => (head.meta.push(tag), null),
    addTag: (tag) => (head.meta.push(tag), null),
    addTags: (tags) => (head.meta.push(...tags), []),
    getTag: () => null,
    getTags: () => [],
    removeTag: nothing,
    removeTagElement: nothing,
  };
  return {
    head,
    providers: [
      { provide: Title, useValue: title },
      { provide: Meta, useValue: meta },
    ],
  };
}

/**
 * The server's side of `<piece-outlet>`. A piece's component is created apart
 * from the piece around it: its host is a root of its own in the document, and
 * the outlet's view container stays empty. So each piece is serialized with a
 * hole where its outlet is, and none holds another.
 */
class ServerPieces {
  appRef = inject(ApplicationRef);
  doc = inject(DOCUMENT);
  /** Every level the URL leads to, in order. */
  levels = [];
  /** Read by the renderer factory: whether the component created next is built. */
  building = false;

  constructor(wanted) {
    this.wanted = wanted;
  }

  wants(id) {
    return this.wanted === null || this.wanted.includes(id);
  }

  activate(outlet, { level, route, component, state, environmentInjector, injector }) {
    const id = pieceId(route);
    const recorder = headRecorder();
    const built = this.wants(id);
    this.building = built;
    let ref;
    try {
      ref = createComponent(component, {
        environmentInjector,
        elementInjector: injector(recorder.providers),
      });
    } finally {
      this.building = false;
    }
    if (built) {
      // Annotation only looks at what is in the document.
      this.doc.body.appendChild(ref.location.nativeElement);
    }
    this.appRef.attachView(ref.hostView);
    this.levels[level] = {
      level,
      id,
      built,
      ref,
      state,
      head: recorder.head,
      selector: reflectComponentType(component)?.selector,
      vary: route.snapshot.data.piece?.vary ?? null,
      isolated: route.snapshot.data.piece?.isolated === true,
      params: { ...route.snapshot.params },
    };
    outlet.show(ref);
    return () => {};
  }
}

/** A piece's markup with `ngh` numbers of its own, and the entries they point at. */
function cut(host, views) {
  const own = [];
  const places = new Map();
  for (const element of [host, ...host.querySelectorAll('[ngh]')]) {
    const value = element.getAttribute('ngh');
    if (value === null) {
      continue;
    }
    element.setAttribute(
      'ngh',
      value
        .split('|')
        .map((part) => {
          if (part === '') {
            return part;
          }
          let place = places.get(part);
          if (place === undefined) {
            place = own.push(views[Number(part)]) - 1;
            places.set(part, place);
          }
          return String(place);
        })
        .join('|'),
    );
  }
  return { markup: host.outerHTML, views: own };
}

export async function renderPieces({ url, wanted, values, wait = {}, cpu = {}, fail = [] }, send) {
  const started = performance.now();
  const platformRef = platformServer([
    { provide: INITIAL_CONFIG, useValue: { document: EMPTY_DOCUMENT, url } },
  ]);
  try {
    const rootState = {};
    const rootRecorder = headRecorder();
    const appRef = await createApplication(
      {
        providers: [
          provideRouter(routes),
          provideClientHydration(),
          provideServerRendering(),
          { provide: VALUES, useValue: values },
          { provide: PIECE_STATE, useValue: rootState },
          ...rootRecorder.providers,
          { provide: PIECE_HOST, useFactory: () => new ServerPieces(wanted) },
          {
            provide: RendererFactory2,
            useFactory: () => {
              const dom = inject(ɵDomRendererFactory2);
              const pieces = inject(PIECE_HOST);
              return {
                // Asked without a host for the host of a component that is
                // created by code, and with it for the component's own view.
                createRenderer: (host, type) =>
                  (host === null ? pieces.building : host.skipped !== true)
                    ? dom.createRenderer(host, type)
                    : nullRenderer,
                begin: () => dom.begin?.(),
                end: () => dom.end?.(),
              };
            },
          },
        ],
      },
      { platformRef },
    );
    const doc = platformRef.injector.get(DOCUMENT);
    const pieces = appRef.injector.get(PIECE_HOST);

    const rootBuilt = pieces.wants(ROOT_PIECE.id);
    const rootHost = rootBuilt ? doc.body.appendChild(doc.createElement('app-root')) : stub();
    pieces.building = rootBuilt;
    const root = appRef.bootstrap(Shell, { hostElement: rootHost });
    pieces.building = false;
    pieces.levels[0] = {
      level: 0,
      id: ROOT_PIECE.id,
      built: rootBuilt,
      ref: root,
      state: rootState,
      head: rootRecorder.head,
      selector: 'app-root',
      vary: ROOT_PIECE.vary,
      isolated: false,
      params: {},
    };
    await appRef.whenStable();

    const levels = pieces.levels;
    send({
      type: 'plan',
      chain: levels.map(({ level, id, vary, isolated, params, selector }) => ({
        level,
        id,
        vary,
        isolated,
        params,
        selector,
      })),
    });

    const built = levels.filter((level) => level.built);
    const views = built.map((level) => level.ref.hostView);
    // So that a piece another process renders names its templates the same.
    nameTemplates(views);
    ɵannotateForHydration({ injector: appRef.injector, _views: views }, doc);
    const all = JSON.parse(appRef.injector.get(TransferState).toJson()).__nghData__ ?? [];
    const structure = performance.now() - started;

    await Promise.all(
      built.map(async ({ level, id, ref, state, head, selector }) => {
        const piece = {
          level,
          id,
          selector,
          ...cut(ref.location.nativeElement, all),
          state,
          head,
          renderer: process.pid,
        };
        await sleep(wait[id] ?? 0);
        busy(cpu[id] ?? 0);
        if (!fail.includes(id)) {
          send({ type: 'piece', piece: { ...piece, ms: Math.round(performance.now() - started) } });
        }
      }),
    );
    send({ type: 'done', structure: Math.round(structure * 10) / 10 });
  } finally {
    platformRef.destroy();
  }
}

// As a child process of the gateway.
if (typeof process.send === 'function') {
  process.on('message', (job) => {
    renderPieces(job, (message) => process.send({ job: job.job, ...message })).catch((error) => {
      console.error(`[renderer ${process.pid}]`, error);
      process.send({ job: job.job, type: 'error', message: String(error?.stack ?? error) });
    });
  });
  process.send({ type: 'ready' });
}
