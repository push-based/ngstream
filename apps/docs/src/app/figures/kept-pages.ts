import { Component, DestroyRef, computed, inject, signal } from '@angular/core';

/** The clock is in tenths of a second, so every moment is a whole number. */
const END = 140;
/** How long one tenth of a second is shown for, in milliseconds: twice as fast as it was. */
const TICK = 50;
/** What the route says: `routeCache({ maxAge: 10 })`. */
const MAX_AGE = 100;
/** How long the server takes to render the page: its slowest API request takes 600 ms. */
const RENDER = 6;

type How = 'render' | 'join' | 'kept';

interface Ask {
  who: string;
  /** When the request arrives, in tenths of a second. */
  at: number;
  how: How;
  /** When it has its whole answer. */
  answeredAt: number;
  /** What it got, in a sentence. */
  got: string;
  /** How long it waited for it. */
  took: string;
}

/**
 * Five requests for one URL of a route that is kept for ten seconds. The
 * times of the render and of an answer from the store are the demo's, measured
 * against a local server: a render of a trail's page takes as long as its
 * slowest API request, 600 ms, and an answer that was kept takes under 10 ms.
 */
const ASKS: Ask[] = [
  {
    who: 'Visitor 1',
    at: 0,
    how: 'render',
    answeredAt: RENDER,
    got: 'The server rendered the page, and kept it.',
    took: '600 ms',
  },
  {
    who: 'Visitor 2',
    at: 3,
    how: 'join',
    answeredAt: RENDER,
    got: 'Answered by the render that was going on for visitor 1.',
    took: '300 ms',
  },
  {
    who: 'Visitor 3',
    at: 30,
    how: 'kept',
    answeredAt: 30,
    got: 'Sent what was kept, 2 s old. No render.',
    took: '7 ms',
  },
  {
    who: 'Visitor 4',
    at: 80,
    how: 'kept',
    answeredAt: 80,
    got: 'Sent what was kept, 7 s old. No render.',
    took: '7 ms',
  },
  {
    who: 'Visitor 5',
    at: 120,
    how: 'render',
    answeredAt: 120 + RENDER,
    got: 'Its time was over, so the server rendered the page again, and kept that.',
    took: '600 ms',
  },
];

const seconds = (tenths: number): string => `${(tenths / 10).toFixed(1)} s`;

/**
 * The `kept-pages` figure: what `routeCache()` does to five requests for one
 * page, on one clock. The answer the server keeps has a time, drawn as a bar
 * that is used up while the clock runs, whether anyone asks or not.
 *
 * It starts part way through, so the picture says something in the prerendered
 * page, before anyone presses play and with JavaScript off.
 */
@Component({
  selector: 'docs-kept-pages',
  template: `
    <div class="controls">
      <button class="pb-btn pb-btn-primary toggle" type="button" (click)="toggle()">
        <!-- Both labels share one cell, so the button, and the slider beside it, keep one width. -->
        <span [class.off]="playing()">Play from the start</span>
        <span [class.off]="!playing()">Pause</span>
      </button>
      <label class="scrub">
        <span>Time since the first request, twice as fast</span>
        <input
          #scrub
          type="range"
          min="0"
          [max]="end"
          step="1"
          [value]="t()"
          [attr.aria-valuetext]="now()"
          (input)="seek(scrub.valueAsNumber)"
        />
      </label>
      <span class="now">{{ now() }}</span>
    </div>

    <div class="panes">
      <div class="pane">
        <!-- Not a heading: the figure can sit anywhere in a page's outline. -->
        <p class="pane-name text-card-title">Requests for <code>/trail/2</code></p>
        <ol class="asks">
          @for (ask of asks(); track ask.who) {
            <li [class]="'ask ask--' + ask.state + ' ask--' + ask.how">
              <span class="ask-who">{{ ask.who }}</span>
              <span class="ask-at">at {{ ask.when }}</span>
              <span class="ask-got">{{ ask.text }}</span>
              <span class="ask-took">{{ ask.state === 'answered' ? ask.took : '' }}</span>
            </li>
          }
        </ol>
      </div>

      <div class="pane">
        <p class="pane-name text-card-title">The server</p>
        <div class="box" [class.box--busy]="rendering()">
          <span class="box-name">Angular</span>
          <span class="box-state">{{ rendering() ? 'rendering the page' : 'not running' }}</span>
          <span class="work" aria-hidden="true"></span>
        </div>
        <div class="box" [class.box--kept]="left() > 0">
          <span class="box-name">Kept for <code>/trail/2</code></span>
          <span class="box-state">
            {{ left() > 0 ? seconds(left()) + ' left of ' + seconds(maxAge) : 'nothing' }}
          </span>
          <span class="life" aria-hidden="true">
            <span class="life-left" [style.width.%]="(left() / maxAge) * 100"></span>
          </span>
        </div>
        <dl class="totals">
          <div>
            <dt>Requests so far</dt>
            <dd>{{ asked() }}</dd>
          </div>
          <div>
            <dt>Renders so far</dt>
            <dd>{{ renders() }}</dd>
          </div>
        </dl>
      </div>
    </div>
    <p class="note">
      A route with <code>routeCache(&#123; maxAge: 10 &#125;)</code>. The times are the demo’s,
      against a local server: a trail’s page takes 600 ms to render, as long as its slowest API
      request, and an answer that was kept takes under 10 ms.
    </p>
  `,
  styleUrl: './kept-pages.css',
})
export class KeptPages {
  protected readonly end = END;
  protected readonly maxAge = MAX_AGE;
  protected readonly seconds = seconds;
  protected readonly t = signal(30);
  protected readonly playing = signal(false);

  protected readonly now = computed(() => seconds(this.t()));

  protected readonly asks = computed(() => {
    const t = this.t();
    return ASKS.map((ask) => {
      const state = t < ask.at ? 'coming' : t < ask.answeredAt ? 'waiting' : 'answered';
      return {
        ...ask,
        when: seconds(ask.at),
        state,
        text:
          state === 'coming'
            ? 'Not asked yet.'
            : state === 'waiting'
              ? ask.how === 'join'
                ? 'Waiting for the render that is going on.'
                : 'Waiting for the render.'
              : ask.got,
      };
    });
  });

  /** The renders, as the stretch of time each takes. */
  private readonly rendered = ASKS.filter((ask) => ask.how === 'render');

  protected readonly rendering = computed(() => {
    const t = this.t();
    return this.rendered.some((ask) => t >= ask.at && t < ask.answeredAt);
  });

  /** How much time the kept answer has left, in tenths of a second. */
  protected readonly left = computed(() => {
    const t = this.t();
    const kept = this.rendered.filter((ask) => t >= ask.answeredAt).at(-1);
    return kept === undefined ? 0 : Math.max(0, kept.answeredAt + MAX_AGE - t);
  });

  protected readonly asked = computed(() => ASKS.filter((ask) => this.t() >= ask.at).length);
  protected readonly renders = computed(
    () => this.rendered.filter((ask) => this.t() >= ask.at).length,
  );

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
      const next = Math.min(END, this.t() + 1);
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
