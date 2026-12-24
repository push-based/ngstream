/**
 * Angular's registry of `@defer` blocks that are still server markup: where a
 * hydrate trigger looks its block up.
 */

import { ɵDEHYDRATED_BLOCK_REGISTRY, ɵwithIncrementalHydration } from '@angular/core';
import type { SerializedView } from './hydration-data';
import { NGH } from './hydration-data';
import { DEHYDRATED_VIEWS, type LContainer, type LView } from './views';

/** What Angular's registry keeps for a block that is still server markup. */
export interface DehydratedBlock {
  lContainer: LContainer;
  /** The view that declares the block, and the block's node in it. */
  lView?: LView;
  tNode?: { index: number };
}

/** In a block's `LDeferBlockDetails`: the state the server rendered the block in. */
const SSR_BLOCK_STATE = 7;

/**
 * PROTOTYPE. Tells a block Angular has already created which state its server
 * markup is in now.
 *
 * Angular reads that state from the block's serialized view once, when it
 * creates the block, and goes by it later: it does not render a `@loading`
 * over markup the server rendered as content. A block created while its
 * markup was the placeholder would show its `@loading` next to the content a
 * chunk has brought since.
 */
export function noteServerState(block: DehydratedBlock, view: SerializedView): void {
  const details = block.tNode === undefined ? undefined : block.lView?.[block.tNode.index + 1];
  const state = view[NGH.blockState];
  if (Array.isArray(details) && typeof state === 'number') {
    details[SSR_BLOCK_STATE] = state;
  }
}

export interface DehydratedContainerView {
  data: SerializedView;
  firstChild: Node | null;
}

/** The parts of Angular's `DehydratedBlockRegistry` that `StreamHydrationClient` wraps. */
export interface BlockRegistry {
  add(blockId: string, info: DehydratedBlock): void;
  get(blockId: string): DehydratedBlock | null;
  cleanup(blockIds: string[]): void;
  hydrating: Map<string, unknown>;
}

/** The views of a block that are still server markup. */
export function asDehydratedViews(block: DehydratedBlock): DehydratedContainerView[] {
  const views = block.lContainer[DEHYDRATED_VIEWS];
  return Array.isArray(views) ? views : [];
}

/**
 * Angular's own factory for the dehydrated block registry. The token is public
 * enough to override but the factory behind it is not exported, so it is read
 * back out of the providers that install it.
 */
export function findRegistryFactory(): (() => unknown) | null {
  const queue: unknown[] = [ɵwithIncrementalHydration()];
  while (queue.length > 0) {
    const candidate = queue.pop();
    if (Array.isArray(candidate)) {
      queue.push(...candidate);
    } else if (
      (candidate as { provide?: unknown } | null)?.provide === ɵDEHYDRATED_BLOCK_REGISTRY
    ) {
      // A factory from Angular 22, a class before; both run in an injection context here.
      const provider = candidate as { useFactory?: () => unknown; useClass?: new () => unknown };
      if (provider.useFactory !== undefined) {
        return provider.useFactory;
      }
      const RegistryClass = provider.useClass;
      return RegistryClass === undefined ? null : () => new RegistryClass();
    }
  }

  return null;
}
