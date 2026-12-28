import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import type { SketchPart } from './page-sketch';
import { PieceSketch } from './piece-sketch';

/** The made-up render the figure plays, in milliseconds since the request. */
const WORK = 400;
const END = 1400;
const TICK = 25;

const LEVELS = ['Shell', 'Account', 'Order 7'] as const;

interface Job {
  /** Index into `LEVELS`. */
  level: number;
  from: number;
  to: number;
}

interface Strategy {
  name: string;
  how: string;
  /** What each of the three renderers is given. */
  renderers: readonly (readonly Job[])[];
  /** When each level reaches the browser; 0 for one that was stored. */
  at: readonly [number, number, number];
  stored: boolean;
}

const STRATEGIES: Strategy[] = [
  {
    name: 'One renderer',
    how: 'One process renders the three pieces. Work does not overlap inside a process, so they come one after the other.',
    renderers: [
      [
        { level: 0, from: 0, to: WORK },
        { level: 1, from: WORK, to: 2 * WORK },
        { level: 2, from: 2 * WORK, to: 3 * WORK },
      ],
      [],
      [],
    ],
    at: [WORK, 2 * WORK, 3 * WORK],
    stored: false,
  },
  {
    name: 'A renderer for each piece',
    how: 'Each piece is rendered by another process, at the same time. The processes share nothing, and the pieces fit and hydrate.',
    renderers: [
      [{ level: 0, from: 0, to: WORK }],
      [{ level: 1, from: 0, to: WORK }],
      [{ level: 2, from: 0, to: WORK }],
    ],
    at: [WORK, WORK, WORK],
    stored: false,
  },
  {
    name: 'Everything stored',
    how: 'The same request again. No renderer is asked, and Angular does not start on the server.',
    renderers: [[], [], []],
    at: [0, 0, 0],
    stored: true,
  },
];

/**
 * The `piece-renderers` figure: one request for a page of three route levels,
 * answered by one renderer, by three, and from the store, on one clock. It
 * shows that a piece is rendered on its own, so it can be rendered somewhere
 * else. A drawing, not a measurement: every piece takes the same made-up time.
 *
 * It starts part way through, so the picture says something in the prerendered
 * page, before anyone presses play and with JavaScript off.
 */
@Component({
  selector: 'docs-piece-renderers',
  template: `
    <div class="controls">
      <button class="pb-btn pb-btn-primary toggle" type="button" (click)="toggle()">
        <!-- Both labels share one cell, so the button, and the slider beside it, keep one width. -->
        <span [class.off]="playing()">Play from the start</span>
        <span [class.off]="!playing()">Pause</span>
      </button>
      <label class="scrub">
        <span>Time since the request</span>
        <input
          #scrub
          type="range"
          min="0"
          [max]="end"
          step="50"
          [value]="t()"
          [attr.aria-valuetext]="seconds(t())"
          (input)="seek(scrub.valueAsNumber)"
        />
      </label>
      <span class="now">{{ seconds(t()) }}</span>
    </div>

    <ol class="lanes">
      @for (lane of lanes(); track lane.name) {
        <li class="lane">
          <!-- Not a heading: the figure can sit anywhere in a page's outline. -->
          <p class="lane-name text-card-title">{{ lane.name }}</p>
          <p class="how">{{ lane.how }}</p>
          <ul class="renderers" aria-label="Renderers">
            @for (renderer of lane.renderers; track renderer.name) {
              <li class="renderer" [class]="'renderer renderer--' + renderer.state">
                <span class="renderer-name">{{ renderer.name }}</span>
                <span class="renderer-says">{{ renderer.says }}</span>
              </li>
            }
          </ul>
          <docs-piece-sketch [pieces]="lane.pieces" stacked />
          <dl class="lane-facts">
            <div [class.reached]="t() >= lane.doneAt">
              <dt>The whole page</dt>
              <dd>{{ seconds(lane.doneAt) }}</dd>
            </div>
          </dl>
        </li>
      }
    </ol>
    <p class="note">A drawing, not a measurement: every piece takes a made-up 0.4 seconds.</p>
  `,
  styleUrl: './piece-renderers.css',
  imports: [PieceSketch],
})
export class PieceRenderers {
  protected readonly end = END;
  protected readonly t = signal(600);
  protected readonly playing = signal(false);

  protected readonly lanes = computed(() => {
    const t = this.t();
    return STRATEGIES.map((strategy) => ({
      name: strategy.name,
      how: strategy.how,
      doneAt: Math.max(...strategy.at),
      renderers: strategy.renderers.map((jobs, index) => ({
        name: `Renderer ${index + 1}`,
        ...working(jobs, t),
      })),
      pieces: LEVELS.map((label, level): SketchPart =>
        t < strategy.at[level]
          ? { label, state: 'loading', says: 'not here yet' }
          : strategy.stored
            ? { label, state: 'stored', says: 'from the store' }
            : { label, state: 'server', says: `rendered · ${seconds(strategy.at[level])}` },
      ),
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
      const next = Math.min(END, this.t() + TICK);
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

  protected seconds(ms: number): string {
    return seconds(ms);
  }

  private stop(): void {
    clearInterval(this.timer);
    this.playing.set(false);
  }
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/** What a renderer is doing at `t`, in words and as a state for its colour. */
function working(jobs: readonly Job[], t: number): { state: string; says: string } {
  if (jobs.length === 0) {
    return { state: 'idle', says: 'not asked' };
  }
  const job = jobs.find(({ to }) => t < to);
  return job === undefined
    ? { state: 'done', says: 'done' }
    : { state: 'busy', says: `renders ${LEVELS[job.level].toLowerCase()}` };
}
