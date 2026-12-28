import { Component } from '@angular/core';

/** The cast row while it loads: faces and two lines of text, as `ui-cast-list` draws them. */
@Component({
  selector: 'ui-cast-list-skeleton',
  template: `
    <ul class="cast-list" aria-hidden="true">
      @for (member of members; track member) {
        <li>
          <span class="photo"></span>
          <span class="name"></span>
          <span class="character"></span>
        </li>
      }
    </ul>
    <span class="sr-only">Loading the cast</span>
  `,
  styleUrl: './cast-list-skeleton.component.scss',
  host: { role: 'status' },
})
export class CastListSkeletonComponent {
  protected readonly members = Array.from({ length: 12 }, (_, i) => i);
}
