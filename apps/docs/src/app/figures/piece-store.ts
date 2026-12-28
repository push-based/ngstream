import { Component, computed, signal } from '@angular/core';
import type { SketchPart } from './page-sketch';
import { PieceSketch } from './piece-sketch';

/** Where a piece of the response came from. */
type From = 'rendered' | 'stored';

/** What a request did with an entry of the store. */
type Use = 'absent' | 'new' | 'used' | 'idle';

/** Everything the five requests leave in the store, in the order it gets there. */
const ENTRIES = [
  { id: 'shell', piece: 'Shell', key: 'locale=en' },
  { id: 'ada', piece: 'Account', key: 'user=Ada' },
  { id: 'order7', piece: 'Order', key: 'id=7' },
  { id: 'bo', piece: 'Account', key: 'user=Bo' },
  { id: 'order8', piece: 'Order', key: 'id=8' },
] as const;

type EntryId = (typeof ENTRIES)[number]['id'];

interface Step {
  /** The label on the step's button. */
  short: string;
  title: string;
  text: string;
  who: 'Ada' | 'Bo';
  order: 7 | 8;
  /** Shell, account layout, order page. */
  from: readonly [From, From, From];
  store: Record<EntryId, Use>;
}

const STEPS: Step[] = [
  {
    short: 'Ada, order 7',
    title: 'The first request: everything is rendered, and kept apart',
    text: 'The store is empty, so the server renders the page. It keeps the result as three pieces, not one: the shell under the language, the account layout under the visitor, the order under its number. Each piece has a hole where the next one goes.',
    who: 'Ada',
    order: 7,
    from: ['rendered', 'rendered', 'rendered'],
    store: { shell: 'new', ada: 'new', order7: 'new', bo: 'absent', order8: 'absent' },
  },
  {
    short: 'Ada again',
    title: 'The same request: three keys, three hits',
    text: 'The server makes the three keys from the URL and the request, without rendering, and finds all of them. The response is the three pieces, one inside the other. Angular does not start on the server.',
    who: 'Ada',
    order: 7,
    from: ['stored', 'stored', 'stored'],
    store: { shell: 'used', ada: 'used', order7: 'used', bo: 'absent', order8: 'absent' },
  },
  {
    short: 'Bo, order 7',
    title: 'Another visitor: only the layout is theirs',
    text: 'Bo reads the same language and asks for the same order, so the shell and the order are in the store. The account layout shows a name, and there is none for Bo yet. One piece is rendered, alone, and kept.',
    who: 'Bo',
    order: 7,
    from: ['stored', 'rendered', 'stored'],
    store: { shell: 'used', ada: 'idle', order7: 'used', bo: 'new', order8: 'absent' },
  },
  {
    short: 'Bo, order 8',
    title: 'Another order: only the page is new',
    text: 'The shell and the layout for Bo are in the store. Order 8 has not been asked for before, so that piece is rendered and kept.',
    who: 'Bo',
    order: 8,
    from: ['stored', 'stored', 'rendered'],
    store: { shell: 'used', ada: 'idle', order7: 'idle', bo: 'used', order8: 'new' },
  },
  {
    short: 'Ada, order 8',
    title: 'A page nobody rendered',
    text: 'Ada has never asked for order 8, and nothing is rendered for it. The layout was kept on the first request and the order on the fourth. A store of whole pages would have missed here, and on the two requests before.',
    who: 'Ada',
    order: 8,
    from: ['stored', 'stored', 'stored'],
    store: { shell: 'used', ada: 'used', order7: 'idle', bo: 'idle', order8: 'used' },
  },
];

const USE_LABEL: Record<Use, string> = {
  absent: '',
  new: 'kept now',
  used: 'reused',
  idle: 'not needed',
};

/**
 * The `piece-store` figure: five requests for a page with three route levels,
 * and what the server renders and keeps for each. It shows the one idea of
 * route pieces: a page is stored a level at a time, each level under what it
 * depends on, so pieces from different requests make a page.
 *
 * A drawing with made-up content. The five requests were sent to the spike in
 * `docs/route-pieces/spike` and it rendered and kept what the steps say.
 */
@Component({
  selector: 'docs-piece-store',
  template: `
    <div class="bar">
      <ol class="step-list">
        @for (item of steps; track item.short; let i = $index) {
          <li>
            <button
              class="pb-btn pb-btn-ghost"
              type="button"
              [attr.aria-current]="i === index() ? 'step' : null"
              (click)="index.set(i)"
            >
              {{ i + 1 }} · {{ item.short }}
            </button>
          </li>
        }
      </ol>
      <div class="arrows">
        <button
          class="pb-btn pb-btn-ghost"
          type="button"
          [disabled]="index() === 0"
          (click)="index.set(index() - 1)"
        >
          Back
        </button>
        <button
          class="pb-btn pb-btn-primary"
          type="button"
          [disabled]="index() === steps.length - 1"
          (click)="index.set(index() + 1)"
        >
          Next
        </button>
      </div>
    </div>

    <div class="caption" aria-live="polite">
      <!-- Not a heading: the figure can sit anywhere in a page's outline. -->
      <p class="caption-title text-title">{{ step().title }}</p>
      <p>{{ step().text }}</p>
    </div>

    <div class="panes">
      <div class="pane">
        <p class="text-subtitle pane-title">The response for {{ step().who }}</p>
        <docs-piece-sketch [pieces]="pieces()" />
      </div>
      <div class="pane">
        <p class="text-subtitle pane-title">The store, after this request</p>
        <ul class="store">
          @for (entry of entries(); track entry.id) {
            <li class="entry" [class]="'entry entry--' + entry.use">
              @if (entry.use !== 'absent') {
                <span class="entry-piece">{{ entry.piece }}</span>
                <code class="entry-key">{{ entry.key }}</code>
                <span class="entry-use">{{ entry.says }}</span>
              }
            </li>
          }
        </ul>
        <dl class="facts">
          <div>
            <dt>Pieces rendered so far</dt>
            <dd>{{ rendered() }}</dd>
          </div>
          <div>
            <dt>With every page rendered whole</dt>
            <dd>{{ whole() }}</dd>
          </div>
        </dl>
      </div>
    </div>
    <p class="note">
      A drawing, with made-up content. The order is stored for everyone here because its route says
      it depends on nothing but its number.
    </p>
  `,
  styleUrl: './piece-store.css',
  imports: [PieceSketch],
})
export class PieceStore {
  protected readonly steps = STEPS;
  protected readonly index = signal(0);
  protected readonly step = computed(() => STEPS[this.index()]);

  /** The page of this request, each level saying where it came from. */
  protected readonly pieces = computed((): SketchPart[] => {
    const { who, order, from } = this.step();
    const labels = ['Shell', `Account of ${who}`, `Order ${order}`];
    return labels.map((label, level) => ({
      label,
      state: from[level] === 'stored' ? 'stored' : 'server',
      says: from[level] === 'stored' ? 'from the store' : 'rendered now',
    }));
  });

  protected readonly entries = computed(() => {
    const { store } = this.step();
    return ENTRIES.map((entry) => ({
      ...entry,
      use: store[entry.id],
      says: USE_LABEL[store[entry.id]],
    }));
  });

  /** Pieces rendered up to and with this request. */
  protected readonly rendered = computed(() =>
    STEPS.slice(0, this.index() + 1).reduce(
      (sum, step) => sum + step.from.filter((from) => from === 'rendered').length,
      0,
    ),
  );

  /** The same, had every request rendered its three levels. */
  protected readonly whole = computed(() => (this.index() + 1) * 3);
}
