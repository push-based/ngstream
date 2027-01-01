import { provideHttpClient, withInterceptors } from '@angular/common/http';
import type { ApplicationConfig } from '@angular/core';
import { provideClientHydration } from '@angular/platform-browser';
import { provideRouter, withInMemoryScrolling, withPreloading } from '@angular/router';
import { provideStreamHydration, streamHttpInterceptor } from '@push-based/ngstream-core';
import { platformRoutes, providePlatformRouter } from '@push-based/ngstream-platform-router';
import { PreloadMarked, routes } from './routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(
      platformRoutes(routes),
      // Angular's own way to load code ahead, for the browser's side of `/ahead`.
      withPreloading(PreloadMarked),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }),
    ),
    // For `pagePerUrl()`, which the server's side of `/item` says.
    providePlatformRouter(),
    provideClientHydration(),
    // These two let a page come in parts. `worker.ts` says which ones do.
    provideHttpClient(withInterceptors([streamHttpInterceptor])),
    provideStreamHydration(),
  ],
};
