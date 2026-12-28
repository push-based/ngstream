import { Component, DestroyRef, computed, inject, signal } from '@angular/core';

/** The clock is in milliseconds since the click, in steps of ten. */
const END = 500;
const STEP = 10;
/** How long one step is shown for, in milliseconds: five times slower than it was. */
const TICK = 50;

/** What the server does about one of the two components for a click. */
type Work = 'rendered' | 'kept' | 'not asked';

interface Click {
  name: string;
  from: string;
  to: string;
  how: string;
  /** The route level the browser asks for: 0 is the root outlet's. */
  level: 0 | 1;
  region: Work;
  inner: Work;
  /** The page inside the region's page before the click, and after it. */
  innerBefore: string;
  innerAfter: string;
  /** How large the answer is, and when the new page is on the screen. */
  bytes: number;
  at: number;
}

/**
 * Three clicks in the demo, measured in Chrome against a local build, with
 * nothing fetched ahead. The huts' data takes 350 ms; the trails are kept by
 * their route for five minutes. Times are rounded to the clock's steps.
 */
const CLICKS: Click[] = [
  {
    name: 'From another page',
    from: '/today',
    to: '/region/north-range/huts',
    how: 'The page in the root outlet changes. The server renders the region’s page with the huts inside it, and the browser creates both.',
    level: 0,
    region: 'rendered',
    inner: 'rendered',
    innerBefore: '',
    innerAfter: 'Huts',
    bytes: 4851,
    at: 380,
  },
  {
    name: 'From the page next to it',
    from: '/region/north-range',
    to: '/region/north-range/huts',
    how: 'Only the inner page changes. The server renders the huts alone, and the region’s page stays as it is, with what it has counted.',
    level: 1,
    region: 'not asked',
    inner: 'rendered',
    innerBefore: 'Trails',
    innerAfter: 'Huts',
    bytes: 1858,
    at: 380,
  },
  {
    name: 'To an inner page that is kept',
    from: '/region/north-range/huts',
    to: '/region/north-range',
    how: 'The trails’ route says routeCache(), for itself. The server sends what it kept for this level, and renders nothing.',
    level: 1,
    region: 'not asked',
    inner: 'kept',
    innerBefore: 'Huts',
    innerAfter: 'Trails',
    bytes: 1506,
    at: 10,
  },
];

const ms = (t: number): string => `${t} ms`;

/**
 * The `route-levels` figure: one click three ways, on one clock. A click that
 * changes only the page inside a page is answered with that page alone, and
 * the page around it is neither rendered nor created again.
 *
 * It starts part way through, so the picture says something in the prerendered
 * page, before anyone presses play and with JavaScript off.
 */
