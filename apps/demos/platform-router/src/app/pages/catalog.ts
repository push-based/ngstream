import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RenderOnLink, SpeculateLink } from '@push-based/ngstream-platform-router';
import { FragmentSwitch } from '../fragment-switch';
import { type catalogResources, routeResources } from '../trail-resources';
import { CardsSkeleton } from './skeletons';

/** The first page: the catalogue, each trail a link into the app. */
@Component({
  selector: 'demo-catalog',
  imports: [RouterLink, RenderOnLink, SpeculateLink, CardsSkeleton],
  template: `
    <header class="intro">
      <p class="text-subtitle eyebrow">The platform router for Angular, live</p>
      <h1 class="text-hero-title">Open a trail</h1>
      <p class="text-lead">
        Each link below is an ordinary <code>routerLink</code>. When you follow one, the server
        renders the next page's component, alone, and the browser hydrates that markup instead of
        rendering the page itself. The links below also say <code>speculate</code>: the page is
        fetched while the link is in view, and a click shows it without waiting for the server. The
        log shows what each navigation did.
      </p>
    </header>

    <section class="part" aria-label="Trails">
      <!-- The whole section, the tag included: all of it depends on the response. -->
      @defer (on immediate; hydrate when trails.hasValue()) {
        @if (trails.hasValue() ? trails.value() : undefined; as list) {
          <div class="part-head">
            <h2 class="text-section-title">Trails</h2>
            <span [class]="'tag tag--' + list.answeredBy">
              data from the {{ list.answeredBy }}
            </span>
          </div>
          <ul class="cards">
            @for (trail of list.trails; track trail.id) {
              <li class="box">
                <h3 class="text-card-title">
                  <a [routerLink]="['/trail', trail.id]" [speculate]="ahead()">{{ trail.name }}</a>
                </h3>
                <p>{{ trail.region }} · {{ trail.km }} km</p>
              </li>
            }
          </ul>
        } @else {
          <demo-cards-skeleton />
        }
      } @placeholder {
        <demo-cards-skeleton />
      }
    </section>

    <section class="part" aria-labelledby="ahead-title">
      <h2 id="ahead-title" class="text-section-title">One page, fetched at three moments</h2>
      <p>
        All three lead to the same trail. Each says with <code>speculate</code> when its page is
        fetched: while the link is in view, when you point at it, or not before the click. The
        trail's skeleton is the same for every trail, so it is here for all three. A page is kept by
        its URL, and the query is there to make these three differ.
      </p>
      <div class="choice">
        <a
          class="pb-btn pb-btn-ghost"
          routerLink="/trail/6"
          [queryParams]="{ fetched: 'in-view' }"
          [speculate]="ahead()"
        >
          Cold Spring, in view
        </a>
        <a
          class="pb-btn pb-btn-ghost"
          routerLink="/trail/6"
          [queryParams]="{ fetched: 'on-hover' }"
          [speculate]="{ content: 'hover' }"
        >
          Cold Spring, on hover
        </a>
        <a
          class="pb-btn pb-btn-ghost"
          routerLink="/trail/6"
          [queryParams]="{ fetched: 'on-click' }"
          [speculate]="{ content: 'never' }"
        >
          Cold Spring, on the click
        </a>
      </div>
    </section>

    <section class="part" aria-labelledby="choice-title">
      <h2 id="choice-title" class="text-section-title">One page, rendered either way</h2>
      <p>
        Both links lead to the same trail. Each says who renders it, with
        <code>renderOn</code> next to its <code>routerLink</code>.
      </p>
      <div class="choice">
        <a class="pb-btn pb-btn-ghost" routerLink="/trail/5" renderOn="server">
          Heron Marsh, from the server
        </a>
        <a class="pb-btn pb-btn-ghost" routerLink="/trail/5" renderOn="browser">
          Heron Marsh, in the browser
        </a>
      </div>
    </section>
  `,
})
export class Catalog {
  protected readonly trails = routeResources<typeof catalogResources>().trails;

  private readonly switches = inject(FragmentSwitch);
  /** For the links that go by the route and the app: nothing of their own, or `never` with the switch off. */
  protected readonly ahead = (): '' | 'never' => (this.switches.ahead() ? '' : 'never');
}
