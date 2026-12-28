import { Component } from '@angular/core';

/**
 * What a page shows while its data loads: grey bones where the text will be.
 * The server sends these as a route's skeleton, and the browser shows them
 * when it loads a page's data itself.
 */
@Component({
  selector: 'demo-cards-skeleton',
  host: { style: 'display: contents' },
  template: `
    <div class="part-head sweep">
      <span class="bone bone--title"></span>
    </div>
    <ul class="cards" aria-hidden="true">
      @for (card of cards; track card) {
        <li class="box sweep">
          <span class="bone bone--line" style="width: 60%"></span>
          <span class="bone bone--text" style="width: 80%"></span>
        </li>
      }
    </ul>
    <p class="sr-only" role="status">The trails are on their way.</p>
  `,
})
export class CardsSkeleton {
  protected readonly cards = [1, 2, 3, 4, 5, 6];
}

@Component({
  selector: 'demo-trail-skeleton',
  styleUrl: './trail.css',
  host: { style: 'display: contents' },
  template: `
    <div class="intro sweep" aria-hidden="true">
      <span class="bone bone--text" style="width: 7rem"></span>
      <span class="bone bone--hero" style="width: min(24rem, 80%)"></span>
      <span class="bone bone--line" style="width: min(42rem, 100%)"></span>
      <span class="bone bone--line" style="width: min(30rem, 70%)"></span>
    </div>
    <div class="part" aria-hidden="true">
      <div class="part-head sweep">
        <span class="bone bone--title"></span>
      </div>
      <div class="facts">
        @for (fact of facts; track fact) {
          <div class="box sweep">
            <span class="bone bone--text" style="width: 4rem"></span>
            <span class="bone bone--line" style="width: 6rem"></span>
          </div>
        }
      </div>
    </div>
    <p class="sr-only" role="status">This trail is on its way.</p>
  `,
})
export class TrailSkeleton {
  protected readonly facts = [1, 2, 3];
}

@Component({
  selector: 'demo-reports-skeleton',
  styleUrl: './trail.css',
  host: { style: 'display: contents' },
  template: `
    <div class="part-head sweep">
      <span class="bone bone--title"></span>
    </div>
    <ul class="reports" aria-hidden="true">
      @for (report of reports; track report) {
        <li class="box sweep">
          <span class="bone bone--line" style="width: 85%"></span>
          <span class="bone bone--text" style="width: 9rem"></span>
        </li>
      }
    </ul>
    <p class="sr-only" role="status">The reports are on their way.</p>
  `,
})
export class ReportsSkeleton {
  protected readonly reports = [1, 2, 3];
}
