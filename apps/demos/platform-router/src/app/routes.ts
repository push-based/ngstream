import { Service } from '@angular/core';
import type { Data, PreloadingStrategy, Route, Routes } from '@angular/router';
import { type Observable, of } from 'rxjs';
import {
  pagePerUrl,
  renderOn,
  routeCache,
  routeSkeleton,
  speculate,
} from '@push-based/ngstream-platform-router';
import { BOTH, type By, CASES } from './cases';
import { slowly } from './delays';
import { DataPage } from './pages/data';
import { Home } from './pages/home';
import { ItemPage } from './pages/item';
import { InnerPage, NestedPage } from './pages/nested';
import { PlainPage } from './pages/plain';

/** Every title ends with whose page it is. */
const DEMO = ' · platform router demo';

/** What a case's page is told, and who renders it. */
function about(path: string, by: By, more: Data = {}) {
  const shown = CASES.find((one) => one.path === path);
  return {
    title: `${shown?.name}, ${by}${DEMO}`,
    data: { ...renderOn(by), ...more, case: shown, by },
  };
}

/** Loads the code of the routes that say `preload` as soon as the first page is up. */
@Service()
export class PreloadMarked implements PreloadingStrategy {
  preload(route: Route, load: () => Observable<unknown>): Observable<unknown> {
    return route.data?.['preload'] === true ? load() : of(null);
  }
}

/** What is loaded ahead: for the browser only Angular can, and only the code. */
const AHEAD = {
  browser: { preload: true },
  // The page's HTML, its data included, and its code. Used for five minutes.
  server: speculate({ content: 'visible', maxAge: 300 }),
};

/** The same, of the page without its data. In the browser that is its code again. */
const SKELETON_AHEAD = {
  browser: { preload: true },
  // One skeleton for the route, whatever the URL: its page has nothing of the URL in it.
  server: { ...routeSkeleton(), ...speculate({ skeleton: 'visible', content: 'never' }) },
};

/** Without this, the router keeps the page between items, and the browser renders the next one. */
const A_PAGE_EACH = { browser: {}, server: pagePerUrl() };

/** How long a render is good for, in seconds: on the server, and in the browser that has it. */
const KEPT = { browser: {}, server: routeCache({ maxAge: 60 }) };

export const routes: Routes = [
  { path: '', title: `Pick a navigation${DEMO}`, component: Home, data: renderOn('browser') },
  // Every case twice: all that differs is `renderOn`.
  ...BOTH.flatMap((by): Routes => [
    { path: `plain/${by}`, component: PlainPage, ...about('plain', by) },
    {
      path: `lazy/${by}`,
      loadComponent: slowly(`/lazy/${by}`, () => import('./pages/lazy').then((m) => m.LazyPage)),
      ...about('lazy', by),
    },
    { path: `data/${by}`, component: DataPage, ...about('data', by) },
    {
      path: `lazy-data/${by}`,
      loadComponent: slowly(`/lazy-data/${by}`, () =>
        import('./pages/lazy-data').then((m) => m.LazyDataPage),
      ),
      ...about('lazy-data', by),
    },
    {
      path: `parts/${by}`,
      loadComponent: slowly(`/parts/${by}`, () =>
        import('./pages/in-parts').then((m) => m.InPartsPage),
      ),
      ...about('parts', by),
    },
    { path: `item/${by}/:id`, component: ItemPage, ...about('item', by, A_PAGE_EACH[by]) },
    { path: `kept/${by}`, component: DataPage, ...about('kept', by, KEPT[by]) },
    {
      path: `skeleton/${by}`,
      loadComponent: slowly(`/skeleton/${by}`, () =>
        import('./pages/in-parts').then((m) => m.InPartsPage),
      ),
      ...about('skeleton', by, SKELETON_AHEAD[by]),
    },
    {
      path: `ahead/${by}`,
      loadComponent: slowly(`/ahead/${by}`, () =>
        import('./pages/lazy-data').then((m) => m.LazyDataPage),
      ),
      ...about('ahead', by, AHEAD[by]),
    },
    {
      path: `nested/${by}`,
      component: NestedPage,
      ...about('nested', by),
      children: [
        { path: 'one', component: InnerPage, data: { name: 'Inner page one' } },
        { path: 'two', component: InnerPage, data: { name: 'Inner page two' } },
        { path: '', pathMatch: 'full', redirectTo: 'one' },
      ],
    },
  ]),
  { path: '**', redirectTo: '' },
];
