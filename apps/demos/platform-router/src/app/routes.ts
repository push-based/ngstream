import type { Routes } from '@angular/router';
import { routeCache, routeSkeleton } from '@push-based/ngstream-platform-router';
import { catalogResources, todayResources, trailResources } from './trail-resources';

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
  {
    path: 'today',
    title: `Open today${DEMO}`,
    loadComponent: () => import('./pages/today').then((m) => m.Today),
    // The one page the router waits for, and the one the server does not keep:
    // what is open changes by the hour.
    resources: todayResources,
  },
  {
    path: 'how',
    title: `How it works${DEMO}`,
    loadComponent: () => import('./pages/how').then((m) => m.How),
  },
  { path: '**', redirectTo: '' },
];
