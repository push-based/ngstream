import { Component, input } from '@angular/core';
import { BillboardSkeletonComponent } from '../../ui/pattern/billboard/billboard-skeleton.component';
import { MovieListSkeletonComponent } from '../../ui/pattern/movie-list/movie-list-skeleton.component';

/**
 * A list page while it loads: its heading, the billboard and the poster grid
 * as bones. It names no list, so it is the same markup for every category and
 * genre, and another one for a search, which has no billboard.
 */
@Component({
  imports: [BillboardSkeletonComponent, MovieListSkeletonComponent],
  selector: 'ct-movies-list-skeleton',
  template: `
    <div class="heading" aria-hidden="true"><span></span></div>
    @if (billboard()) {
      <ui-billboard-skeleton />
    }
    <ui-movie-list-skeleton />
  `,
  styleUrl: './movie-list-page-skeleton.component.scss',
})
export class MovieListPageSkeletonComponent {
  /** Whether the list opens with a billboard. */
  readonly billboard = input(true);
}
