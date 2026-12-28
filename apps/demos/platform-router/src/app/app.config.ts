import { provideHttpClient } from '@angular/common/http';
import type { ApplicationConfig } from '@angular/core';
import { provideClientHydration } from '@angular/platform-browser';
import { provideRouter, withInMemoryScrolling, withPreloading } from '@angular/router';
import { platformRoutes } from '@push-based/ngstream-platform-router';
import { PreloadMarked, routes } from './routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(
      platformRoutes(routes),
      // Angular's own way to load code ahead, for the browser's side of `/ahead`.
      withPreloading(PreloadMarked),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }),
    ),
    provideClientHydration(),
    provideHttpClient(),
  ],
};
