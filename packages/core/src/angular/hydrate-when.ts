/**
 * Follows a block's `hydrate when` condition on the server, where Angular does
 * not look at it.
 *
 * On the server `ɵɵdeferHydrateWhen(value)` fires the trigger each time the
 * value changes, whatever it is, and keeps the value only as a binding: a slot
 * of the declaring view that nothing names.
 *
 * The one thing of ours that runs at that moment is the `@defer` config: with
 * the trigger about to fire, Angular reads `behavior` from it. That read comes
 * right after the value was written to its slot, with the declaring view as
 * the current one. It tells two things.
 *
 * 1. Where the value is. In a view's first update pass, every binding slot not
 *    yet reached still holds `NO_CHANGE`, so the slot that was just written is
 *    the last one before the first `NO_CHANGE`. The slot belongs to the
 *    template, so it is found once per block.
 *
 *    That is not always the condition's slot. The slots of pure functions (a
 *    literal array or object) and of pure pipes come after the bindings', and
 *    are written when the binding that uses them runs. If the condition is the
 *    template's last binding and an earlier one has filled the first of those
 *    slots, no `NO_CHANGE` is left between the two, and the slot found is one
 *    of theirs. Nothing in a view says where its bindings end.
 *
 *    So the slot is only read when it can be nothing else (`isExact`):
 *
 *     - it is the only slot written: the condition is the template's only
 *       binding so far, and used no pipe;
 *     - or a later block of the same template has a `hydrate when` of its own,
 *       which is a binding after this one, so a `NO_CHANGE` did follow;
 *     - or the template has no pure pipe and the slot has held a primitive:
 *       what a pure function leaves behind is an array, an object or a function.
 *
 * 2. That a condition changed. After a view's first pass the read happens only
 *    when the value of one of its conditions is a new one. For a block whose
 *    slot is not read, that is what is known, and until it happens its
 *    condition is not known at all. A change counts for that block when no
 *    condition that can be read explains it. Only the last block of a template
 *    can be such a block, so there is one per view at most. If the slot found
 *    for it changed in the same pass, it behaves like the condition and is
 *    believed; if not, the condition is taken to be true now, which is what a
 *    condition that waits for data turns.
 *
 * Nothing else reads the config in an update pass: a trigger without a
 * condition (`hydrate on …`) fires in the creation pass, and on the server
 * Angular drops a trigger that is not a `hydrate` one before it gets that far.
 */

import { ɵDeferBlockBehavior, ɵNO_CHANGE, ɵɵgetCurrentView } from '@angular/core';
import { type DeferBlockDetails, HYDRATE_WHEN } from './defer-blocks';
import {
  CREATION_MODE,
  FIRST_LVIEW_PASS,
  FLAGS,
  type LView,
  TVIEW,
  type TView,
  isLView,
} from './views';

interface Condition {
  /** The slot found for the condition in the declaring view. */
  slot: number;
  /** Whether it can only be the condition's; see `isExact`. */
  exact: boolean;
}

interface ViewConditions {
  /** How many conditions have run in the view's first pass. */
  ran: number;
  /** The value each known slot had when a condition of the view last changed. */
  seen: Map<number, unknown>;
  /**
   * The condition of the view's block that cannot be read, as far as its
   * changes tell; null until it has changed.
   */
  unread: boolean | null;
}

/** Each block's condition, by the block's `TNode`. */
const conditions = new WeakMap<object, Condition>();
/** What is known of the conditions in a view, by `LView`. */
const views = new WeakMap<object, ViewConditions>();

interface TDeferDetails {
  primaryTmplIndex: number;
  hydrateTriggers: Map<number, unknown> | null;
}

function isTDeferDetails(value: unknown): value is TDeferDetails {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as TDeferDetails).primaryTmplIndex === 'number'
  );
}

function isPurePipeDef(value: unknown): boolean {
  const def = value as { pure?: unknown; factory?: unknown; name?: unknown } | null;
  return (
    typeof def === 'object' &&
    def !== null &&
    def.pure === true &&
    typeof def.name === 'string' &&
    'factory' in def
  );
}

function isPrimitive(value: unknown): boolean {
  return value === null || (typeof value !== 'object' && typeof value !== 'function');
}

/**
 * The `TNode`s of a template's blocks whose `hydrate when` has run, in
 * template order, which is the order the conditions run in. Angular notes the
 * trigger on the block when its instruction first runs.
 */
function blocksWithCondition(tView: TView): object[] {
  const data = tView.data as unknown[];
  const blocks: object[] = [];
  // A block's details sit in the slot after its node.
  for (let index = 1; index < tView.bindingStartIndex; index++) {
    const details = data[index];
    if (isTDeferDetails(details) && details.hydrateTriggers?.has(HYDRATE_WHEN)) {
      blocks.push(data[index - 1] as object);
    }
  }
  return blocks;
}

