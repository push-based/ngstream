import { Component, DestroyRef, computed, inject, signal } from '@angular/core';

/** The clock is in milliseconds since the request, in steps of ten. */
const END = 700;
const STEP = 10;
/** How long one step is shown for, in milliseconds: five times slower than it was. */
const TICK = 50;

type PartState = 'absent' | 'waiting' | 'ready';
type Source = 'rendered' | 'kept';

interface Load {
  name: string;
  url: string;
  how: string;
  /** Where each half of the document comes from. */
  shell: Source;
  page: Source;
  /** When the shell is in the browser, and when the page's last part is. */
  shellAt: number;
  pageAt: number;
}

/**
 * Three page loads of the demo, measured with curl against a local build: the
 * time to the first byte and to the last. `/today` waits 400 ms for its data
 * before the router shows it; a trail's page is kept by its route for a minute.
 */
const LOADS: Load[] = [
  {
    name: 'Nothing kept',
    url: '/today',
    how: 'The server renders the whole document. The page waits for its data, and everything around it waits with it.',
    shell: 'rendered',
    page: 'rendered',
    shellAt: 430,
    pageAt: 430,
  },
  {
    name: 'The shell kept',
    url: '/today',
    how: 'The shell is sent as it was kept, before the page is rendered. The page follows in the same response, and is put where it goes.',
    shell: 'kept',
    page: 'rendered',
    shellAt: 10,
    pageAt: 420,
  },
  {
    name: 'The shell and the page kept',
    url: '/trail/2',
    how: 'The route says routeCache(), and somebody asked for this trail in the last minute. Nothing is rendered.',
    shell: 'kept',
    page: 'kept',
    shellAt: 10,
    pageAt: 10,
  },
];

const ms = (t: number): string => `${t} ms`;

/**
 * The `kept-shell` figure: one page load three ways, on one clock. What the
 * server keeps is sent at once, and what it renders arrives when it is done.
 *
 * It starts part way through, so the picture says something in the prerendered
 * page, before anyone presses play and with JavaScript off.
 */
@Component({
  selector: 'docs-kept-shell',
  template: `
    <div class="controls">
      <button class="pb-btn pb-btn-primary toggle" type="button" (click)="toggle()">
        <!-- Both labels share one cell, so the button, and the slider beside it, keep one width. -->
        <span [class.off]="playing()">Play from the start</span>
        <span [class.off]="!playing()">Pause</span>
      </button>
      <label class="scrub">
        <span>Time since the request, five times slower</span>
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
          <p class="lane-name text-card-title">{{ lane.name }} <code>{{ lane.url }}</code></p>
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
            @if (lane.header === 'ready') {
              <div class="mock-part" [class.mock-part--kept]="lane.shell === 'kept'">
                <span class="mock-label">Header and menu</span>
                <span class="mock-bars" aria-hidden="true"></span>
              </div>
              @if (lane.body === 'ready') {
                <div
                  class="mock-part mock-part--page"
                  [class.mock-part--kept]="lane.page === 'kept'"
                >
                  <span class="mock-label">The page</span>
                  <span class="mock-bars mock-bars--tall" aria-hidden="true"></span>
                </div>
              } @else {
                <div class="mock-part mock-part--page mock-part--placeholder">
                  <span class="mock-label">The page</span>
                  <span class="mock-state">on its way</span>
                  <span class="bones" aria-hidden="true"></span>
                </div>
              }
              <div class="mock-part" [class.mock-part--kept]="lane.shell === 'kept'">
                <span class="mock-label">Footer</span>
                <span class="mock-bars" aria-hidden="true"></span>
              </div>
            } @else {
              <p class="mock-empty">Blank page</p>
            }
          </div>

          <dl class="lane-facts">
            <div [class.reached]="t() >= lane.shellAt">
              <dt>First content</dt>
              <dd>{{ ms(lane.shellAt) }}</dd>
            </div>
            <div [class.reached]="t() >= lane.pageAt">
              <dt>The whole page</dt>
              <dd>{{ ms(lane.pageAt) }}</dd>
            </div>
          </dl>
        </li>
      }
    </ol>
    <p class="note">
      The demo, measured against a local build. <code>/today</code> waits 400 ms for its data before
      the router shows it. A trail’s page takes 620 ms to render to its last part, and is kept for a
      minute.
    </p>
  `,
  styleUrl: './kept-shell.css',
})
export class KeptShell {
  protected readonly end = END;
  protected readonly step = STEP;
  protected readonly ms = ms;
  protected readonly t = signal(200);
  protected readonly playing = signal(false);

  protected readonly lanes = computed(() => {
    const t = this.t();
    return LOADS.map((load) => {
      const header: PartState = t >= load.shellAt ? 'ready' : 'absent';
      const body: PartState = t >= load.pageAt ? 'ready' : 'waiting';
      const half = (name: string, source: Source, at: number) => ({
        name,
        state: source === 'kept' ? 'kept' : t >= at ? 'done' : 'busy',
        text: source === 'kept' ? 'kept' : t >= at ? `rendered, ${ms(at)}` : 'rendering',
      });
      return {
        ...load,
        header,
        body,
        halves: [
          half('The shell', load.shell, load.shellAt),
          half('The page', load.page, load.pageAt),
        ],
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
