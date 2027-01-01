import { isPlatformBrowser } from '@angular/common';
import {
  ApplicationRef,
  Component,
  PLATFORM_ID,
  Service,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import {
  PLATFORM_ROUTER,
  SPECULATION,
  type NavigationReport,
  fragmentUrl,
} from '@push-based/ngstream-platform-router';
import { DemoBackend } from './demo-backend';
import { FragmentSwitch } from './fragment-switch';

/** Where the page on screen came from. */
type Source = 'document' | 'fragment' | 'browser';

interface LogEntry {
  n: number;
  url: string;
  source: Source;
  /** What happened, in a sentence. */
  text: string;
  /** From the click until the router had the page up, in milliseconds. */
  shownMs: number | null;
  /** API requests the browser made for this page; null until the page has settled. */
  requests: number | null;
  /** The fragment itself, to open in a tab. */
  fragment: string | null;
}

const kb = (characters: number): string => `${(characters / 1000).toFixed(1)} kB`;

/**
 * One entry per navigation, written when the router finishes it: what the
 * platform router reports, how long it took, and how many API requests the
 * browser made itself by the time the page had settled.
 */
@Service()
export class NavigationLog {
  readonly entries = signal<LogEntry[]>([]);

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      return;
    }

    const platformRouter = inject(PLATFORM_ROUTER);
    const fragmentSwitch = inject(FragmentSwitch);
    const backend = inject(DemoBackend);
    const appRef = inject(ApplicationRef);
    let started = 0;
    let requestsBefore = 0;

    inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        started = performance.now();
        requestsBefore = backend.browserRequests();
        return;
      }
      if (!(event instanceof NavigationEnd)) {
        return;
      }

      const n = this.entries().length + 1;
      const report = platformRouter.last();
      const entry: LogEntry =
        n === 1 || report === null
          ? {
              n,
              url: event.urlAfterRedirects,
              source: 'document',
              text: describePageLoad(),
              shownMs: null,
              requests: null,
              fragment: null,
            }
          : {
              n,
              url: event.urlAfterRedirects,
              ...describe(report, fragmentSwitch.on()),
              shownMs: Math.round(performance.now() - started),
              requests: null,
              // A link cannot say which level it wants: the URL alone is the whole page.
              fragment:
                report.source === 'fragment' && report.level === undefined
                  ? fragmentUrl(report.url)
                  : null,
            };
      this.entries.update((entries) => [...entries, entry]);

      const before = requestsBefore;
      void appRef.whenStable().then(() => {
        const requests = backend.browserRequests() - before;
        this.entries.update((entries) =>
          entries.map((other) => (other.n === n ? { ...other, requests } : other)),
        );
      });
    });
  }
}

/** `kept; age=12` → 12; null for anything that was rendered. */
const ageOf = (from: string): number | null => {
  const age = /^kept; age=(\d+)$/.exec(from)?.[1];
  return age === undefined ? null : Number(age);
};

/**
 * What the page load's document was made of. The server says so in the
 * response's `Server-Timing` header, which a page can read off its navigation
 * entry: a `shell` and a `page`, each rendered for this request or kept from
 * an earlier one.
 */
function describePageLoad(): string {
  const [entry] = performance.getEntriesByType('navigation');
  const from = (name: string): string | undefined =>
    (entry as PerformanceNavigationTiming | undefined)?.serverTiming?.find(
      (timing) => timing.name === name,
    )?.description;
  const shell = from('shell');
  const page = from('page');
  if (shell === undefined || page === undefined) {
    return 'The page load. The server rendered a whole document and streamed it, and Angular hydrated it.';
  }

  const shellAge = ageOf(shell);
  const pageAge = ageOf(page);
  const around =
    shellAge === null
      ? 'The server rendered the header and this log once, and keeps them for the next page load.'
      : `The server did not render the header and this log: it had kept them, ${shellAge} s old.`;
  const inside =
    pageAge !== null
      ? `It had kept this page too, ${pageAge} s old, so nothing was rendered for this page load.`
      : page === 'after-shell'
        ? 'It sent them before this page was ready, and the page followed in the same response.'
        : 'It rendered this page alone and put it in.';
  return `The page load. ${around} ${inside} Angular hydrated the document.`;
}

function describe(
  report: NavigationReport,
  switchedOn: boolean,
): Pick<LogEntry, 'source' | 'text'> {
  const described = describeSource(report, switchedOn);
  // A fragment for a page inside another: say so first, since it is why the
  // page around it did not change.
  const inside =
    report.source === 'fragment' && report.level !== undefined
      ? 'Only the page inside this one was asked for; the page around it stayed as it was. '
      : '';
  const kept =
    report.kept === undefined
      ? ''
      : ` The server rendered nothing for it: it sent what it had kept for this URL, ` +
        `${report.kept} s old.`;
  return { ...described, text: `${inside}${described.text}${kept}` };
}

