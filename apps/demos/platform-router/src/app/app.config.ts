import { HttpBackend, provideHttpClient, withInterceptors } from '@angular/common/http';
import type { ApplicationConfig } from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import {
  provideRouter,
  withInMemoryScrolling,
  withRouterConfig,
  withRouterResources,
} from '@angular/router';
import {
  FRAGMENT_LOADER,
  FRAGMENT_PARTS_LOADER,
  platformRoutes,
  providePlatformRouter,
} from '@push-based/ngstream-platform-router';
import { provideStreamHydration, streamHttpInterceptor } from '@push-based/ngstream-core';
import { DemoBackend } from './demo-backend';
import { switchedFragmentLoader, switchedFragmentPartsLoader } from './fragment-switch';
import { routes } from './routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(withInterceptors([streamHttpInterceptor])),
    // After `provideHttpClient()`: answers every request in-process, with a
    // delay. See `DemoBackend`.
    { provide: HttpBackend, useExisting: DemoBackend },
    // The platform router, for every route: the routes go under one whose
    // resolver fetches the next page from the server, and `<platform-router-outlet />`
    // in the root component hydrates what it fetched.
    provideRouter(
      platformRoutes(routes),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }),
      // The pages' data is their routes': see `trail-resources.ts`.
      withRouterResources(),
      // A route inside a region's page reads the region off the route above it.
      withRouterConfig({ paramsInheritanceStrategy: 'always' }),
    ),
    // With the defaults. It is also what tells the router not to keep the
    // component of a route that says `pagePerUrl()`: see `/walk/:id`.
    providePlatformRouter(),
    provideClientHydration(withEventReplay()),
    // After `provideClientHydration()`: it replaces a provider from there. The
    // page load is a streamed document, as in the streaming demo.
    provideStreamHydration(),
    // Only for the demo's on/off switch; an app needs no loader of its own.
    { provide: FRAGMENT_LOADER, useFactory: switchedFragmentLoader },
    { provide: FRAGMENT_PARTS_LOADER, useFactory: switchedFragmentPartsLoader },
  ],
};
