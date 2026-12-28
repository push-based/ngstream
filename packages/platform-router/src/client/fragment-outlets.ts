import { InjectionToken, inject } from '@angular/core';
import { ChildrenOutletContexts, PRIMARY_OUTLET } from '@angular/router';
import type { RenderOnChoice } from './render-on';

/** Reads what an outlet's `renderOn` says now. */
export type OutletChoice = () => RenderOnChoice | null | undefined;

/**
 * Where the application's `<platform-router-outlet />`s are, by route level.
 *
 * A level is one outlet of the primary chain: 0 is the root outlet, 1 the
 * outlet in the page that one shows, and so on. The router keeps a
 * `ChildrenOutletContexts` for each, and an outlet says here which one it is
 * in. A fragment is only fetched for a level whose outlet can take one.
 *
 * It carries no decorator: it is reached through `FRAGMENT_OUTLETS`, a
 * root-provided token.
 */
export class FragmentOutlets {
  private readonly root = inject(ChildrenOutletContexts);
  private readonly outlets = new Map<ChildrenOutletContexts, OutletChoice>();

  /** An outlet says which contexts it is in, and takes that back when it is destroyed. */
  add(contexts: ChildrenOutletContexts, choice: OutletChoice): () => void {
    this.outlets.set(contexts, choice);
    return () => {
      if (this.outlets.get(contexts) === choice) {
        this.outlets.delete(contexts);
      }
    };
  }

  /**
   * The contexts the outlet at `level` is in, as the page is now: null when
   * the page that is up does not go that deep.
   */
  at(level: number): ChildrenOutletContexts | null {
    let contexts = this.root;
    for (let above = level; above > 0; above--) {
      const context = contexts.getContext(PRIMARY_OUTLET);
      if (context === null) {
        return null;
      }
      contexts = context.children;
    }
    return contexts;
  }

  /**
   * Whether a fragment for `level` would be taken. For the root outlet it is
   * asked for regardless, as it always was. Below it, only where a
   * `<platform-router-outlet />` is: a `<router-outlet />` renders in the
   * browser.
   */
  takes(level: number): boolean {
    const contexts = this.at(level);
    return contexts !== null && (level === 0 || this.outlets.has(contexts));
  }

  /** What the outlet at `level` says about who renders its pages. */
  choiceAt(level: number): RenderOnChoice | null | undefined {
    const contexts = this.at(level);
    return contexts === null ? undefined : this.outlets.get(contexts)?.();
  }
}

/** The application's one `FragmentOutlets`. */
export const FRAGMENT_OUTLETS = new InjectionToken<FragmentOutlets>('FRAGMENT_OUTLETS', {
  providedIn: 'root',
  factory: () => new FragmentOutlets(),
});
