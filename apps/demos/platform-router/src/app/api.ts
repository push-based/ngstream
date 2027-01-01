import {
  type HttpBackend,
  type HttpEvent,
  type HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { type Observable, from, map } from 'rxjs';
import type { By } from './cases';
import { DELAYS, wait } from './delays';

export const DATA_URL = '/api/data';

export interface Data {
  items: string[];
  /** Who asked for it. */
  loadedBy: By;
}

/** The demo's API: its answer after a while, for one item when the URL says which. */
export async function answer(loadedBy: By, url: string): Promise<Data> {
  await wait(DELAYS.data);
  const item = new URL(url, 'http://localhost').searchParams.get('item');
  const name = item === null ? 'Item' : `Item ${item}, part`;
  return { items: [1, 2, 3].map((n) => `${name} ${n}`), loadedBy };
}

/**
 * `HttpClient`'s way to the API on the server, which is the server the API is
 * on: it answers itself. The browser makes a request, to see in the Network panel.
 */
export class ServerBackend implements HttpBackend {
  handle({ url }: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    return from(answer('server', url)).pipe(map((body) => new HttpResponse({ status: 200, body })));
  }
}
