import {
  type HttpBackend,
  type HttpEvent,
  type HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { Injectable } from '@angular/core';
import { type Observable, map, timer } from 'rxjs';

/**
 * Stands in for an API. It takes two seconds, or what `ms` in the URL says.
 * Remove it once you have a real one.
 */
@Injectable({ providedIn: 'root' })
export class SlowApi implements HttpBackend {
  handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    const url = new URL(request.url, 'http://localhost');
    const name = url.searchParams.get('name') ?? 'reviews';
    return timer(Number(url.searchParams.get('ms') ?? 2000)).pipe(
      map(
        () =>
          new HttpResponse({
            body: [`${name}: dry after a day in the rain.`, `${name}: order a size up.`],
          }),
      ),
    );
  }
}
