import { Component, DestroyRef, computed, inject, signal } from '@angular/core';

/** How far the clock runs, in milliseconds since the click. */
const END = 900;
/** One step of the clock, in milliseconds of the page, and how long it is shown for. */
const STEP = 10;
const TICK = 50;

type PartState = 'loading' | 'ready';

interface Way {
  name: string;
  how: string;
  /** When the trail's page takes the place of the list, in milliseconds since the click. */
  pageAt: number;
  trailAt: number;
  reportsAt: number;
  /** How many requests the click made. */
  requests: string;
}

/**
 * One trail of the platform router demo, opened in four ways. Measured in
 * Chrome against a local server, with every request held back for 150 ms on
 * its way to the server; the page's two API requests take 250 and 600 ms. The
 * same numbers are in the table of `content/platform-router/fetch-ahead.md`:
 * change both together.
 */
const WAYS: Way[] = [
  {
    name: 'Nothing fetched ahead',
    how: 'The click asks the server for the page. The list stays up until its first part is here.',
    pageAt: 210,
    trailAt: 450,
    reportsAt: 795,
    requests: '1, for the fragment',
  },
  {
    name: 'The skeleton',
    how: 'The skeleton is shown from the browser’s store. The click asks for the content only.',
    pageAt: 50,
    trailAt: 430,
    reportsAt: 780,
    requests: '1, for the content',
  },
  {
    name: 'The content, on hover',
    how: 'The pointer reached the link 300 ms before the click, and the content was asked for then.',
    pageAt: 30,
    trailAt: 120,
    reportsAt: 460,
    requests: 'none',
  },
  {
    name: 'The content, in view',
    how: 'Everything was fetched while the link was on the screen. The click shows it.',
    pageAt: 50,
    trailAt: 50,
    reportsAt: 50,
    requests: 'none',
  },
];

/**
 * The `fetch-ahead` figure: one click, with four amounts of the next page
 * already in the browser, on one clock. It plays five times slower than the
 * page did, so the first 50 ms can be seen.
 *
 * It starts part way through, so the picture says something in the prerendered
 * page, before anyone presses play and with JavaScript off.
 */
@Component({
  selector: 'docs-fetch-ahead',
  template: `
    <div class="controls">
      <button class="pb-btn pb-btn-primary toggle" type="button" (click)="toggle()">
        <!-- Both labels share one cell, so the button, and the slider beside it, keep one width. -->
        <span [class.off]="playing()">Play from the click</span>
        <span [class.off]="!playing()">Pause</span>
      </button>
      <label class="scrub">
        <span>Time since the click, five times slower</span>
        <input
          #scrub
          type="range"
          min="0"
          [max]="end"
          step="10"
          [value]="t()"
          [attr.aria-valuetext]="t() + ' milliseconds'"
          (input)="seek(scrub.valueAsNumber)"
        />
      </label>
      <span class="now">{{ t() }} ms</span>
    </div>

    <ol class="lanes">
      @for (lane of lanes(); track lane.name) {
        <li class="lane">
          <!-- Not a heading: the figure can sit anywhere in a page's outline. -->
          <p class="lane-name text-card-title">{{ lane.name }}</p>
          <p class="how">{{ lane.how }}</p>
          <div class="mock">
            @if (lane.shown) {
              @for (part of lane.parts; track part.label) {
                <div class="mock-part" [class.mock-part--placeholder]="part.state === 'loading'">
                  <span class="mock-label">{{ part.label }}</span>
                  @if (part.state === 'loading') {
                    <span class="mock-state slot">skeleton</span>
                  } @else {
                    <span class="mock-bars" aria-hidden="true"></span>
                  }
                </div>
              }
            } @else {
              <div class="mock-part old">
                <span class="mock-label">The list</span>
                <span class="mock-state slot">still on the screen</span>
              </div>
            }
          </div>
          <dl class="lane-facts">
            <div [class.reached]="t() >= lane.pageAt">
              <dt>New page</dt>
              <dd>{{ lane.pageAt }} ms</dd>
            </div>
            <div [class.reached]="t() >= lane.trailAt">
              <dt>The trail</dt>
              <dd>{{ lane.trailAt }} ms</dd>
            </div>
            <div [class.reached]="t() >= lane.reportsAt">
              <dt>Its reports</dt>
              <dd>{{ lane.reportsAt }} ms</dd>
            </div>
            <div class="asks">
              <dt>Requests at the click</dt>
              <dd>{{ lane.requests }}</dd>
            </div>
          </dl>
        </li>
      }
    </ol>
    <p class="note">
      Measured in the demo, in Chrome against a local server, with every request held back for 150
      ms on its way to the server. The page’s two API requests take 250 and 600 ms.
    </p>
  `,
  styleUrl: './fetch-ahead.css',
})
export class FetchAhead {
  protected readonly end = END;
  protected readonly t = signal(250);
  protected readonly playing = signal(false);

  protected readonly lanes = computed(() => {
    const t = this.t();
    const state = (at: number): PartState => (t >= at ? 'ready' : 'loading');
    return WAYS.map((way) => ({
      ...way,
      shown: t >= way.pageAt,
      parts: [
        { label: 'Trail', state: state(way.trailAt) },
        { label: 'Reports', state: state(way.reportsAt) },
      ],
    }));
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
