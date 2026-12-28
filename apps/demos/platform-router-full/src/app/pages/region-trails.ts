import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SpeculateLink } from '@push-based/ngstream-platform-router';
import { type regionTrailsResources, routeResources } from '../trail-resources';
import { CardsSkeleton } from './skeletons';

/**
 * The trails of a region: the page a region's page shows first. Its data does
 * not hold the navigation up, and all of it is in one `@defer` block, so the
 * route has a skeleton, as `trail/:id` has. The server keeps what it rendered
 * for a region, for this level alone.
 */
@Component({
  selector: 'demo-region-trails',
  imports: [RouterLink, SpeculateLink, CardsSkeleton],
  host: { class: 'part' },
  template: `
    @defer (on immediate; hydrate when trails.hasValue()) {
      @if (trails.hasValue() ? trails.value() : undefined; as list) {
        <div class="part-head">
          <h2 class="text-section-title">Trails</h2>
          <span [class]="'tag tag--' + list.answeredBy">data from the {{ list.answeredBy }}</span>
        </div>
        <ul class="cards">
          @for (trail of list.trails; track trail.id) {
            <li class="box">
              <h3 class="text-card-title">
                <a [routerLink]="['/trail', trail.id]" speculate>{{ trail.name }}</a>
              </h3>
              <p>{{ trail.km }} km</p>
            </li>
          } @empty {
            <li class="box"><p>No trail here.</p></li>
          }
        </ul>
      } @else {
        <demo-cards-skeleton />
      }
    } @placeholder {
      <demo-cards-skeleton />
    }
  `,
})
export class RegionTrails {
  protected readonly trails = routeResources<typeof regionTrailsResources>().trails;
}
