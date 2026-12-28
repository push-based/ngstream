import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { SpeculateLink } from '@push-based/ngstream-platform-router';
import { routeResources, type trailResources } from '../trail-resources';
import { ReportsSkeleton, TrailSkeleton } from './skeletons';

/**
 * One trail. Its data is the route's: two resources of different speed (see
 * `trailResources`), and the slower one fills a `@defer` block nested in the
 * page's own. Each block has a `@placeholder`, which is what the server sends
 * while the block's resource loads: a fragment for a page like this comes in
 * three parts, the component with its placeholder, then each block with the
 * response it was rendered from.
 *
 * The first of those parts is the same for every trail. The route says so
 * with `routeSkeleton()`, and a browser that has it shows it the moment a link
 * to any trail is clicked.
 *
 * The link to the next trail keeps the component: the router reuses the
 * route, the resources load the next trail in the browser, and no fragment is
 * fetched. The same page under `/walk/:id` is the other way: that route says
 * `pagePerUrl()`, so the next trail is a new component, rendered on the server
 * and fetched ahead.
 */
@Component({
  selector: 'demo-trail',
  imports: [RouterLink, SpeculateLink, TrailSkeleton, ReportsSkeleton],
  styleUrl: './trail.css',
  template: `
    @defer (on immediate; hydrate when trail.hasValue()) {
      @let loaded = trail.hasValue() ? trail.value() : undefined;
      @if (loaded === undefined) {
        <!-- Between two trails: the route is kept, and the browser loads the next one. -->
        <demo-trail-skeleton />
      } @else if (loaded === null) {
        <header class="intro">
          <h1 class="text-hero-title">No such trail</h1>
          <p class="text-lead"><a routerLink="/">Back to the trails</a></p>
        </header>
      } @else {
        <header class="intro">
          <p class="text-subtitle eyebrow">{{ loaded.trail.region }}</p>
          <h1 class="text-hero-title">{{ loaded.trail.name }}</h1>
          <p class="text-lead">{{ loaded.trail.description }}</p>
        </header>

        <section class="part" aria-labelledby="facts-title">
          <div class="part-head">
            <h2 id="facts-title" class="text-section-title">The walk</h2>
            <span [class]="'tag tag--' + loaded.answeredBy">
              data from the {{ loaded.answeredBy }}
            </span>
          </div>
          <dl class="facts">
            <div class="box">
              <dt>Length</dt>
              <dd>{{ loaded.trail.km }} km</dd>
            </div>
            <div class="box">
              <dt>Ascent</dt>
              <dd>{{ loaded.trail.ascentM }} m</dd>
            </div>
            <div class="box">
              <dt>Grade</dt>
              <dd>{{ loaded.trail.grade }}</dd>
            </div>
          </dl>
          <!-- A listener, to see that the page is live: server markup alone does nothing. -->
          <p class="save">
            <button
              class="pb-btn pb-btn-primary"
              type="button"
              [attr.aria-pressed]="saved()"
              (click)="toggleSaved()"
            >
              {{ saved() ? 'Saved' : 'Save this trail' }}
            </button>
            <span>{{ savedCount() }} saved in this visit</span>
          </p>
        </section>

        <section class="part" aria-label="Trail reports">
          <!-- The whole section, the tag included: all of it depends on the slower response. -->
          @defer (on immediate; hydrate when reports.hasValue()) {
            @if (reports.hasValue() ? reports.value() : undefined; as list) {
              <div class="part-head">
                <h2 class="text-section-title">Trail reports</h2>
                <span [class]="'tag tag--' + list.answeredBy">
                  data from the {{ list.answeredBy }}
                </span>
              </div>
              <ul class="reports">
                @for (report of list.reports; track report.author) {
                  <li class="box">
                    <p>{{ report.text }}</p>
                    <p class="byline">{{ report.author }}, {{ report.days }} days ago</p>
                  </li>
                }
              </ul>
            } @else {
              <demo-reports-skeleton />
            }
          } @placeholder {
            <demo-reports-skeleton />
          }
        </section>

        <nav class="onward" aria-label="More trails">
          <!-- Both say \`speculate\`. The list is fetched while its link is in view. The
               next trail is not, under \`/trail\`: its link keeps this page, which the
               browser renders. Under \`/walk\` each trail is a page of its own
               (\`pagePerUrl()\`), and the next one is fetched like the list. -->
          <a class="pb-btn pb-btn-ghost" routerLink="/" speculate>All trails</a>
          <a class="pb-btn pb-btn-ghost" [routerLink]="['/', base, loaded.next.id]" speculate>
            Next: {{ loaded.next.name }}
          </a>
        </nav>
      }
    } @placeholder {
      <demo-trail-skeleton />
    }
  `,
})
export class TrailPage {
  private readonly resources = routeResources<typeof trailResources>();
  protected readonly trail = this.resources.trail;
  protected readonly reports = this.resources.reports;

  /** The route this page is shown by: `trail`, or `walk`, where each trail is a page of its own. */
  protected readonly base = inject(ActivatedRoute).snapshot.url[0]?.path ?? 'trail';
  private readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('id') ?? '')),
    { initialValue: '' },
  );
  private readonly savedIds = signal<ReadonlySet<string>>(new Set());
  protected readonly saved = computed(() => this.savedIds().has(this.id()));
  protected readonly savedCount = computed(() => this.savedIds().size);

  protected toggleSaved(): void {
    const next = new Set(this.savedIds());
    if (!next.delete(this.id())) {
      next.add(this.id());
    }
    this.savedIds.set(next);
  }
}
