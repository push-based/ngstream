import { booleanAttribute, Component, computed, input } from '@angular/core';
import { GridListComponent } from '../../component/grid-list/grid-list.component';

/**
 * The poster grid while its movies load: tiles in the shape of
 * `ui-movie-list`'s, in the same grid, so nothing moves when the movies come.
 */
@Component({
  imports: [GridListComponent],
  selector: 'ui-movie-list-skeleton',
  template: `
    <ui-grid-list aria-hidden="true">
      @for (tile of tiles(); track tile) {
        <div class="ui-grid-list-item">
          <span class="poster"></span>
          <span class="rating"></span>
          <span class="title"></span>
        </div>
      }
    </ui-grid-list>
    <span class="sr-only">Loading movies</span>
  `,
  styleUrl: './movie-list-skeleton.component.scss',
  host: {
    role: 'status',
    '[class.more]': 'more()',
  },
})
export class MovieListSkeletonComponent {
  /** How many tiles to draw. */
  readonly count = input(12);

  /** Below a list that is already there, while its next page loads. */
  readonly more = input(false, { transform: booleanAttribute });

  protected readonly tiles = computed(() => Array.from({ length: this.count() }, (_, i) => i));
}
