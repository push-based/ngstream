/** An answer of the fragment handler, as it is kept. */
export interface KeptFragment {
  /** The response's `Content-Type`. */
  type: string;
  /** The response's body: one JSON value, or one on each line. */
  body: string;
  /** When its render ended, in milliseconds since the epoch. */
  at: number;
  /** When it is no longer sent, in milliseconds since the epoch. */
  until: number;
}

/**
 * Where the fragment handler keeps its answers for the routes with
 * `routeCache()`. The default is this process's memory
 * (`createFragmentStore()`); anything with these two functions can stand in,
 * such as a store that several processes share.
 *
 * A key names one answer of one build for one host and URL. It is text, with
 * line breaks in it.
 */
export interface FragmentStore {
  /** The answer kept under `key`, if there is one. One that is past its time may be given too. */
  get(key: string): KeptFragment | undefined | Promise<KeptFragment | undefined>;
  /** Keeps `kept` under `key`, in place of what was there. */
  set(key: string, kept: KeptFragment): void | Promise<void>;
}

export interface FragmentStoreOptions {
  /**
   * How many answers are kept. When there is one more, the one that was not
   * sent for the longest time goes. Default: 500.
   */
  maxEntries?: number;
}

/** Counted since the store was made. */
export interface FragmentStoreStats {
  /** Requests answered with what was kept: no render. */
  sent: number;
  /** Requests the store had nothing for, or nothing that was still good. */
  missed: number;
  /** Answers in the store now, those past their time included until they are asked for. */
  entries: number;
}

/** A `FragmentStore` in this process's memory. */
export interface MemoryFragmentStore extends FragmentStore {
  get(key: string): KeptFragment | undefined;
  set(key: string, kept: KeptFragment): void;
  /** What it did so far. */
  stats(): FragmentStoreStats;
  /** Forgets every answer, so that each is rendered again the next time. */
  clear(): void;
}

/**
 * A store in this process's memory: what `createPlatformRouterHandler()` keeps
 * its answers in when it is given no other. Make one yourself to read its
 * `stats()`, to `clear()` it, or to say how much it may hold.
 *
 * It belongs to one process. On a server with several, or on a platform that
 * starts one for a short while, each has its own, and each renders a page
 * once.
 */
export function createFragmentStore(options: FragmentStoreOptions = {}): MemoryFragmentStore {
  const maxEntries = Math.max(1, options.maxEntries ?? 500);
  const kept = new Map<string, KeptFragment>();
  let sent = 0;
  let missed = 0;

  return {
    get(key) {
      const entry = kept.get(key);
      if (entry === undefined || entry.until <= Date.now()) {
        kept.delete(key);
        missed++;
        return undefined;
      }
      // To the end: a `Map` keeps the order things were put in.
      kept.delete(key);
      kept.set(key, entry);
      sent++;
      return entry;
    },
    set(key, entry) {
      kept.delete(key);
      kept.set(key, entry);
      for (const oldest of kept.keys()) {
        if (kept.size <= maxEntries) {
          break;
        }
        kept.delete(oldest);
      }
    },
    stats: () => ({ sent, missed, entries: kept.size }),
    clear: () => kept.clear(),
  };
}
