// The application of the route pieces spike, for the server and the browser.
//
//   /account/orders/7  ->  Shell  >  AccountLayout  >  OrderPage
//   level                  0         1                2
//
// Every level is a piece: one component's markup, with a hole where its outlet
// is. A piece says what its markup depends on (`vary`), and that is its key.
//
// The outlet is `<piece-outlet>`, on the contract the router publishes for
// outlets. What it does with a route is left to whoever provides `PIECE_HOST`:
// a renderer on the server (`renderer.mjs`), the browser (`client.mjs`).
import '@angular/compiler';
import {
  ChangeDetectorRef,
  Component,
  Directive,
  ElementRef,
  EventEmitter,
  InjectionToken,
  Injector,
  ViewContainerRef,
  inject,
  signal,
} from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRoute, ChildrenOutletContexts, RouterLink } from '@angular/router';

/** What a request says about its visitor: `{ locale, user }`. */
export const VALUES = new InjectionToken('VALUES');
/** Who decides where an outlet's component comes from. Null: the outlet creates it. */
export const PIECE_HOST = new InjectionToken('PIECE_HOST', { factory: () => null });
/** The level of the piece a component is in. The root component is level 0. */
export const PIECE_LEVEL = new InjectionToken('PIECE_LEVEL', { factory: () => 0 });
/**
 * What a piece was rendered from, besides its route: kept with its markup and
 * given back to the component that hydrates it. The root's is provided by the
 * application, every other by the outlet that creates the piece.
 */
export const PIECE_STATE = new InjectionToken('PIECE_STATE', { factory: () => ({}) });

/** What the root component's markup depends on. Routes say theirs in `data.piece`. */
export const ROOT_PIECE = { id: 'shell', vary: ['locale'] };

/**
 * A value of the request, read through the piece's state: on the server it is
 * recorded there, in the browser it comes from there, so a piece that was
 * stored hydrates with what it was rendered from.
 */
function requestValue(name) {
  const state = inject(PIECE_STATE);
  return (state[name] ??= inject(VALUES)[name]);
}

/** A route's id: the path patterns from the root. The same for every URL the route matches. */
export function pieceId(route) {
  const path = route.pathFromRoot
    .map((part) => part.routeConfig?.path ?? '')
    .filter((part) => part !== '')
    .join('/');
  return path === '' ? '(index)' : path;
}

const noop = () => {};

export class PieceOutlet {
  location = inject(ViewContainerRef);
  element = inject(ElementRef).nativeElement;
  contexts = inject(ChildrenOutletContexts);
  changeDetector = inject(ChangeDetectorRef);
  host = inject(PIECE_HOST);
  /** The level of the piece this outlet shows. */
  level = inject(PIECE_LEVEL) + 1;
  holding = signal(false);

  activateEvents = new EventEmitter();
  deactivateEvents = new EventEmitter();
  attachEvents = new EventEmitter();
  detachEvents = new EventEmitter();

  activated = null;
  route = null;
  /** Stops whatever is still on its way for the route that was activated last. */
  cancel = noop;

  get isActivated() {
    return this.activated !== null;
  }
  get component() {
    return this.activated?.instance ?? null;
  }
  get activatedRoute() {
    return this.route;
  }
  get activatedRouteData() {
    return this.route?.snapshot.data ?? {};
  }

  ngOnInit() {
    this.contexts.onChildOutletCreated('primary', this);
    // The router may have settled on a route before this outlet existed.
    const context = this.contexts.getContext('primary');
    if (this.activated === null && context?.route) {
      this.activateWith(context.route, context.injector);
    }
  }

  ngOnDestroy() {
    this.cancel();
    if (this.contexts.getContext('primary')?.outlet === this) {
      this.contexts.onChildOutletDestroyed('primary');
    }
  }

  activateWith(route, environmentInjector) {
    this.cancel();
    this.route = route;
    const component = route.snapshot.component;
    const state = {};
    const providers = [
      { provide: ActivatedRoute, useValue: route },
      {
        provide: ChildrenOutletContexts,
        useValue: this.contexts.getOrCreateContext('primary').children,
      },
      { provide: PIECE_LEVEL, useValue: this.level },
      { provide: PIECE_STATE, useValue: state },
    ];
    const request = {
      level: this.level,
      route,
      component,
      state,
      environmentInjector,
      /** The element injector of the piece's component. */
      injector: (more = []) =>
        Injector.create({ providers: [...providers, ...more], parent: this.location.injector }),
    };
    if (this.host === null) {
      this.show(
        this.location.createComponent(component, {
          injector: request.injector(),
          environmentInjector,
        }),
      );
    } else {
      this.cancel = this.host.activate(this, request) ?? noop;
    }
  }

  /** The piece's component exists: on what the server sent, or made here. */
  show(ref) {
    this.holding.set(false);
    this.activated = ref;
    this.changeDetector.markForCheck();
    this.activateEvents.emit(ref.instance);
  }

  deactivate() {
    this.cancel();
    this.cancel = noop;
    this.holding.set(false);
    const activated = this.activated;
    this.activated = null;
    this.route = null;
    if (activated !== null) {
      activated.destroy();
      this.deactivateEvents.emit(activated.instance);
    }
  }

