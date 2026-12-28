import { ApplicationConfig } from '@angular/core';
import { provideFastSVG } from '@push-based/ngx-fast-svg';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { tmdbContentTypeInterceptor } from './data-access/api/tmdbContentTypeInterceptor';
import { tmdbReadAccessInterceptor } from './auth/tmdb-http-interceptor.feature';
import { provideTmdbImageLoader } from './data-access/images/image-loader';
import {
  provideRouter,
  TitleStrategy,
  withInMemoryScrolling,
  withRouterConfig,
  withRouterResources,
} from '@angular/router';
import { platformRoutes, providePlatformRouter } from '@push-based/ngstream-platform-router';
import { PageTitleStrategy } from './shared/router/page-title';
import { provideScrollBackWhenLongEnough } from './shared/router/scroll-back';
import { ROUTES } from './routes';
import { provideStreamHydration, streamHttpInterceptor } from '@push-based/ngstream-core';
import {
  provideClientHydration,
  withEventReplay,
  withHttpTransferCacheOptions,
} from '@angular/platform-browser';

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(
      withInterceptors([
        streamHttpInterceptor,
        tmdbContentTypeInterceptor,
        tmdbReadAccessInterceptor,
      ]),
    ),
    provideTmdbImageLoader(),
    provideFastSVG({ url: (name: string) => `assets/svg-icons/${name}.svg` }),
    // #docregion scrolling
    // Every route, under one that fetches the next page's markup from the
    // server before the router shows it; `<platform-router-outlet />` hydrates it.
    provideRouter(
      platformRoutes(ROUTES),
      // The pages' data is their routes': see `routes.ts`.
      withRouterResources(),
      // A page starts at its top, and Back returns to where the last one was
      // left. A link that keeps the page it is on says `scroll="manual"`.
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }),
      // A page inside a movie's page reads the movie's id off the route above it.
      withRouterConfig({ paramsInheritanceStrategy: 'always' }),
    ),
    // Back to a list that had grown: it is scrolled once it is as long again.
    provideScrollBackWhenLongEnough(),
    // #enddocregion scrolling
    // A link with `speculate` has its page rendered ahead of the click. Each of
    // those renders asks TMDB up to three things and a list shows twenty
    // posters, so only three are rendered at a time. A list, a movie's cast
    // and the movies like it are some sixty links: 300 pages are kept, so a
    // visitor who opens a few movies from a list comes back to pages that are
    // still here, not to ones that are asked for again.
    providePlatformRouter({ speculateAtOnce: 3, speculateKept: 300 }),
    // Tab titles: "Fight Club · NgStream movie browser" (see
    // `shared/router/page-title.ts`).
    { provide: TitleStrategy, useClass: PageTitleStrategy },
    provideClientHydration(
      withEventReplay(),
      // Every TMDB request carries the read access token, and Angular leaves
      // authenticated requests out of the transfer cache unless told
      // otherwise. The token ships in the client bundle anyway, and without
      // the cache the client would refetch what the server just rendered.
      withHttpTransferCacheOptions({ includeRequestsWithAuthHeaders: true }),
    ),
    // After `provideClientHydration()`: it replaces a provider from there.
    provideStreamHydration(),
  ],
};
