/**
 * PROTOTYPE. Reads the value of a block's `hydrate when` condition on the
 * server, where Angular does not look at it.
 *
 * On the server `ɵɵdeferHydrateWhen(value)` fires the trigger each time the
 * value changes, whatever it is, and keeps the value only as a binding: a slot
 * of the declaring view that nothing names. So the slot has to be found.
 *
 * The one thing of ours that runs at that moment is the `@defer` config: with
 * the trigger about to fire, Angular reads `behavior` from it. That read comes
 * right after the value was written to its slot, with the declaring view as
 * the current one. In a view's first update pass, every binding slot not yet
 * reached still holds `NO_CHANGE`, so the slot that was just written is the
 * last one before the first `NO_CHANGE`.
 *
 * The slot belongs to the template, not to the view, so it is learned once per
 * block and holds for every request after.
 *
 * Where this is wrong: slots for pure functions (a literal array or object, an
 * arrow function) and pure pipes come after the bindings', and are written
 * when the binding that uses them runs. If the condition is the last binding
 * of its template and an earlier binding of the same template filled the first
 * of those slots, there is no `NO_CHANGE` between the two, and the slot found
 * is one of theirs. Nothing in the view says where the bindings end.
 *
 * So a slot is only trusted when that cannot have happened:
 *
 *  - it is the template's first binding slot;
 *  - or a later binding has been written behind it, which makes it a binding's;
 *  - or the template has no pipe, and no slot up to it held an object or a
 *    function when it was found: a pure function returns one.
 *
 * Otherwise the condition is reported as unknown, and the block is rendered
 * as it was before the prototype.
 */

import { ɵDeferBlockBehavior, ɵNO_CHANGE, ɵɵgetCurrentView } from '@angular/core';
import { type DeferBlockDetails, HYDRATE_WHEN } from './defer-blocks';
import { FIRST_LVIEW_PASS, FLAGS, type LView, TVIEW, type TView, isLView } from './views';

interface ConditionSlot {
  slot: number;
  /** Whether nothing a pure function or a pipe leaves behind was in the slots up to it. */
  clean: boolean;
}

/** Where each block's condition is in its declaring view, by the block's `TNode`. */
const slots = new WeakMap<object, ConditionSlot>();
/** Blocks already reported as having a condition that cannot be read. */
const reported = new WeakSet<object>();

function isPipeDef(value: unknown): boolean {
  const def = value as { pure?: unknown; factory?: unknown; name?: unknown } | null;
  return (
    typeof def === 'object' &&
    def !== null &&
    typeof def.pure === 'boolean' &&
    typeof def.name === 'string' &&
    'factory' in def
  );
}

function isPrimitive(value: unknown): boolean {
  return value === null || (typeof value !== 'object' && typeof value !== 'function');
}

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

/**
 * The last block of a template whose `hydrate when` has run. Angular notes the
 * trigger on the block when its instruction first runs, and the instructions
 * run in template order: during a template's first update pass, the last block
 * with the note is the one whose instruction is running.
 */
function lastBlockWithCondition(tView: TView): object | null {
  const data = tView.data as unknown[];
  // A block's details sit in the slot after its node.
  for (let index = tView.bindingStartIndex - 1; index > 0; index--) {
    const details = data[index];
    if (isTDeferDetails(details) && details.hydrateTriggers?.has(HYDRATE_WHEN)) {
      return data[index - 1] as object;
    }
  }
  return null;
}

/** Called while a `hydrate` trigger fires on the server; see the file comment. */
function learnSlot(): void {
  const lView = ɵɵgetCurrentView() as unknown;
  if (!isLView(lView) || ((lView[FLAGS] as number) & FIRST_LVIEW_PASS) === 0) {
    return;
  }

  const tView = lView[TVIEW] as TView;
  const tNode = lastBlockWithCondition(tView);
  if (tNode === null || slots.has(tNode)) {
    return;
  }

  let next = tView.bindingStartIndex;
  while (next < tView.expandoStartIndex && lView[next] !== ɵNO_CHANGE) {
    next++;
  }
  // Nothing written yet: a trigger without a binding, in the creation pass.
  if (next === tView.bindingStartIndex) {
    return;
  }

  const data = tView.data as unknown[];
  const clean =
    !data.slice(0, tView.bindingStartIndex).some(isPipeDef) &&
    lView.slice(tView.bindingStartIndex, next).every(isPrimitive);
  slots.set(tNode, { slot: next - 1, clean });
}

/**
 * The `@defer` config of a streamed render: blocks are rendered by the
 * renderer, and each read of `behavior` is a `hydrate` trigger firing.
 */
export const WATCHING_DEFER_BLOCK_CONFIG: { readonly behavior: ɵDeferBlockBehavior } = {
  get behavior() {
    learnSlot();
    return ɵDeferBlockBehavior.Manual;
  },
};

/** Whether the slot found for a block can only be its condition's; see the file comment. */
function isTrusted(block: DeferBlockDetails, { slot, clean }: ConditionSlot): boolean {
  const tView = block.lView[TVIEW] as TView;
  return (
    clean ||
    slot === tView.bindingStartIndex ||
    (slot + 1 < tView.expandoStartIndex && block.lView[slot + 1] !== ɵNO_CHANGE)
  );
}

/**
 * Whether a block's `hydrate when` condition is true, as of the last change
 * detection pass; null for a block without one, or whose value cannot be told.
 */
export function hydrateWhenCondition(block: DeferBlockDetails): boolean | null {
  if (!block.tDetails.hydrateTriggers?.has(HYDRATE_WHEN)) {
    return null;
  }
  const found = slots.get(block.tNode);
  if (found === undefined) {
    return null;
  }
  if (!isTrusted(block, found)) {
    if (block.tDetails.placeholderTmplIndex !== null && !reported.has(block.tNode)) {
      reported.add(block.tNode);
      console.warn(
        "[ssr] A @defer block's @placeholder is not rendered on the server: the value of its " +
          '`hydrate when` condition cannot be told there. That is so when the condition is the ' +
          'last binding of its template, and the template has a pipe, a literal array or ' +
          'object, or a binding to an object before it. A binding after the block, or a ' +
          'component of its own for the block, makes it readable.',
      );
    }
    return null;
  }
  const value = (block.lView as LView)[found.slot];
  return value === ɵNO_CHANGE ? null : Boolean(value);
}

/** For the prototype's log: the slot found for a block, and whether it is trusted. */
export function describeCondition(
  block: DeferBlockDetails,
): { offset: number; clean: boolean; trusted: boolean } | null {
  const found = slots.get(block.tNode);
  if (found === undefined) {
    return null;
  }
  const tView = block.lView[TVIEW] as TView;
  return {
    offset: found.slot - tView.bindingStartIndex,
    clean: found.clean,
    trusted: isTrusted(block, found),
  };
}
