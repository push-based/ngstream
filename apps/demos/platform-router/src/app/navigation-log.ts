import { DecimalPipe, Location, isPlatformBrowser } from '@angular/common';
import {
  ApplicationRef,
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import {
  FRAGMENT_PREFIX,
  type NavigationReport,
  PLATFORM_ROUTER,
  fragmentUrl,
} from '@push-based/ngstream-platform-router';
import { DATA_URL } from './api';
import { CASES } from './cases';
import { CODE } from './delays';

/** Something a page needed: when it was asked for and when it was here, on the page's clock. */
interface Span {
  what: 'Code' | 'HTML' | 'Data';
  /** The page it is for, by its URL. Null for data: only the page on the screen asks for that. */
  url: string | null;
  start: number;
  end: number;
}

interface Entry {
  n: number;
  url: string;
  by: 'document' | 'server' | 'browser';
  text: string;
  /** When it was clicked, and when the router had the page up. Null for the page load. */
  clicked: number | null;
  shown: number;
  /** Whether everything the page asked for is here. */
  settled: boolean;
  /** Whether the page's HTML came without its data first. */
  inParts: boolean;
  /** How long the first part took, in milliseconds. Null when it was here before the click. */
  firstPart: number | null;
}

/** The bars are as wide as the longest click, and at least this long, in milliseconds. */
const SCALE = 1000;

/** What each navigation did: who rendered the page, and what the click waited for. */
@Component({
  selector: 'demo-navigation-log',
  imports: [DecimalPipe],
  styleUrl: './navigation-log.css',
  template: `
    <h2 class="text-card-title">Navigation log</h2>
    <p class="hint">What each click waited for. Lazy code loads once: reload to see it again.</p>
    <ol>
      @for (entry of newestFirst(); track entry.n) {
        <li>
          <p class="where">
            <span [class]="'tag tag--' + entry.by">{{ entry.by }}</span>
            <code>{{ entry.url }}</code>
          </p>
          <p>{{ entry.text }}</p>
          @if (entry.clicked !== null) {
            <ul class="waits">
              @for (wait of entry.waits; track $index) {
                <li>
                  <span>{{ wait.what }}</span>
                  <span class="track" aria-hidden="true">
                    <span
                      class="bar"
                      [style.margin-inline-start.%]="wait.from"
                      [style.width.%]="wait.width"
                    >
                      @if (wait.first !== null) {
                        <span class="rest" [style.margin-inline-start.%]="wait.first"></span>
                      }
                    </span>
                  </span>
                  <span class="ms">{{ wait.ms }} ms</span>
                </li>
              }
              @if (entry.settled && !entry.inParts && entry.waits.length === 0) {
                <li class="none">waited for nothing</li>
              }
            </ul>
            <p class="numbers">
              @if (entry.firstPart !== null) {
                <span>first part of the HTML after {{ entry.firstPart | number: '1.0-0' }} ms</span>
              }
              <span>page shown after {{ entry.shownMs }} ms</span>
              @if (entry.dataMs !== null) {
                <span>its data after {{ entry.dataMs }} ms</span>
              }
              @if (entry.by === 'server') {
                <a [href]="fragmentUrl(entry.url)" target="_blank" rel="noopener"
                  >the page's HTML, as JSON</a
                >
              }
            </p>
          }
        </li>
      }
    </ol>
  `,
})
export class NavigationLog {
  protected readonly fragmentUrl = fragmentUrl;

  private readonly spans = signal<Span[]>([]);
  /** When each navigation started: what was asked for until the next one belongs to it. */
  private readonly starts = signal<number[]>([]);
  private readonly entries = signal<Entry[]>([
    {
      n: 1,
      url: inject(Location).path() || '/',
      by: 'document',
      text: 'The page load. The server rendered the whole document, and the browser hydrated it.',
      clicked: null,
      shown: 0,
      settled: true,
      inParts: false,
      firstPart: null,
    },
  ]);

  protected readonly newestFirst = computed(() => {
    const entries = this.entries().map((entry) => {
      const { clicked } = entry;
      if (clicked === null) {
        return { ...entry, spans: [], total: 0, shownMs: 0, dataMs: null };
      }
      const next = this.starts().find((start) => start > clicked) ?? Infinity;
      const spans = this.spans()
        // A page that is loaded ahead can still be on its way when it is clicked,
        // and others are loaded ahead while this one is on the screen.
        .filter(
          ({ url, start, end }) =>
            start < next && (url === null ? start >= clicked : url === entry.url && end > clicked),
        )
        .map(({ what, start, end }) => ({
          what,
          start: Math.max(0, start - clicked),
          end: end - clicked,
        }))
        .sort((a, b) => a.start - b.start);
      const shownMs = Math.round(entry.shown - clicked);
      const dataEnd = Math.round(
        spans.find(({ what }) => what === (entry.inParts ? 'HTML' : 'Data'))?.end ?? 0,
      );
      return {
        ...entry,
        spans,
        shownMs,
        dataMs: dataEnd > shownMs ? dataEnd : null,
        total: Math.max(shownMs, ...spans.map(({ end }) => end)),
      };
    });
    const scale = Math.max(SCALE, ...entries.map(({ total }) => total));

    return entries
      .map((entry) => ({
        ...entry,
        waits: entry.spans.map(({ what, start, end }) => ({
          what,
          from: (100 * start) / scale,
          width: (100 * (end - start)) / scale,
          // How much of the bar went by before the first part was here.
          first:
            what === 'HTML' && entry.firstPart !== null
              ? Math.min(100, (100 * entry.firstPart) / (end - start))
              : null,
          ms: Math.round(end - start),
        })),
      }))
      .reverse();
  });

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      return;
    }
    this.watchWhatIsLoaded();

    const appRef = inject(ApplicationRef);
    const platformRouter = inject(PLATFORM_ROUTER);
    let clicked = 0;
    /** The page that was up before the click, the start page too. */
    let from = '';
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (event instanceof NavigationStart) {
          clicked = performance.now();
          this.starts.update((starts) => [...starts, clicked]);
          return;
        }
        if (!(event instanceof NavigationEnd)) {
          return;
        }
        const before = from;
        from = event.urlAfterRedirects;
        const report = platformRouter.last();
        // The first navigation is the page load, which the log starts with.
        if (
          report === null ||
          report.reason === 'first navigation' ||
          // Back to the start page, to pick the next one.
          report.url === '/'
        ) {
          return;
        }
        const n = this.entries().length + 1;
        this.entries.update((entries) => {
          const by = report.source === 'fragment' ? 'server' : 'browser';
          const inner = sameOuterPage(before, report.url);
          return [
            ...entries,
            {
              n,
              url: report.url,
              by,
              text: textFor(by, inner, report),
              clicked,
              shown: performance.now(),
              settled: false,
              inParts: report.streamed === true,
              firstPart:
                report.streamed && report.speculated === undefined ? (report.loadMs ?? 0) : null,
            },
          ];
        });
        void appRef
          .whenStable()
          .then(() =>
            this.entries.update((entries) =>
              entries.map((entry) => (entry.n === n ? { ...entry, settled: true } : entry)),
            ),
          );
      });
  }

  /** The browser's own timings: the requests for a page's HTML and for data, and lazy code. */
  private watchWhatIsLoaded(): void {
    const observer = new PerformanceObserver((list) => {
      const spans = list.getEntries().flatMap((entry): Span[] => {
        const what = whatIs(entry);
        return what === null
          ? []
          : [{ ...what, start: entry.startTime, end: entry.startTime + entry.duration }];
      });
      if (spans.length > 0) {
        this.spans.update((before) => [...before, ...spans]);
      }
    });
    observer.observe({ type: 'resource' });
    observer.observe({ type: 'measure' });
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }
}

