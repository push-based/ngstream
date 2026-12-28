import { isPlatformBrowser } from '@angular/common';
import { PLATFORM_ID, type Type, inject } from '@angular/core';

/** Made up, so that the waits can be seen: how long lazy code and data take, in milliseconds. */
export const DELAYS = { code: 400, data: 600 } as const;

export const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** What the measures `slowly()` leaves for the log start with; the page's URL follows. */
export const CODE = 'code for ';

/**
 * A `loadComponent` for the page at `url` whose code takes `DELAYS.code` to arrive in the browser.
 * The platform router asks for the code while the server renders, and Angular
 * asks again afterwards: both get the same load.
 */
export function slowly(
  url: string,
  load: () => Promise<Type<unknown>>,
): () => Promise<Type<unknown>> {
  let loading: Promise<Type<unknown>> | undefined;

  return () => {
    // The server has the code, and must not share a promise between requests.
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      return load();
    }
    if (loading === undefined) {
      const start = performance.now();
      loading = Promise.all([load(), wait(DELAYS.code)]).then(([component]) => {
        performance.measure(CODE + url, { start, end: performance.now() });
        return component;
      });
    }
    return loading;
  };
}
