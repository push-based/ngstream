import { type ApplicationRef, type Provider, ɵDEFER_BLOCK_CONFIG } from '@angular/core';
import {
  type DeferBlockDetails,
  allDeferBlocksIn,
  renderDeferBlock,
  renderDeferBlockPlaceholder,
} from '../angular/defer-blocks';
import { WATCHING_DEFER_BLOCK_CONFIG, hydrateWhenCondition } from '../angular/hydrate-when';
import { rootViews } from '../angular/views';

/**
 * Stops `@defer` blocks from rendering on their own, so `ServerDeferBlocks`
 * can do it, and lets it follow their `hydrate when` conditions.
 */
export const MANUAL_DEFER_BLOCKS: Provider = {
  provide: ɵDEFER_BLOCK_CONFIG,
  useValue: WATCHING_DEFER_BLOCK_CONFIG,
};

/** Blocks already reported as left to the browser because their condition is not known. */
const reported = new WeakSet<object>();

/**
 * Renders `@defer` blocks with a `hydrate` trigger on the server.
 *
 * Angular does this itself: on the server every hydrate trigger fires the
 * moment its instruction runs. For `hydrate when` that moment is a template
 * update, and once a block's dependencies are loaded — from the second
 * request an isolate serves — the block's view is inserted right there,
 * synchronously. Inserting a view marks the signal queries that could match
 * it as dirty, and writing to a signal while a template renders is NG0600. The
 * insertion is abandoned half way and the render is left corrupt.
 *
 * `hydrate when` is the trigger streamed hydration wants most, so the blocks
 * are rendered from here instead, between change detection passes, the way
 * `DeferBlockFixture` renders them in tests. Requires `MANUAL_DEFER_BLOCKS`.
 *
 * Angular renders a block's content at once, whatever its condition says. Here
 * a block with a `@placeholder` and a `hydrate when` is rendered as its
 * placeholder while the condition is false, and as its content once it is
 * true. Where the condition's value cannot be read (see `hydrate-when.ts`),
 * the content follows the condition's first change, and a condition that
 * never changes leaves the placeholder for the browser. A block without a
 * placeholder, or with another trigger, gets its content at once.
 */
export class ServerDeferBlocks {
  /** Blocks whose content has been rendered. */
  private readonly rendered = new WeakSet<object>();
  /** Blocks showing their placeholder, waiting for their condition. */
  private readonly waiting = new WeakSet<object>();

  /**
   * @param idle Whether nothing the application waits for is still on its
   *   way, so no condition will change any more. Without it, that is taken to
   *   be so whenever the application is stable. It is when a block still
   *   waiting for a condition that cannot be read is reported.
   */
  constructor(
    private readonly appRef: ApplicationRef,
    private readonly idle: () => boolean = () => true,
  ) {}

  /**
   * Renders every block that has appeared since the last call, including the
   * ones that rendering uncovers, moves each block whose condition has turned
   * true from its placeholder to its content, and resolves once the
   * application is stable again.
   */
  async render(): Promise<void> {
    for (;;) {
      const blocks = rootViews(this.appRef)
        .flatMap(allDeferBlocksIn)
        .filter(
          (block) =>
            (block.tDetails.hydrateTriggers?.size ?? 0) > 0 && !this.rendered.has(block.lContainer),
        );

      let changed = false;
      const unread: DeferBlockDetails[] = [];
      for (const block of blocks) {
        const condition =
          block.tDetails.placeholderTmplIndex === null ? null : hydrateWhenCondition(block);
        if (condition === false || condition === 'unread') {
          if (!this.waiting.has(block.lContainer)) {
            this.waiting.add(block.lContainer);
            renderDeferBlockPlaceholder(block);
            changed = true;
          }
          if (condition === 'unread') {
            unread.push(block);
          }
          continue;
        }

        this.rendered.add(block.lContainer);
        await renderDeferBlock(block);
        changed = true;
      }
      if (!changed) {
        if (this.idle()) {
          unread.forEach(reportUnread);
        }
        return;
      }

      // Rendering a block marks its view for refresh without scheduling one.
      this.appRef.tick();
      await this.appRef.whenStable();
    }
  }
}

function reportUnread(block: DeferBlockDetails): void {
  if (reported.has(block.tNode)) {
    return;
  }
  reported.add(block.tNode);
  console.warn(
    '[ssr] A @defer block was left as its @placeholder: the server could not read its ' +
      '`hydrate when` condition, and the condition did not change while the page rendered. ' +
      "The block's content is rendered by the browser. In a component of its own, where the " +
      "condition is the template's only binding, the server can read it.",
  );
}
