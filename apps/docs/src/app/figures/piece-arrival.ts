import { Component, computed, signal } from '@angular/core';
import { CodeSample, type Sample } from './code-sample';
import type { SketchPart } from './page-sketch';
import { PieceSketch } from './piece-sketch';

interface Step {
  /** The label on the step's button. */
  short: string;
  title: string;
  text: string;
  /** Which parts of the response have been sent by this step. */
  sent: number;
  /** The page as the browser shows it, from the shell inwards. Empty before the first byte. */
  pieces: readonly SketchPart[];
  /** A piece that has arrived and has no place in the page yet. */
  held: string | null;
}

/**
 * The response, in the two parts the server writes. Cut down to what does the
 * work; the whole of one is in `docs/route-pieces/README.md`, section 3.4.
 */
const PARTS = [
  `<!doctype html>
<html>
<head><title>Order 7</title></head>
<body>
  <app-shell>
    <header>…</header>
    <piece-outlet data-level="1"></piece-outlet>
  </app-shell>
  <script>/* the inline runtime: window.__pieces */</script>
  <script type="module" src="main.js" async></script>
  <template data-piece-frame="2">
    <app-order>…</app-order>
  </template>
  <script>
    __pieces.push({
      level: 2,
      // The order's own hydration data, numbered from 0.
      views: [ … ],
      // What its render set in the head.
      head: { title: 'Order 7', … },
    });
  </script>`,
  `  <template data-piece-frame="1">
    <app-account>
      Signed in as Bo
      <piece-outlet data-level="2"></piece-outlet>
    </app-account>
  </template>
  <script>
    __pieces.push({
      level: 1,
      views: [ … ],
      // What it was rendered from, given back at hydration.
      state: { user: 'Bo' },
    });
  </script>
  <script>__pieces.end()</script>
</body>
</html>`,
];

const HOLE: SketchPart = { label: 'Account', state: 'loading', says: 'not here yet' };

const STEPS: Step[] = [
  {
    short: 'Request',
    title: 'Bo asks for order 7',
    text: 'The server makes a key for each level of the route. The shell and the order are in the store, from another visitor. The account layout shows a name, and there is none for Bo: a renderer starts on that one piece. Nothing has been sent yet.',
    sent: 0,
    pieces: [],
    held: null,
  },
  {
    short: 'Stored pieces',
    title: 'What is stored goes out at once',
    text: 'The shell is written where it belongs, so the browser paints it. The order is stored too and is sent right behind it, in a template. It cannot be shown: the layout it goes into does not exist yet. The inline script keeps it aside. The response stays open.',
    sent: 1,
    pieces: [{ label: 'Shell', state: 'server', says: 'from the store, not hydrated' }, HOLE],
    held: 'Order 7',
  },
  {
    short: 'Angular starts',
    title: 'Angular starts on what is there',
    text: 'Angular hydrates the shell. The shell’s outlet knows its piece is on the way, so it creates nothing and waits. The navigation is not held: the router finishes, and the links in the shell work.',
    sent: 1,
    pieces: [{ label: 'Shell', state: 'hydrated', says: 'hydrated' }, HOLE],
    held: 'Order 7',
  },
  {
    short: 'Layout arrives',
    title: 'The layout arrives, and both go in',
    text: 'The renderer is done, and the layout is sent down the same response. The waiting outlet takes it: Angular hydrates it against its own data, and it gets back the visitor it was rendered for. That creates the next outlet, which takes the order that was kept aside. A child that came before its parent broke nothing.',
    sent: 2,
    pieces: [
      { label: 'Shell', state: 'hydrated', says: 'hydrated' },
      { label: 'Account of Bo', state: 'hydrated', says: 'hydrated · rendered now' },
      { label: 'Order 7', state: 'hydrated', says: 'hydrated · from the store' },
    ],
    held: null,
  },
];

const TOTAL_LINES = PARTS.join('\n').split('\n').length;

/** The heading over the response, by how many parts have been sent. */
const FILE_LABELS = [
  'The response: nothing sent yet',
  'The response: still open',
  'The response: complete',
];

/**
 * The `piece-arrival` figure: one page load with route pieces, a step at a
 * time, for the order that is hardest on hydration: the inner piece is stored
 * and arrives first, the piece around it is rendered and arrives last. What
 * has come down the response so far, and what the browser shows for it.
 *
 * A drawing of the mechanism, with made-up content. The response is
 * hand-written above from what the spike in `docs/route-pieces/spike` sends;
 * if that changes, change it here too.
 */
@Component({
  selector: 'docs-piece-arrival',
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
        <p class="text-subtitle pane-title">What the server has sent</p>
        <docs-code [sample]="wire()" />
        <p class="legend"><span class="legend-swatch"></span> arrived in this step</p>
      </div>
      <div class="pane pane--page">
        <p class="text-subtitle pane-title">What the browser shows</p>
        <docs-piece-sketch [pieces]="step().pieces" />
        <p class="held">
          @if (step().held; as held) {
            <span class="held-piece">{{ held }}</span> has arrived and is kept aside.
          }
        </p>
      </div>
    </div>
  `,
  styleUrl: './piece-arrival.css',
  imports: [CodeSample, PieceSketch],
})
export class PieceArrival {
  protected readonly steps = STEPS;
  protected readonly index = signal(0);
  protected readonly step = computed(() => STEPS[this.index()]);

  /**
   * The response as far as it has come: only what has been sent is shown, and
   * what this step added is marked. The frame keeps room for all of it.
   */
  protected readonly wire = computed((): Sample => {
    const { sent } = this.step();
    const before = this.index() === 0 ? 0 : STEPS[this.index() - 1].sent;
    const upTo = (parts: number) => PARTS.slice(0, parts).join('\n');
    return {
      file: FILE_LABELS[sent],
      code: upTo(sent),
      empty: 'Nothing has arrived yet.',
      newFrom: sent > before ? (before === 0 ? 0 : upTo(before).split('\n').length) : undefined,
      minLines: TOTAL_LINES,
    };
  });
}
