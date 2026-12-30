import type { Routes } from '@angular/router';
import {
  pagePerUrl,
  routeCache,
  routeSkeleton,
  speculate,
} from '@push-based/ngstream-platform-router';
import {
  catalogResources,
  regionHutsResources,
  regionTrailsResources,
  todayResources,
  trailResources,
} from './trail-resources';

/**
 * How long the server keeps what it rendered for a URL, in seconds. The trails
 * are the same for everyone, so the second visitor to ask for one gets the
 * first one's render.
 */
const KEPT_FOR = 60;

/** Every title ends with whose page it is. */
const DEMO = ' · platform router demo';

export const routes: Routes = [
  {
    path: '',
    title: `Trails${DEMO}`,
    loadComponent: () => import('./pages/catalog').then((m) => m.Catalog),
    resources: catalogResources,
    // What the page shows before the trails are here never changes.
    data: { ...routeSkeleton(), ...routeCache({ maxAge: KEPT_FOR }) },
  },
  {
    path: 'trail/:id',
    title: `A trail${DEMO}`,
    loadComponent: () => import('./pages/trail').then((m) => m.TrailPage),
    resources: trailResources,
    // Nor does it here: the same skeleton for every trail, fetched once.
    data: { ...routeSkeleton(), ...routeCache({ maxAge: KEPT_FOR }) },
  },
  // #docregion walk
  {
    // Not in the menu. The same page, where each trail is a page of its own:
    // the router does not keep the component from `/walk/1` to `/walk/2`, so
    // the server renders the next trail and a link to it has it fetched ahead.
    path: 'walk/:id',
    title: `A trail${DEMO}`,
    loadComponent: () => import('./pages/trail').then((m) => m.TrailPage),
    resources: trailResources,
    data: { ...routeSkeleton(), ...pagePerUrl(), ...routeCache({ maxAge: KEPT_FOR }) },
  },
  // #enddocregion walk
  {
    // Not in the menu. A page whose largest thing is an image that is only
    // known with its data: what is preloaded, by a document and by a link.
    // `speculate()` says what the links would do anyway; said by the route, it
    // also has the page fetched for Back when it was the visit's first.
    path: 'picture/:id',
    title: `A picture${DEMO}`,
    loadComponent: () => import('./pages/picture').then((m) => m.PicturePage),
    resources: trailResources,
    data: {
      ...routeSkeleton(),
      ...pagePerUrl(),
      ...speculate('visible'),
      ...routeCache({ maxAge: KEPT_FOR }),
    },
  },
  {
    path: 'today',
    title: `Open today${DEMO}`,
    loadComponent: () => import('./pages/today').then((m) => m.Today),
    // The one page the router waits for, and the one the server does not keep:
    // what is open changes by the hour.
    resources: todayResources,
  },
  // #docregion region
  {
    // A page with pages inside it: its own `<platform-router-outlet />` shows
    // one of the routes below. A click between those two keeps this page, and
    // the server renders the inner one alone.
    path: 'region/:slug',
    title: `A region${DEMO}`,
    loadComponent: () => import('./pages/region').then((m) => m.RegionPage),
    data: routeCache({ maxAge: KEPT_FOR }),
    children: [
      {
        path: '',
        loadComponent: () => import('./pages/region-trails').then((m) => m.RegionTrails),
        resources: regionTrailsResources,
        // With a skeleton, as a page of the root outlet can have, and kept for
        // longer than the page around it: a fragment for this level alone is
        // kept for as long as this route says.
        data: { ...routeSkeleton(), ...routeCache({ maxAge: 5 * KEPT_FOR }) },
      },
      {
        path: 'huts',
        title: `Huts of a region${DEMO}`,
        loadComponent: () => import('./pages/region-huts').then((m) => m.RegionHuts),
        // Not kept: the beds that are free change by the hour. The page around
        // it is, which does not matter to a fragment for this level alone.
        resources: regionHutsResources,
      },
    ],
  },
  // #enddocregion region
  {
    // Not in the menu. A page whose inner outlet is Angular's own
    // `<router-outlet />`, as in an application that takes up the platform
    // router one outlet at a time: the browser renders what goes in there.
    path: 'plain',
    title: `A plain outlet${DEMO}`,
    loadComponent: () => import('./pages/plain').then((m) => m.PlainPage),
    children: [
      { path: '', loadComponent: () => import('./pages/plain').then((m) => m.PlainFirst) },
      { path: 'second', loadComponent: () => import('./pages/plain').then((m) => m.PlainSecond) },
    ],
  },
  {
    path: 'how',
    title: `How it works${DEMO}`,
    loadComponent: () => import('./pages/how').then((m) => m.How),
  },
  { path: '**', redirectTo: '' },
];
