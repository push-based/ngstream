import { Service, inject, signal } from '@angular/core';
import {
  type FragmentLoader,
  type FragmentPartsLoader,
  fetchFragment,
  fetchFragmentParts,
} from '@push-based/ngstream-platform-router';

/**
 * The demo's switches. With fragments off, the browser renders every page
 * itself, the way an Angular app does without them. With fetching ahead off,
 * a fragment is asked for when a link is clicked, and not before. Flip one
 * and repeat a navigation to compare.
 */
@Service()
export class FragmentSwitch {
  readonly on = signal(true);
  /** Whether the links fetch their pages ahead of a click. */
  readonly ahead = signal(true);
}

/** `FRAGMENT_LOADER` for the demo: the library's own, behind the switch. */
export function switchedFragmentLoader(): FragmentLoader {
  const fragments = inject(FragmentSwitch);
  return async (url, signal, request, level) =>
    fragments.on() ? fetchFragment(url, signal, request, level) : null;
}

/** `FRAGMENT_PARTS_LOADER` for the demo, behind the same switch. */
export function switchedFragmentPartsLoader(): FragmentPartsLoader {
  const fragments = inject(FragmentSwitch);
  return {
    skeleton: async (url, key, signal, level) =>
      fragments.on() ? fetchFragmentParts.skeleton(url, key, signal, level) : null,
    content: async (url, signal, request, level) =>
      fragments.on() ? fetchFragmentParts.content(url, signal, request, level) : null,
  };
}
