import { Routes } from '@angular/router';
import {
  pagePerUrl,
  routeCache,
  routeSkeleton,
  speculate,
} from '@push-based/ngstream-platform-router';
import {
  movieCastResources,
  movieDetailResources,
  movieReviewsResources,
  movieSimilarResources,
} from './pages/movie-detail-page/movie-detail-page.resources';
import { movieListResources } from './pages/movie-list-page/movie-list-page.resources';
import { personDetailResources } from './pages/person-detail-page/person-detail-page.resources';

/**
 * The three main pages load their data as their route's `resources`: see the
 * `*.resources.ts` file next to each. Every resource is `nonBlocking()`, so a
 * route can say two more things in its `data`:
 *
 *  - `routeSkeleton()`: what the page shows while its data loads is the same
 *    for every URL of the route, so the browser fetches it once and shows it
 *    the moment a link is clicked;
 *  - `speculate('visible')`: a link with the `speculate` attribute has its page
 *    rendered on the server while the link is in view;
 *  - `pagePerUrl()`: the router does not keep the component from one URL of
 *    the route to the next, so that click is rendered on the server and can
 *    be fetched ahead like any other;
 *  - `routeCache({ maxAge })`: the server renders none of these for a visitor.
 *    They are the same for everyone, so it keeps what it rendered for a URL
 *    and sends that again for as long as the route says. Fetching ahead asks
 *    for many pages, and most of those requests are then answered from what
 *    another visitor's click or scroll left there.
 */

/** A list changes as films come and go; what is known of a film or a person hardly does. */
const LIST_KEPT_FOR = 5 * 60;
const DETAIL_KEPT_FOR = 30 * 60;

export const ROUTES: Routes = [
  // #docregion list
  {
    path: 'list/:type/:identifier',
    loadComponent: () => import('./pages/movie-list-page/movie-list-page.component'),
    resources: movieListResources,
    // A search has no billboard, so the skeleton is another one for `type=search`.
    // `pagePerUrl()`: from one list to the next the router would keep the
    // component, and the browser would load the next list. Each list is a page
    // of its own instead, so the server renders it, and the menu's links have
    // their lists fetched ahead from a list as they have from a movie.
    data: {
      ...routeSkeleton({ vary: ['type'] }),
      ...pagePerUrl(),
      ...speculate('visible'),
      ...routeCache({ maxAge: LIST_KEPT_FOR }),
    },
  },
  // #enddocregion list
  // #docregion movie
  {
    // A page with pages inside it: its own `<platform-router-outlet />` shows
    // one of the routes below. A click between those keeps the movie's page,
    // and the server renders the inner one alone: the route level below this.
    path: 'detail/movie/:identifier',
    loadComponent: () => import('./pages/movie-detail-page/movie-detail-page.component'),
    resources: movieDetailResources,
    data: {
      ...routeSkeleton(),
      ...speculate('visible'),
      ...routeCache({ maxAge: DETAIL_KEPT_FOR }),
    },
    children: [
      {
        // The cast: what a movie's page shows first.
        path: '',
        loadComponent: () => import('./pages/movie-detail-page/movie-cast.component'),
        resources: movieCastResources,
        // Each has a skeleton and a lifetime of its own: a fragment for this
        // level alone is named and kept by what its own route says.
        data: { ...routeSkeleton(), ...routeCache({ maxAge: DETAIL_KEPT_FOR }) },
      },
      {
        path: 'reviews',
        loadComponent: () => import('./pages/movie-detail-page/movie-reviews.component'),
        resources: movieReviewsResources,
        data: { ...routeSkeleton(), ...routeCache({ maxAge: DETAIL_KEPT_FOR }) },
      },
      {
        path: 'similar',
        loadComponent: () => import('./pages/movie-detail-page/movie-similar.component'),
        resources: movieSimilarResources,
        data: { ...routeSkeleton(), ...routeCache({ maxAge: DETAIL_KEPT_FOR }) },
      },
    ],
  },
  // #enddocregion movie
  {
    path: 'detail/list/:identifier',
    title: 'My list',
    loadChildren: () => import('./pages/account-feature/list-detail-page/list-detail-page.routes'),
  },
  {
    path: 'detail/person/:identifier',
    loadComponent: () => import('./pages/person-detail-page/person-detail-page.component'),
    resources: personDetailResources,
    // The chosen order of the filmography is shown outside the page's blocks.
    data: {
      ...routeSkeleton({ vary: ['sort_by'] }),
      ...speculate('visible'),
      ...routeCache({ maxAge: DETAIL_KEPT_FOR }),
    },
  },
  {
    path: 'account',
    loadChildren: () => import('./pages/account-feature/account-feature-page.routes'),
  },
  {
    path: 'page-not-found',
    title: 'Page not found',
    loadComponent: () => import('./pages/not-found-page/not-found-page.component'),
  },
  {
    path: '**',
    redirectTo: 'list/category/popular',
  },
];
