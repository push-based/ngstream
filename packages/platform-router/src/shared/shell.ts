import { Component, InjectionToken } from '@angular/core';

/**
 * Provided on the server platform, as true, for a render of the application's
 * shell: the root component and everything around the root outlet, with no page
 * in it. `platformRoutes()` goes by it.
 */
export const PLATFORM_SHELL = new InjectionToken<boolean>('PLATFORM_SHELL');

/** The element that stands where the page goes in a shell. */
export const SLOT_ELEMENT = 'platform-router-slot';

/**
 * The path an application is rendered at for a shell that every URL is shown
 * in. No page's: what the root component shows by the URL, the menu's link
 * for the page one is on, is then nobody's on the server, and set by the
 * browser when it hydrates.
 */
export const SHELL_PATH = '/_shell';

/**
 * What the root outlet shows in a render of the shell, for every URL: nothing,
 * in an element of its own. The server cuts the shell there, and puts a page's
 * fragment in its place. A browser never shows it.
 */
@Component({ selector: SLOT_ELEMENT, template: '' })
export class PlatformRouterSlot {}

/**
 * The name hydration knows a component's view by: what Angular writes for a
 * component created in a view container, and looks for when it creates one in
 * the browser. Null when Angular keeps it somewhere else than it does today.
 */
export function hydrationIdOf(component: unknown): string | null {
  const id = (component as { ɵcmp?: { id?: unknown } } | null)?.ɵcmp?.id;
  return typeof id === 'string' && id !== '' ? id : null;
}
