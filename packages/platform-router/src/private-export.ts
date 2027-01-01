// What the package's other entry points take from this one, and nothing an
// application should use: the names say so, as Angular's own `ɵ` exports do.
// ng-packagr compiles each entry point alone, so `./server` imports these by
// the package's name and not by a path into `shared/`. That is also what keeps
// each token one object for the two of them.
export { INPUT_BINDER as ɵINPUT_BINDER } from './shared/input-binding';
export { NGH as ɵNGH, fragmentLevelOf as ɵfragmentLevelOf } from './shared/protocol';
export { lifetimeOf as ɵlifetimeOf } from './shared/route-cache';
export {
  PLATFORM_SHELL as ɵPLATFORM_SHELL,
  PlatformRouterSlot as ɵPlatformRouterSlot,
  SHELL_PATH as ɵSHELL_PATH,
  SLOT_ELEMENT as ɵSLOT_ELEMENT,
  hydrationIdOf as ɵhydrationIdOf,
} from './shared/shell';
export { fingerprint as ɵfingerprint, skeletonKeyOf as ɵskeletonKeyOf } from './shared/skeleton';
export {
  RESOURCE_TRANSFER as ɵRESOURCE_TRANSFER,
  SENT_RESOURCES as ɵSENT_RESOURCES,
} from './shared/transfer-resources';
