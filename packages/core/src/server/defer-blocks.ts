import { type ApplicationRef, type Provider, ɵDEFER_BLOCK_CONFIG } from '@angular/core';
import {
  type DeferBlockDetails,
  allDeferBlocksIn,
  renderDeferBlock,
  renderDeferBlockPlaceholder,
} from '../angular/defer-blocks';
import {
  WATCHING_DEFER_BLOCK_CONFIG,
  describeCondition,
  hydrateWhenCondition,
} from '../angular/hydrate-when';
import { rootViews } from '../angular/views';

/**
 * Stops `@defer` blocks from rendering on their own, so `ServerDeferBlocks`
 * can do it.
 */
export const MANUAL_DEFER_BLOCKS: Provider = {
  provide: ɵDEFER_BLOCK_CONFIG,
  useValue: WATCHING_DEFER_BLOCK_CONFIG,
};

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
 * PROTOTYPE: a block with a `@placeholder` and a `hydrate when` condition that
 * is false is rendered as its placeholder, and as its content once the
 * condition is true. Angular itself renders the content at once, whatever the
 * condition says. A block without a placeholder, with another trigger, or
 * whose condition cannot be read (see `hydrate-when.ts`) is rendered as before.
 */
export class ServerDeferBlocks {
  /** Blocks whose content has been rendered. */
  private readonly rendered = new WeakSet<object>();
  /** Blocks showing their placeholder, waiting for their condition. */
  private readonly waiting = new WeakSet<object>();

  constructor(private readonly appRef: ApplicationRef) {}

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
      for (const block of blocks) {
        if (this.waitsForCondition(block)) {
          if (!this.waiting.has(block.lContainer)) {
            this.waiting.add(block.lContainer);
            renderDeferBlockPlaceholder(block);
            changed = true;
            debug('placeholder', block);
          }
          continue;
        }

        this.rendered.add(block.lContainer);
        debug(this.waiting.has(block.lContainer) ? 'placeholder -> content' : 'content', block);
        await renderDeferBlock(block);
        changed = true;
      }
      if (!changed) {
        return;
      }

      // Rendering a block marks its view for refresh without scheduling one.
      this.appRef.tick();
      await this.appRef.whenStable();
    }
  }

  /** Whether a block is to show its placeholder for now. */
  private waitsForCondition(block: DeferBlockDetails): boolean {
    return block.tDetails.placeholderTmplIndex !== null && hydrateWhenCondition(block) === false;
  }
}

/** The prototype's log, on when `globalThis.NGSTREAM_DEBUG` is set. */
function debug(what: string, block: DeferBlockDetails): void {
  if ((globalThis as { NGSTREAM_DEBUG?: boolean }).NGSTREAM_DEBUG) {
    console.log(
      `[ngstream] @defer ${what}`,
      JSON.stringify({
        condition: hydrateWhenCondition(block),
        placeholder: block.tDetails.placeholderTmplIndex !== null,
        ...describeCondition(block),
      }),
    );
  }
}
