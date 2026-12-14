import {
  catchError,
  defer,
  from,
  map,
  Observable,
  shareReplay,
  tap,
  throwError,
} from 'rxjs';

/** Time-to-live for cached suggestion responses. */
export const SUGGESTIONS_CACHE_TTL_MS = 5 * 60 * 1000;

/** Maximum cached entries per lookup map. */
export const MAX_SUGGESTIONS_CACHE_ENTRIES = 128;

export interface ICachedEntry<T> {
  readonly expiresAt: number;
  readonly observable$: Observable<T>;
}

export interface IGetCachedOptions<T> {
  readonly cache: Map<string, ICachedEntry<T>>;
  readonly key: string;
  readonly loader: () => Promise<T>;
  readonly clone: (value: T) => T;
  /** Predicate deciding whether a resolved value stays cached; defaults to true. */
  readonly shouldCache?: (value: T) => boolean;
  readonly ttlMs?: number;
  readonly maxEntries?: number;
}

/**
 * Evicts expired entries first, then the oldest entry if the map is still full.
 */
export function evictCacheIfFull<T>(
  cache: Map<string, ICachedEntry<T>>,
  now: number,
  maxEntries: number
): void {
  if (maxEntries > 0 && cache.size < maxEntries) {
    return;
  }
  for (const [key, entry] of cache.entries()) {
    if (entry.expiresAt <= now) {
      cache.delete(key);
    }
  }
  while (cache.size >= maxEntries && cache.size > 0) {
    const oldestKey = cache.keys().next().value as string;
    cache.delete(oldestKey);
  }
}

/**
 * Returns a cached `Observable` backed by a bounded TTL map, sharing in-flight
 * requests via `shareReplay(1)`, cloning emitted values, and evicting entries
 * that fail or fail `shouldCache`.
 */
export function getCachedObservable<T>(
  opts: IGetCachedOptions<T>
): Observable<T> {
  const {
    cache,
    key,
    loader,
    clone,
    shouldCache = () => true,
    ttlMs = SUGGESTIONS_CACHE_TTL_MS,
    maxEntries = MAX_SUGGESTIONS_CACHE_ENTRIES,
  } = opts;
  const now = Date.now();
  const existing = cache.get(key);
  if (existing && existing.expiresAt > now) {
    return existing.observable$.pipe(map(clone));
  }
  if (existing) {
    cache.delete(key);
  }

  evictCacheIfFull(cache, now, maxEntries);

  const observable$ = defer(() => from(loader())).pipe(
    tap(value => {
      if (!shouldCache(value) && cache.get(key)?.observable$ === observable$) {
        cache.delete(key);
      }
    }),
    catchError(err => {
      if (cache.get(key)?.observable$ === observable$) {
        cache.delete(key);
      }
      return throwError(() => err);
    }),
    shareReplay({bufferSize: 1, refCount: false})
  );

  cache.set(key, {
    expiresAt: now + ttlMs,
    observable$,
  });
  return observable$.pipe(map(clone));
}