  detach() {
    throw new Error('not in this spike');
  }
  attach() {
    throw new Error('not in this spike');
  }
}
Directive({
  selector: 'piece-outlet',
  host: { '[attr.data-level]': 'level', '[class.holding]': 'holding()' },
})(PieceOutlet);

// --- level 0 -------------------------------------------------------------------

export class Shell {
  locale = requestValue('locale');
  clicks = signal(0);
  nav = [
    ['/', 'Home'],
    ['/account/orders/7', 'Order 7'],
    ['/account/orders/8', 'Order 8'],
    ['/account/profile', 'Profile'],
    ['/about', 'About'],
  ];
  greeting = { en: 'Language: English', de: 'Sprache: Deutsch' }[this.locale] ?? this.locale;
}
Component({
  selector: 'app-root',
  imports: [PieceOutlet, RouterLink],
  template: `
    <header class="top">
      <a routerLink="/" class="brand">Pieces</a>
      <nav>
        @for (link of nav; track link[0]) {
          <a [routerLink]="link[0]">{{ link[1] }}</a>
        }
      </nav>
      <span class="locale">{{ greeting }}</span>
      <button type="button" class="count" (click)="clicks.set(clicks() + 1)">
        shell clicks: {{ clicks() }}
      </button>
    </header>
    <main><piece-outlet /></main>
    <footer>The shell: the same for everyone who reads {{ locale }}.</footer>
  `,
})(Shell);

// --- level 1 -------------------------------------------------------------------

export class AccountLayout {
  user = requestValue('user');
  clicks = signal(0);
  orders = [7, 8, 9];

  constructor() {
    inject(Title).setTitle(`Account of ${this.user}`);
  }
}
Component({
  selector: 'app-account',
  imports: [PieceOutlet, RouterLink],
  template: `
    <aside>
      <p class="who">
        Signed in as <strong>{{ user }}</strong>
      </p>
      <ul>
        @for (order of orders; track order) {
          <li><a [routerLink]="['/account/orders', order]">Order {{ order }}</a></li>
        }
        <li><a routerLink="/account/profile">Profile</a></li>
      </ul>
      <button type="button" class="count" (click)="clicks.set(clicks() + 1)">
        layout clicks: {{ clicks() }}
      </button>
    </aside>
    <section class="content"><piece-outlet /></section>
  `,
})(AccountLayout);

export class Home {
  locale = requestValue('locale');
  points = ['Every route level is a piece.', 'A piece has a key.', 'A stored piece is not run.'];

  constructor() {
    inject(Title).setTitle('Pieces');
  }
}
Component({
  selector: 'app-home',
  template: `
    <h1>Home</h1>
    <ul>
      @for (point of points; track point) {
        <li>{{ point }}</li>
      }
    </ul>
  `,
})(Home);

export class About {
  constructor() {
    inject(Title).setTitle('About');
  }
}
Component({
  selector: 'app-about',
  template: `<h1>About</h1>
    <p>A page directly under the shell.</p>`,
})(About);

// --- level 2 -------------------------------------------------------------------

export class OrderPage {
  route = inject(ActivatedRoute);
  id = Number(this.route.snapshot.paramMap.get('id'));
  clicks = signal(0);
  lines = Array.from({ length: 2 + (this.id % 3) }, (_, index) => ({
    name: `Item ${this.id}-${index + 1}`,
    price: (this.id * 7 + index * 13) % 90,
  }));
  total = this.lines.reduce((sum, line) => sum + line.price, 0);

  constructor() {
    inject(Title).setTitle(`Order ${this.id}`);
    inject(Meta).updateTag({ name: 'description', content: `Order ${this.id}: ${this.total} EUR` });
  }
}
Component({
  selector: 'app-order',
  template: `
    <h1>Order {{ id }}</h1>
    <table>
      <tbody>
        @for (line of lines; track line.name) {
          <tr>
            <td>{{ line.name }}</td>
            <td class="price">{{ line.price }} EUR</td>
          </tr>
        }
      </tbody>
    </table>
    @if (total > 0) {
      <p class="total">
        Total: <strong>{{ total }} EUR</strong>
      </p>
    }
    <button type="button" class="count" (click)="clicks.set(clicks() + 1)">
      page clicks: {{ clicks() }}
    </button>
  `,
})(OrderPage);

export class ProfilePage {
  user = requestValue('user');

  constructor() {
    inject(Title).setTitle(`Profile of ${this.user}`);
  }
}
Component({
  selector: 'app-profile',
  template: `<h1>Profile</h1>
    <p>
      Everything on this page is about <strong>{{ user }}</strong
      >.
    </p>`,
})(ProfilePage);

// `vary` is what the piece's own markup depends on. A piece also depends on
// what the pieces around it do, unless it says `isolated`: then its key is its
// own `vary` and nothing else, and one stored copy serves under any parent.
export const routes = [
  { path: '', pathMatch: 'full', component: Home, data: { piece: { vary: [] } } },
  { path: 'about', component: About, data: { piece: { vary: [] } } },
  {
    path: 'account',
    component: AccountLayout,
    data: { piece: { vary: ['user'] } },
    children: [
      {
        path: 'orders/:id',
        component: OrderPage,
        data: { piece: { vary: ['param:id'], isolated: true } },
      },
      { path: 'profile', component: ProfilePage, data: { piece: { vary: [] } } },
    ],
  },
];