@Component({
  selector: 'docs-route-levels',
  template: `
    <div class="controls">
      <button class="pb-btn pb-btn-primary toggle" type="button" (click)="toggle()">
        <!-- Both labels share one cell, so the button, and the slider beside it, keep one width. -->
        <span [class.off]="playing()">Play from the start</span>
        <span [class.off]="!playing()">Pause</span>
      </button>
      <label class="scrub">
        <span>Time since the click, five times slower</span>
        <input
          #scrub
          type="range"
          min="0"
          [max]="end"
          [step]="step"
          [value]="t()"
          [attr.aria-valuetext]="ms(t())"
          (input)="seek(scrub.valueAsNumber)"
        />
      </label>
      <span class="now">{{ ms(t()) }}</span>
    </div>

    <ol class="lanes">
      @for (lane of lanes(); track lane.name) {
        <li class="lane">
          <!-- Not a heading: the figure can sit anywhere in a page's outline. -->
          <p class="lane-name text-card-title">
            {{ lane.name }}
            <code>{{ lane.from }}</code>
            <code>to {{ lane.to }}</code>
          </p>
          <p class="how">{{ lane.how }}</p>

          <dl class="made">
            @for (half of lane.halves; track half.name) {
              <div [class]="'half half--' + half.state">
                <dt>{{ half.name }}</dt>
                <dd>{{ half.text }}</dd>
                <span class="work" aria-hidden="true"></span>
              </div>
            }
          </dl>

          <div class="mock">
            <div class="mock-part">
              <span class="mock-label">Header and menu</span>
              <span class="mock-bars" aria-hidden="true"></span>
            </div>
            @if (lane.level === 0 && !lane.there) {
              <div class="mock-part mock-part--page mock-part--before">
                <span class="mock-label">Open today</span>
                <span class="mock-state">still shown</span>
                <span class="mock-bars mock-bars--tall" aria-hidden="true"></span>
              </div>
            } @else {
              <div
                class="mock-part mock-part--page region"
                [class.mock-part--server]="lane.level === 0"
                [class.mock-part--hydrated]="lane.level === 1"
              >
                <span class="mock-label">The region’s page</span>
                <span class="mock-state">{{ lane.level === 0 ? 'created' : 'stays' }}</span>
                <span class="count">{{ lane.level === 0 ? 0 : 3 }} clicks counted</span>
                @if (lane.there) {
                  <div
                    class="mock-part inner"
                    [class.mock-part--server]="lane.inner === 'rendered'"
                    [class.mock-part--kept]="lane.inner === 'kept'"
                  >
                    <span class="mock-label">{{ lane.innerAfter }}</span>
                    <span class="mock-state">{{
                      lane.inner === 'kept' ? 'as it was kept' : 'from the server'
                    }}</span>
                    <span class="mock-bars" aria-hidden="true"></span>
                  </div>
                } @else {
                  <div class="mock-part inner mock-part--before">
                    <span class="mock-label">{{ lane.innerBefore }}</span>
                    <span class="mock-state">still shown</span>
                    <span class="mock-bars" aria-hidden="true"></span>
                  </div>
                }
              </div>
            }
          </div>

          <dl class="lane-facts">
            <div>
              <dt>The answer</dt>
              <dd>{{ lane.bytes }} bytes</dd>
            </div>
            <div [class.reached]="lane.there">
              <dt>On the screen</dt>
              <dd>{{ ms(lane.at) }}</dd>
            </div>
          </dl>
        </li>
      }
    </ol>
    <p class="note">
      The demo, measured in Chrome against a local build, with nothing fetched ahead. Its API takes
      350 ms for the huts. The region’s page counts the clicks on a button: it has counted three
      before the second and the third click here, and starts at none when it is created.
    </p>
  `,
  styleUrl: './route-levels.css',
})
export class RouteLevels {
  protected readonly end = END;
  protected readonly step = STEP;
  protected readonly ms = ms;
  protected readonly t = signal(200);
  protected readonly playing = signal(false);

  protected readonly lanes = computed(() => {
    const t = this.t();
    return CLICKS.map((click) => {
      const there = t >= click.at;
      const half = (name: string, work: Work) => ({
        name,
        state: work === 'rendered' ? (there ? 'done' : 'busy') : work === 'kept' ? 'kept' : 'idle',
        // Short, and one line each: the time is under the drawing.
        text:
          work === 'rendered'
            ? there
              ? 'rendered'
              : 'rendering'
            : work === 'kept'
              ? 'kept'
              : 'not asked',
      });
      return {
        ...click,
        there,
        halves: [half('The region’s page', click.region), half('The page inside', click.inner)],
      };
    });
  });

  private timer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  protected toggle(): void {
    if (this.playing()) {
      this.stop();
      return;
    }
    this.t.set(0);
    this.playing.set(true);
    this.timer = setInterval(() => {
      const next = Math.min(END, this.t() + STEP);
      this.t.set(next);
      if (next >= END) {
        this.stop();
      }
    }, TICK);
  }

  protected seek(t: number): void {
    this.stop();
    this.t.set(t);
  }

  private stop(): void {
    clearInterval(this.timer);
    this.playing.set(false);
  }
}
