/**
 * When a link has what its page needs fetched ahead of a click:
 *
 *  - `visible`: once it has been in view for a moment;
 *  - `hover`: when the pointer is over it, or it has the focus; where nothing
 *    can hover, as on a phone, when it is in view (`speculateWithoutHover`);
 *  - `never`: not before the click.
 */
export type SpeculateWhen = 'visible' | 'hover' | 'never';

/** The same, said for each thing that can be fetched ahead. */
export interface SpeculateParts {
  /**
   * The skeleton of the link's route: what its page shows while its data
   * loads. One is fetched for a route, by the first link that asks, and kept;
   * only a route with `routeSkeleton()` has one.
   */
  skeleton?: SpeculateWhen;
  /**
   * The page itself, rendered for the link's URL: the parts that go into the
   * skeleton, or the whole fragment for a route without one. One for each URL.
   */
  content?: SpeculateWhen;
  /**
   * The images the page has preloaded, those with `priority` on an
   * `NgOptimizedImage`, once the page itself is here. Fetched at `hover` when
   * nobody says: they are more bytes than the page. Where nothing can hover
   * that is when a finger comes down on the link, and not when it is in view.
   * They come after the page, so `visible` for a page that waits for `hover` is
   * `hover` too.
   */
  images?: SpeculateWhen;
  /**
   * How long a page that was rendered ahead may be shown for a click, in
   * seconds. After that it is dropped, and a click fetches the page anew.
   * Default: 30. A skeleton does not age: it is kept until the tab is closed.
   */
  maxAge?: number;
}

/**
 * What `speculate` takes, wherever it is said: one answer for the skeleton and
 * the page, or one each. The images are only spoken of on their own.
 */
export type SpeculateChoice = SpeculateWhen | SpeculateParts;

/** What the choices that were made come to. */
export interface SpeculateResolved {
  skeleton: SpeculateWhen;
  content: SpeculateWhen;
  images: SpeculateWhen;
  /** In seconds. */
  maxAge: number;
}

/** Under a symbol, so it is in nobody's way in a route's `data`. */
const SPECULATE = Symbol('speculate');

/**
 * Says in a route's `data` when the links that lead to it have their page
 * fetched ahead:
 *
 * ```ts
 * {
 *   path: 'movie/:id',
 *   component: MoviePage,
 *   data: {
 *     ...routeSkeleton(),
 *     ...speculate({ skeleton: 'visible', content: 'hover' }),
 *   },
 * }
 * ```
 *
 * Only links with the `speculate` attribute take part, and a link can say
 * otherwise for itself: `<a routerLink="/movie/7" speculate="never">`.
 */
export function speculate(choice: SpeculateChoice): Record<symbol, SpeculateChoice> {
  return { [SPECULATE]: choice };
}

/** What a route's `data` says about fetching ahead, if it says anything. */
export function speculateOf(source: unknown): SpeculateChoice | undefined {
  return typeof source === 'object' && source !== null
    ? (source as Record<symbol, SpeculateChoice | undefined>)[SPECULATE]
    : undefined;
}

const WHEN: ReadonlySet<unknown> = new Set<SpeculateWhen>(['visible', 'hover', 'never']);

/**
 * What a list of choices comes to, the most specific first: for each thing,
 * the first choice that says something about it. `visible` where none does,
 * since a link only gets here by asking to take part.
 */
export function resolveSpeculate(
  choices: ReadonlyArray<SpeculateChoice | '' | null | undefined>,
): SpeculateResolved {
  let skeleton: SpeculateWhen | undefined;
  let content: SpeculateWhen | undefined;
  let images: SpeculateWhen | undefined;
  let maxAge: number | undefined;
  for (const choice of choices) {
    if (typeof choice === 'string') {
      if (WHEN.has(choice)) {
        skeleton ??= choice as SpeculateWhen;
        content ??= choice as SpeculateWhen;
      }
    } else if (typeof choice === 'object' && choice !== null) {
      if (WHEN.has(choice.skeleton)) {
        skeleton ??= choice.skeleton;
      }
      if (WHEN.has(choice.content)) {
        content ??= choice.content;
      }
      if (WHEN.has(choice.images)) {
        images ??= choice.images;
      }
      if (typeof choice.maxAge === 'number' && choice.maxAge >= 0) {
        maxAge ??= choice.maxAge;
      }
    }
  }
  return {
    skeleton: skeleton ?? 'visible',
    content: content ?? 'visible',
    images: images ?? 'hover',
    maxAge: maxAge ?? 30,
  };
}
