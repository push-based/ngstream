import { type HttpBackend, type HttpEvent, HttpResponse } from '@angular/common/http';
import { type Observable, from, map } from 'rxjs';
import type { By } from './cases';
import { DELAYS, wait } from './delays';

export const DATA_URL = '/api/data';

export interface Data {
  items: string[];
  /** Who asked for it. */
  loadedBy: By;
}

/** The demo's API: one answer, after a while. */
export async function answer(loadedBy: By): Promise<Data> {
  await wait(DELAYS.data);
  return { items: ['Item 1', 'Item 2', 'Item 3'], loadedBy };
}

/**
 * `HttpClient`'s way to the API on the server, which is the server the API is
 * on: it answers itself. The browser makes a request, to see in the Network panel.
 */
export class ServerBackend implements HttpBackend {
  handle(): Observable<HttpEvent<unknown>> {
    return from(answer('server')).pipe(map((body) => new HttpResponse({ status: 200, body })));
  }
}
