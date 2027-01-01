import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink, RouterLinkActive } from '@angular/router';
import { map } from 'rxjs';
import { PlatformRouterOutlet, SpeculateLink } from '@push-based/ngstream-platform-router';
import { FragmentSwitch } from '../fragment-switch';
import { REGIONS } from '../demo-backend';

/**
 * A region: a page with pages inside it. It has an outlet of its own, and the
 * routes under `region/:slug` go there.
 *
 * That outlet is a `<platform-router-outlet />` too. A click from one inner
 * page to the other keeps this component, so the server is asked for the
 * inner page alone: the route level below this one. What this component holds
 * stays, which the count on its button shows.
 *
 * The links to the other regions keep both components: the router reuses both
 * routes, and the browser renders.
 *
 * None of these links scrolls the window: the app scrolls to the top after a
 * navigation, and they say `scroll="manual"`, since the page they are on stays.
 */
@Component({
  selector: 'demo-region',
  imports: [RouterLink, RouterLinkActive, PlatformRouterOutlet, SpeculateLink],
  styleUrl: './region.css',
  template: `
    <header class="intro">
      <p class="text-subtitle eyebrow">A page with pages inside it</p>
      <h1 class="text-hero-title">{{ region().name }}</h1>
      <p class="text-lead">{{ region().about }}</p>
    </header>

    <section class="part" aria-labelledby="stays-title">
      <h2 id="stays-title" class="text-section-title">This part stays</h2>
      <p>
        The heading, this text and the button belong to the region's page. The two links under them
        lead to pages inside it. Follow one, and the server renders that inner page alone. This page
        is not rendered again, and keeps what it holds: the count does not start over.
      </p>
      <p class="save">
        <button class="pb-btn pb-btn-primary" type="button" (click)="count.set(count() + 1)">
          Count a click
        </button>
        <span>{{ count() }} counted since this page was created</span>
      </p>
      <!--
        The app scrolls to the top on a navigation (scrollPositionRestoration in app.config.ts).
        These two keep this page, so they say scroll="manual": the visitor stays where the links are.
      -->
      <nav class="inside" aria-label="In this region">
        <!-- Fetched while it is in view: its page is the same for everyone. -->
        <a
          class="pb-btn pb-btn-ghost"
          routerLink="./"
          scroll="manual"
          routerLinkActive
          ariaCurrentWhenActive="page"
          [routerLinkActiveOptions]="{ exact: true }"
          [speculate]="ahead()"
        >
          Trails
        </a>
        <!-- Asked for with the click: the beds that are free are not worth fetching ahead. -->
        <a
          class="pb-btn pb-btn-ghost"
          routerLink="huts"
          scroll="manual"
          routerLinkActive
          ariaCurrentWhenActive="page"
          [speculate]="{ content: 'never' }"
        >
          Huts
        </a>
      </nav>
    </section>

    <!-- They keep this page too, and the visitor's place on it. -->
    <nav class="onward" aria-label="Other regions">
      @for (other of others(); track other.slug) {
        <a class="pb-btn pb-btn-ghost" [routerLink]="['/region', other.slug]" scroll="manual">{{
          other.name
        }}</a>
      }
    </nav>

    <!--
      The page inside this one. The place for it is as tall as the taller of the two pages, so a
      click from one to the other does not make the document shorter: a window that is scrolled
      further down than a shorter document goes is moved up by the browser.
    -->
    <div class="inner"><platform-router-outlet /></div>
  `,
})
export class RegionPage {
  private readonly slug = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('slug') ?? '')),
    { initialValue: '' },
  );
  protected readonly region = computed(
    () =>
      REGIONS.find((region) => region.slug === this.slug()) ?? {
        slug: this.slug(),
        name: 'No such region',
        about: 'There is no region by that name.',
      },
  );
  protected readonly others = computed(() =>
    REGIONS.filter((region) => region.slug !== this.slug()),
  );
  /** What this page holds: it is still there after a click to an inner page. */
  protected readonly count = signal(0);

  private readonly switches = inject(FragmentSwitch);
  protected readonly ahead = (): '' | 'never' => (this.switches.ahead() ? '' : 'never');
}
