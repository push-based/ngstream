import { HttpBackend, provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, inject, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { EXAMPLE_RUNTIME, ExampleBackend } from '@ngstream/stream-example';
import { provideStreamHydration, streamHttpInterceptor } from '@push-based/ngstream-core';
import { routes } from './app.routes';
import { SlowApi } from './slow-api';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(withFetch(), withInterceptors([streamHttpInterceptor])),
    // After `provideHttpClient()`: the example's fake API, answered in-process.
    {
      provide: HttpBackend,
      // PROTOTYPE: the placeholder pages have an API of their own.
      useFactory: (): HttpBackend => {
        const slow = inject(SlowApi);
        const example = inject(ExampleBackend);
        return {
          handle: (request) =>
            request.url.includes('/api/reviews') ? slow.handle(request) : example.handle(request),
        };
      },
    },
    { provide: EXAMPLE_RUNTIME, useValue: 'the Angular CLI' },
    provideClientHydration(withEventReplay()),
    // After `provideClientHydration()`: it replaces a provider from there.
    provideStreamHydration(),
  ],
};
