import { Component, signal } from '@angular/core';
import { DELAYS, type Hut } from '../demo-backend';
import { type regionHutsResources, routeResources } from '../trail-resources';

/**
 * The huts of a region: the other page a region's page shows. The router waits
 * for its data, and the server does not keep it, since the free beds change:
 * every click to it is a render of this component, and of nothing around it.
 */
@Component({
  selector: 'demo-region-huts',
  host: { class: 'part' },
  template: `
    @if (huts.value(); as list) {
      <div class="part-head">
        <h2 class="text-section-title">Huts</h2>
        <span [class]="'tag tag--' + list.answeredBy">data from the {{ list.answeredBy }}</span>
      </div>
      <p>
        How many beds are free tonight is asked for with every click, and takes {{ delay }} ms. The
        region's page around this list is not asked for again.
      </p>
      <!-- A listener, to see that the inner page is live. -->
      <p class="choice">
        <button
          class="pb-btn pb-btn-ghost"
          type="button"
          [attr.aria-pressed]="onlyFree()"
          (click)="onlyFree.set(!onlyFree())"
        >
          Only huts with a free bed
        </button>
      </p>
      <ul class="cards">
        @for (hut of shown(list.huts); track hut.name) {
          <li class="box">
            <h3 class="text-card-title">{{ hut.name }}</h3>
            <p>{{ hut.altitudeM }} m · {{ hut.bedsFree }} of {{ hut.beds }} beds free</p>
          </li>
        } @empty {
          <li class="box"><p>No hut to show.</p></li>
        }
      </ul>
    }
  `,
})
export class RegionHuts {
  protected readonly huts = routeResources<typeof regionHutsResources>().huts;
  protected readonly delay = DELAYS.huts;
  protected readonly onlyFree = signal(false);

  protected shown(huts: Hut[]): Hut[] {
    return this.onlyFree() ? huts.filter((hut) => hut.bedsFree > 0) : huts;
  }
}
