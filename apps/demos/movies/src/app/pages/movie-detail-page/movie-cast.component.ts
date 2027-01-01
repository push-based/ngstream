import { isPlatformBrowser } from '@angular/common';
import { Component, effect, inject, PLATFORM_ID, signal } from '@angular/core';
import { routeResources } from '../../shared/router/route-resources';
import { CastListSkeletonComponent } from '../../ui/pattern/cast-list/cast-list-skeleton.component';
import { CastListComponent } from '../../ui/pattern/cast-list/cast-list.component';
import type { movieCastResources } from './movie-detail-page.resources';

/**
 * A movie's cast: the page inside the movie's page that is shown first.
 *
 * It is a route of its own under `detail/movie/:identifier`, shown in the
 * movie page's `<platform-router-outlet />`. A click from the reviews or from
 * "More like this" to here keeps the movie's page, and the server renders this
 * component alone: the route level below the movie's.
 *
 * It asks nothing of the page around it. What it shows is its own route's.
 *
 * The faces are some twenty links, and the movie's own block hydrates at the
 * same moment. They wait until the browser is idle, so the two are two short
 * tasks and not a long one.
 */
@Component({
  imports: [CastListComponent, CastListSkeletonComponent],
  selector: 'ct-movie-cast',
  template: `
    <h2 class="sr-only">Cast</h2>
    @defer (on immediate; hydrate when cast.hasValue() && idle()) {
      @if (cast.hasValue() ? cast.value() : undefined; as members) {
        @if (members.length) {
          <ui-cast-list [cast]="members" />
        } @else {
          <p>No cast information available.</p>
        }
      } @else {
        <!-- Between two movies: the route is kept, and the browser loads the next cast. -->
        <ui-cast-list-skeleton />
      }
    } @placeholder {
      <ui-cast-list-skeleton />
    }
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export default class MovieCastComponent {
  protected readonly cast = routeResources<typeof movieCastResources>().cast;

  /** Whether the browser had a moment to spare since the cast is here. The server does not wait. */
  protected readonly idle = signal(!isPlatformBrowser(inject(PLATFORM_ID)));

  constructor() {
    effect((onCleanup) => {
      if (this.cast.hasValue() && !this.idle()) {
        onCleanup(whenIdle(() => this.idle.set(true)));
      }
    });
  }
}

/** Runs `callback` when the browser is idle, half a second from now at the latest. Returns what calls it off. */
function whenIdle(callback: () => void): () => void {
  // Safari has had no `requestIdleCallback` for most of its versions.
  if (typeof requestIdleCallback !== 'function') {
    const timer = setTimeout(callback);
    return () => clearTimeout(timer);
  }
  const handle = requestIdleCallback(callback, { timeout: 500 });
  return () => cancelIdleCallback(handle);
}