function describeSource(
  report: NavigationReport,
  switchedOn: boolean,
): Pick<LogEntry, 'source' | 'text'> {
  if (report.source === 'fragment' && report.speculated !== undefined) {
    const skeleton = `${kb(report.markupLength ?? 0)} of markup`;
    return {
      source: 'fragment',
      text:
        report.speculated === 'page' || !report.streamed
          ? `This page was fetched before the click: ${skeleton}, rendered by the server for a ` +
            `link to it, or for a click before this one. The router showed it without asking again.`
          : report.speculated === 'content'
            ? `Fetched before the click. The route's skeleton was here, ${skeleton}, the same for ` +
              `every URL of the route, and the server had been asked for this page before it was ` +
              `clicked. The router waited for nothing.`
            : `The route's skeleton was here before the click, ${skeleton}, the same for every ` +
              `URL of the route, so the router showed it without waiting for the server. The page ` +
              `itself was asked for with the click, and streamed into the skeleton.`,
    };
  }
  if (report.source === 'fragment') {
    const arrived = `here after ${Math.round(report.loadMs ?? 0)} ms`;
    return {
      source: 'fragment',
      text: report.streamed
        ? `The server sent this page's component before its data was in: ` +
          `${kb(report.markupLength ?? 0)} of markup, ${arrived}. The rest followed in the same ` +
          `response, and Angular hydrated each part.`
        : `The server rendered this page's component alone: ${kb(report.markupLength ?? 0)} of ` +
          `markup, ${arrived}. Angular hydrated it.`,
    };
  }

  switch (report.reason) {
    case 'route reused':
      return {
        source: 'browser',
        text:
          'The router kept the component that was on the page, so there was nothing to ' +
          'hydrate and no fragment was fetched. The component fetched its new data itself.',
      };
    case 'browser asked for':
      return {
        source: 'browser',
        text: 'The link asked for this: it says renderOn="browser", so no fragment was fetched.',
      };
    case 'no fragment':
      return {
        source: 'browser',
        text: switchedOn
          ? 'The server had no fragment for this page, so the browser rendered it.'
          : 'Fragments are switched off, so the browser rendered the page itself.',
      };
    case 'not adopted':
      return {
        source: 'browser',
        text: 'A fragment arrived but did not fit the page, so the browser rendered it.',
      };
    case 'templates not named':
      return {
        source: 'browser',
        text:
          'This page did not come from the streaming renderer, so a fragment would not ' +
          'match it and none was fetched. The browser rendered the page itself.',
      };
    default:
      return { source: 'browser', text: 'The browser rendered the page itself.' };
  }
}

@Component({
  selector: 'demo-navigation-log',
  styleUrl: './navigation-log.css',
  template: `
    <h2 class="text-card-title">Navigation log</h2>
    <p class="hint">Where each page came from. The newest is first.</p>
    <div class="switches">
      <button
        class="pb-btn pb-btn-ghost"
        type="button"
        [attr.aria-pressed]="fragments.on()"
        (click)="fragments.on.set(!fragments.on())"
      >
        Fragments: {{ fragments.on() ? 'on' : 'off' }}
      </button>
      <button
        class="pb-btn pb-btn-ghost"
        type="button"
        [attr.aria-pressed]="fragments.ahead()"
        (click)="fragments.ahead.set(!fragments.ahead())"
      >
        Fetch ahead: {{ fragments.ahead() ? 'on' : 'off' }}
      </button>
    </div>
    <section class="ahead" aria-labelledby="ahead-held">
      <h3 id="ahead-held" class="text-subtitle">Here for the next click</h3>
      @if (held().skeletons.length === 0 && held().pages.length === 0) {
        <p class="hint">Nothing yet.</p>
      } @else {
        <ul>
          @for (skeleton of held().skeletons; track skeleton) {
            <li><span class="tag tag--fragment">skeleton</span><code>{{ skeleton }}</code></li>
          }
          @for (page of held().pages; track page.url + ' ' + page.level) {
            <li>
              <span class="tag tag--document">{{ page.state }}</span><code>{{ page.url }}</code>
              @if (page.level) {
                <span class="hint">inner page</span>
              }
            </li>
          }
        </ul>
      }
    </section>
    <ol>
      @for (entry of newestFirst(); track entry.n) {
        <li>
          <p class="where">
            <span [class]="'tag tag--' + entry.source">{{ entry.source }}</span>
            <code>{{ entry.url }}</code>
          </p>
          <p>{{ entry.text }}</p>
          <p class="numbers">
            @if (entry.shownMs !== null) {
              <span>shown after {{ entry.shownMs }} ms</span>
            }
            @if (entry.requests !== null) {
              <span>API requests from the browser: {{ entry.requests }}</span>
            }
            @if (entry.fragment; as href) {
              <a [href]="href" target="_blank" rel="noopener">the fragment, whole, as JSON</a>
            }
          </p>
        </li>
      }
    </ol>
  `,
})
export class NavigationLogPanel {
  private readonly log = inject(NavigationLog);
  protected readonly fragments = inject(FragmentSwitch);
  /** What was fetched ahead and is kept: the routes' skeletons, and pages by URL. */
  protected readonly held = inject(SPECULATION).held;

  protected readonly newestFirst = computed(() => [...this.log.entries()].reverse());
}
