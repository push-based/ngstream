import { isPlatformBrowser } from '@angular/common';
import { httpResource } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { STEP_DELAYS, type StepData } from '../demo-backend';
import { DemoEvents } from '../event-log';
import { DOCS_PAGES, MOVIES } from '../links';
import { Widget } from './widget';

/**
 * How long the browser waits, once the widget's HTML is in, before letting
 * Angular hydrate it. Without the pause hydration follows about a millisecond
 * after the HTML lands, and the two steps look like one.
 */
export const HYDRATION_PAUSE_MS = 2000;

/**
 * The demo's first page, and the idea, live: the shell first, the widget about
 * five seconds later, then its hydration. How it works and the code for it are
 * in the docs, which this page links to.
 */
@Component({
  selector: 'demo-example',
  templateUrl: './example.html',
  styleUrl: './example.css',
  imports: [Widget],
})
export class Example {
  protected readonly docs = DOCS_PAGES;
  protected readonly movies = MOVIES;

  protected readonly delayMs = STEP_DELAYS.widget;
  protected readonly pauseMs = HYDRATION_PAUSE_MS;

  protected readonly widget = httpResource<StepData>(() => ({
    url: '/api/steps/widget',
    params: { delay: this.delayMs },
  }));

  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly pauseOver = signal(false);

  /**
   * The widget block's condition. On the server it is true once the widget's
   * data is there, and the server then sends the widget in place of the
   * `@placeholder`. In the browser it stays false until the pause is over as
   * well, so the widget's HTML sits unhydrated for that long.
   */
  protected readonly widgetReady = computed(
    () => this.widget.hasValue() && (!this.browser || this.pauseOver()),
  );

  private readonly events = inject(DemoEvents).events;
  protected readonly shellAt = this.firstEvent((e) => e.kind === 'shell');
  protected readonly widgetAt = this.firstEvent(
    (e) => e.kind === 'chunk' && e.text.includes('"Widget"'),
  );
  protected readonly hydratedAt = this.firstEvent((e) => e.text === 'Widget hydrated.');

  /** Seconds since the navigation started, until the widget has hydrated. */
  protected readonly elapsed = signal<string | null>(null);

  constructor() {
    if (!this.browser) {
      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
      if (this.widget.hasValue() && timer === undefined) {
        timer = setTimeout(() => this.pauseOver.set(true), HYDRATION_PAUSE_MS);
      }
    });

    const tick = setInterval(() => {
      this.elapsed.set((performance.now() / 1000).toFixed(1));
      if (this.hydratedAt() !== null) {
        clearInterval(tick);
      }
    }, 100);

    inject(DestroyRef).onDestroy(() => {
      clearTimeout(timer);
      clearInterval(tick);
    });
  }

  /** A time from the event log, or that it has not happened yet. */
  protected ms(at: number | null): string {
    return at === null ? 'waiting' : `${at} ms`;
  }

  private firstEvent(match: (event: { kind: string; text: string }) => boolean) {
    return computed(() => this.events().find(match)?.at ?? null);
  }
}
