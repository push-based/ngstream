import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  type EnvironmentProviders,
  inject,
  PLATFORM_ID,
  provideEnvironmentInitializer,
} from '@angular/core';
import { NavigationStart, Router, Scroll } from '@angular/router';

/** How long the page is given to grow back to its length. */
const GIVE_UP_AFTER = 3000;

/** What somebody does who has taken over the scrolling. */
const BY_HAND = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

/**
 * Back to a page that is not yet as long as it was left.
 *
 * `withInMemoryScrolling({ scrollPositionRestoration: 'enabled' })` scrolls to
 * where a page was left as soon as the router shows it again. A list that had
 * grown while it was scrolled is its first page then, and the rest comes with
 * the next render: the browser stops at the end of what is there, which is
 * somewhere in the middle of the list.
 *
 * This waits for the page to be long enough and scrolls then. It gives up when
 * the page stays short, when somebody scrolls, and at the next navigation.
 */
export function provideScrollBackWhenLongEnough(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      return;
    }
    const document = inject(DOCUMENT);
    const window = document.defaultView;
    if (!window) {
      return;
    }
    let stop = () => {};

    inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        stop();
        return;
      }
      if (!(event instanceof Scroll)) {
        return;
      }
      stop();
      if (!event.position) {
        return;
      }
      const [left, top] = event.position;
      const longEnough = () =>
        document.documentElement.scrollHeight - window.innerHeight >= top - 1;
      if (longEnough()) {
        // The router's own scroll gets there.
        return;
      }

      // Looked at once a frame: the document's length is nothing an observer
      // reports here, since `body` is as high as the window whatever is in it.
      let frame = window.requestAnimationFrame(function look() {
        if (longEnough()) {
          window.scrollTo({ left, top, behavior: 'instant' });
          stop();
        } else {
          frame = window.requestAnimationFrame(look);
        }
      });
      const timer = window.setTimeout(() => stop(), GIVE_UP_AFTER);
      const byHand = () => stop();
      for (const name of BY_HAND) {
        window.addEventListener(name, byHand, { capture: true, passive: true });
      }
      stop = () => {
        window.cancelAnimationFrame(frame);
        window.clearTimeout(timer);
        for (const name of BY_HAND) {
          window.removeEventListener(name, byHand, { capture: true });
        }
        stop = () => {};
      };
    });
  });
}