/**
 * The slot the running instruction has just written: the last one before the
 * first `NO_CHANGE`. A `[class]` or `[style]` binding takes two slots and can
 * leave the second unwritten, where the template's data has a number for it:
 * such a slot is passed over.
 */
function lastWrittenSlot(lView: LView, tView: TView): number | null {
  const data = tView.data as unknown[];
  let end = tView.bindingStartIndex;
  while (
    end < tView.expandoStartIndex &&
    (lView[end] !== ɵNO_CHANGE || typeof data[end] === 'number')
  ) {
    end++;
  }
  let slot = end - 1;
  while (slot >= tView.bindingStartIndex && lView[slot] === ɵNO_CHANGE) {
    slot--;
  }
  return slot < tView.bindingStartIndex ? null : slot;
}

function writtenSlots(lView: LView, tView: TView): number {
  let count = 0;
  for (let index = tView.bindingStartIndex; index < tView.expandoStartIndex; index++) {
    if (lView[index] !== ɵNO_CHANGE) {
      count++;
    }
  }
  return count;
}

/** Whether the slot found for a block can only be its condition's; see the file comment. */
function isExact(
  lView: LView,
  tView: TView,
  tNode: object,
  condition: Condition,
  blocks: object[],
): boolean {
  if (condition.exact) {
    return true;
  }
  const data = tView.data as unknown[];
  const value = lView[condition.slot];
  condition.exact =
    blocks.indexOf(tNode) < blocks.length - 1 ||
    (value !== ɵNO_CHANGE &&
      isPrimitive(value) &&
      !data.slice(0, tView.bindingStartIndex).some(isPurePipeDef));
  return condition.exact;
}

function remember(lView: LView, state: ViewConditions, blocks: object[]): void {
  for (const tNode of blocks) {
    const condition = conditions.get(tNode);
    if (condition !== undefined) {
      state.seen.set(condition.slot, lView[condition.slot]);
    }
  }
}

/** Called while a `hydrate` trigger fires on the server; see the file comment. */
function onTrigger(): void {
  const lView = ɵɵgetCurrentView() as unknown;
  // In the creation pass it is a trigger without a condition.
  if (!isLView(lView) || ((lView[FLAGS] as number) & CREATION_MODE) !== 0) {
    return;
  }
  const tView = lView[TVIEW] as TView;
  const blocks = blocksWithCondition(tView);

  let state = views.get(lView);
  if (state === undefined) {
    state = { ran: 0, seen: new Map(), unread: null };
    views.set(lView, state);
  }
  const known = state;

  if (((lView[FLAGS] as number) & FIRST_LVIEW_PASS) !== 0) {
    // Every condition runs once in the first pass, in order.
    const tNode = blocks[known.ran++];
    const slot = lastWrittenSlot(lView, tView);
    if (tNode !== undefined && slot !== null && !conditions.has(tNode)) {
      conditions.set(tNode, { slot, exact: writtenSlots(lView, tView) === 1 });
    }
  } else {
    const explained = blocks.some((tNode) => {
      const condition = conditions.get(tNode);
      return (
        condition !== undefined &&
        isExact(lView, tView, tNode, condition, blocks) &&
        !Object.is(lView[condition.slot], known.seen.get(condition.slot))
      );
    });
    if (!explained) {
      // It is the last block's, the only one that can be unreadable.
      const last = blocks.at(-1);
      const found = last === undefined ? undefined : conditions.get(last);
      known.unread =
        found === undefined || Object.is(lView[found.slot], known.seen.get(found.slot))
          ? true
          : Boolean(lView[found.slot]);
    }
  }
  remember(lView, known, blocks);
}

/**
 * The `@defer` config of a streamed render: blocks are rendered by the
 * renderer, and each read of `behavior` is a trigger firing.
 */
export const WATCHING_DEFER_BLOCK_CONFIG: { readonly behavior: ɵDeferBlockBehavior } = {
  get behavior() {
    onTrigger();
    return ɵDeferBlockBehavior.Manual;
  },
};

/**
 * What a block's `hydrate when` condition is, as of the last change detection
 * pass. Where its value cannot be read, it is `'unread'` until it has changed.
 * Null for a block without one.
 */
export function hydrateWhenCondition(block: DeferBlockDetails): boolean | 'unread' | null {
  if (!block.tDetails.hydrateTriggers?.has(HYDRATE_WHEN)) {
    return null;
  }
  const lView = block.lView;
  const tView = lView[TVIEW] as TView;
  const condition = conditions.get(block.tNode);
  if (
    condition !== undefined &&
    isExact(lView, tView, block.tNode, condition, blocksWithCondition(tView))
  ) {
    const value = lView[condition.slot];
    return value === ɵNO_CHANGE ? 'unread' : Boolean(value);
  }
  return views.get(lView)?.unread ?? 'unread';
}