function whatIs({ entryType, name }: PerformanceEntry): Pick<Span, 'what' | 'url'> | null {
  if (entryType === 'measure') {
    return name.startsWith(CODE) ? { what: 'Code', url: name.slice(CODE.length) } : null;
  }
  const { pathname } = new URL(name);
  if (pathname === DATA_URL) {
    return { what: 'Data', url: null };
  }
  return pathname.startsWith(`${FRAGMENT_PREFIX}/`)
    ? { what: 'HTML', url: pathname.slice(FRAGMENT_PREFIX.length) }
    : null;
}

/** Whether only the end of the URL changed: `/nested/server/…`, `/item/server/…`. */
function sameOuterPage(from: string, to: string): boolean {
  const outer = (url: string): string => url.slice(0, url.lastIndexOf('/'));
  return to.split('/').length > 3 && outer(from) === outer(to);
}

function textFor(
  by: 'server' | 'browser',
  inner: boolean,
  { kept, reason, speculated, streamed, url }: NavigationReport,
): string {
  const shown = CASES.find(({ path }) => url.startsWith(`/${path}/`));
  if (speculated === 'skeleton') {
    return 'The page was here before the click, without its data. The server was asked for that.';
  }
  if (streamed) {
    return 'The server sent this page before its data was there, and then the data.';
  }
  if (speculated !== undefined && !shown?.ahead) {
    return 'The browser still had this page, from an earlier click. The server was not asked.';
  }
  if (speculated !== undefined && shown?.path === 'hover') {
    return 'The server was asked for this page before the click, when you pointed at its link, or on a phone when it was in view.';
  }
  if (speculated !== undefined) {
    return 'The server was asked for this page before the click, while its link was in view.';
  }
  if (kept !== undefined) {
    // By the server, or by the browser's own cache of its answer.
    return 'Nothing was rendered for this click: the page was kept from an earlier one.';
  }
  if (reason === 'no fragment') {
    return 'The server was asked for this page and had none to send, so the browser rendered it.';
  }
  if (shown?.path === 'until-loaded' && url.endsWith('/server')) {
    return by === 'server'
      ? 'The browser did not have this page’s code yet, so the server rendered it.'
      : 'The browser has this page’s code by now, so it rendered the page. The server was not asked.';
  }
  if (inner && shown?.path === 'item') {
    return by === 'server'
      ? 'The server rendered this item’s page, and it took the place of the last one.'
      : 'The router kept the page, and the browser loaded this item’s data.';
  }
  if (inner) {
    return `The ${by} rendered the inner page alone. The page around it stayed.`;
  }
  return by === 'server'
    ? 'The server rendered this page, and the browser hydrated it.'
    : 'The browser rendered this page. The server was not asked for it.';
}
