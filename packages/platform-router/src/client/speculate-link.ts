import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  Directive,
  ElementRef,
  InjectionToken,
  PLATFORM_ID,
  afterNextRender,
  inject,
  input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { type Prerendering, SPECULATION } from './speculation';
import type { SpeculateChoice } from './speculate';

/** How long a link has to stay in view before it counts as seen, in milliseconds. */
const SEEN_AFTER = 120;

/**
 * One `IntersectionObserver` for every link that takes part: a tenth of a
 * link in view is in view.
 */
class LinkObserver {
  private readonly seen = new Map<Element, (visible: boolean) => void>();
  private observer: IntersectionObserver | null = null;

  observe(element: Element, seen: (visible: boolean) => void): () => void {
    if (typeof IntersectionObserver === 'undefined') {
      return () => undefined;
    }
    this.observer ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          this.seen.get(entry.target)?.(entry.isIntersecting);
        }
      },
      { threshold: 0.1 },
    );
    this.seen.set(element, seen);
    this.observer.observe(element);
    return () => {
      this.seen.delete(element);
      this.observer?.unobserve(element);
    };
  }
}

const LINK_OBSERVER = new InjectionToken<LinkObserver>('LINK_OBSERVER', {
  providedIn: 'root',
  factory: () => new LinkObserver(),
});

/**
 * Has the page a link leads to fetched ahead of the click:
 *
 * ```html
 * <a [routerLink]="['/movie', movie.id]" speculate>{{ movie.title }}</a>
 * ```
 *
 * It goes on a `routerLink`, which stays what it was. When the link comes
 * into view, the skeleton of its route is fetched, once for all the links to
 * that route, and the page for its own URL is rendered on the server. A click
 * then shows the page without waiting for the server; see `Speculation`.
 *
 * What is fetched and when is said by the link, by its route
 * (`data: speculate(…)`) and by the app (`providePlatformRouter({ speculate })`),
 * asked in that order, for the skeleton and the page each:
 *
 * ```html
 * <a routerLink="/movie/7" speculate="hover">…</a>
 * <a routerLink="/movie/7" [speculate]="{ skeleton: 'visible', content: 'hover' }">…</a>
 * <a routerLink="/movie/7" speculate="never">…</a>
 * ```
 *
 * A link that leaves the view, or that the pointer leaves, gives up a page
 * that is still on its way.
 *
 * When the pointer is over the link, or a finger comes down on it, the images
 * the page preloads are fetched too (`images`).
 *
 * Where nothing can hover, as on a phone, `hover` is taken as `visible`: see
 * `speculateWithoutHover` in `providePlatformRouter()`.
 */
@Directive({
  selector: '[routerLink][speculate]',
  host: {
    '(pointerenter)': 'pointedAt($event)',
    '(pointerdown)': 'pressed()',
    '(focusin)': 'pointedAt()',
    '(pointerleave)': 'leftAlone()',
    '(focusout)': 'leftAlone()',
  },
})
export class SpeculateLink {
  /** When this link's page is fetched ahead. Empty, as the bare attribute is, leaves it to the route and the app. */
  readonly speculate = input<SpeculateChoice | '' | null | undefined>('');

  private readonly link = inject(RouterLink);
  private readonly speculation = inject(SPECULATION);
  /** What was asked for because the link is in view, and because it was pointed at. */
  private whileVisible: Prerendering | null = null;
  private whilePointedAt: Prerendering | null = null;
  private seenTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      return;
    }
    const element = inject<ElementRef<Element>>(ElementRef).nativeElement;
    const observer = inject(LINK_OBSERVER);
    let unobserve: () => void = () => undefined;
    // Once the link has its place on the page; nothing is observed on the server.
    afterNextRender(() => {
      unobserve = observer.observe(element, (visible) => this.seen(visible));
    });
    inject(DestroyRef).onDestroy(() => {
      unobserve();
      this.seen(false);
      this.whilePointedAt?.cancel();
      this.whilePointedAt = null;
    });
  }

  private seen(visible: boolean): void {
    clearTimeout(this.seenTimer);
    if (!visible) {
      this.whileVisible?.cancel();
      this.whileVisible = null;
      return;
    }
    // Not for a link that is only scrolled past.
    this.seenTimer = setTimeout(() => {
      const tree = this.link.urlTree;
      if (tree !== null && this.whileVisible === null) {
        this.whileVisible = this.speculation.prerenderFor(tree, this.speculate(), 'visible');
      }
    }, SEEN_AFTER);
  }

  /**
   * A click is about to come: what is here of the page has its images fetched
   * now. For a finger, which has not pointed at the link before.
   */
  protected pressed(): void {
    const tree = this.link.urlTree;
    if (tree !== null) {
      this.speculation.pressed(tree, this.speculate());
    }
  }

  protected pointedAt(event?: Event): void {
    // A finger does not point: it comes down with the tap, or with a scroll
    // that starts on the link, and is lifted before the click.
    if ((event as PointerEvent | undefined)?.pointerType === 'touch') {
      return;
    }
    const tree = this.link.urlTree;
    if (tree !== null && this.whilePointedAt === null) {
      this.whilePointedAt = this.speculation.prerenderFor(tree, this.speculate(), 'hover');
    }
  }

  /**
   * The pointer went on, or the focus did: a page that has not arrived is
   * given up, and the next time the link is pointed at it is asked for again,
   * which also brings a fresh one when the last has grown too old.
   */
  protected leftAlone(): void {
    this.whilePointedAt?.cancel();
    this.whilePointedAt = null;
  }
}
