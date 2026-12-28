import { inject } from '@angular/core';
import type { ResolveFn, Routes } from '@angular/router';
import { PLATFORM_ROUTER } from './platform-router';
import type { RenderOnChoice } from './render-on';
import { PLATFORM_SHELL, PlatformRouterSlot } from '../shared/shell';

/** Under a symbol, so it is in nobody's way in the routes' `data`. */
const FRAGMENT = Symbol('fragment');

export interface PlatformRoutesOptions {
  /**
   * Who renders the next page when the navigation, the route and the outlet do
   * not say: an answer, or a rule that gives one. Without it,
   * `providePlatformRouter()` decides, and the server where that is not there
   * either. With `browser`, only what asks for a fragment gets one: a link
   * with `renderOn="server"`, say, or a route with `data: renderOn('server')`.
   */
  renderOn?: RenderOnChoice;
}

/**
 * The application's routes, with the platform router for all of them.
 *
 * ```ts
 * provideRouter(platformRoutes(ROUTES))
 * ```
 *
 * They are put under one route that has no path and no component, so URLs and
 * outlets are what they were. Its resolver runs on every navigation, and is
 * where the fragment for the new page is fetched: the router waits for
 * resolvers before it activates anything, so the fragment is there when
 * `<platform-router-outlet />` is asked to show the page.
 *
 * In front of it goes a route that only a server's render of the shell takes:
 * there it matches every URL, so no route of the application is entered, and
 * the root outlet shows an empty element where the page goes.
 */
export function platformRoutes(routes: Routes, options: PlatformRoutesOptions = {}): Routes {
  const loadFragment: ResolveFn<boolean> = (_route, state) =>
    inject(PLATFORM_ROUTER).prepare(state, options.renderOn);

  return [
    {
      path: '**',
      canMatch: [() => inject(PLATFORM_SHELL, { optional: true }) === true],
      component: PlatformRouterSlot,
    },
    {
      path: '',
      runGuardsAndResolvers: 'always',
      resolve: { [FRAGMENT]: loadFragment },
      children: routes,
    },
  ];
}
