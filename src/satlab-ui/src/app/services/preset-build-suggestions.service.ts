import {Injectable} from '@angular/core';
import {getRPCHost} from 'app/utils/misc';
import {
  catchError,
  defer,
  from,
  map,
  Observable,
  of,
  shareReplay,
  tap,
  throwError,
} from 'rxjs';
import {SatlabRpcServiceClient} from './SatlabrpcServiceClientPb';
import {deadlineMetadata} from './satlab-rpc.service';
import {
  GetAndroidBuildBranchRequest,
  ListAndroidBranchesRequest,
  ListAndroidBuildsRequest,
} from './satlabrpc_pb';

/** Fixed gRPC-Web deadline for non-blocking build suggestion lookups. */
export const SUGGESTIONS_RPC_TIMEOUT_MS = 15_000;

/** Time-to-live for cached branch and build suggestion responses. */
export const SUGGESTIONS_CACHE_TTL_MS = 5 * 60 * 1000;

/** Maximum cached entries per lookup map. */
export const MAX_SUGGESTIONS_CACHE_ENTRIES = 128;

/** Maximum recent build suggestions surfaced per query. */
export const MAX_SUGGESTED_BUILDS = 10;

interface ICachedEntry<T> {
  readonly expiresAt: number;
  readonly observable$: Observable<T>;
}

/**
 * Returns trimmed, non-empty, unique values sorted lexicographically.
 */
export function normalizeUniqueSorted(values: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const raw of values) {
    const trimmed = raw.trim();
    if (trimmed) {
      unique.add(trimmed);
    }
  }
  return Array.from(unique).sort();
}

/**
 * Returns trimmed, non-empty, unique values preserving first-seen order,
 * optionally capped to `limit` items.
 */
export function dedupePreservingOrder(
  values: readonly string[],
  limit?: number
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
    if (limit !== undefined && result.length >= limit) {
      break;
    }
  }
  return result;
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
 * Focused, non-blocking suggestion lookup service for dashboard launch dialogs.
 *
 * Wraps `GetAndroidBuildBranch`, `ListAndroidBranches`, and `ListAndroidBuilds`
 * with fixed 15-second gRPC-Web deadlines and bounded 5-minute TTL caches so
 * slow upstream Android Build API calls never hang dialog interactions and
 * repeated dialog opens reuse recent lookups.
 */
@Injectable({
  providedIn: 'root',
})
export class PresetBuildSuggestionsService {
  private readonly client: SatlabRpcServiceClient;
  private readonly branchByBuildCache = new Map<string, ICachedEntry<string>>();
  private readonly branchesCache = new Map<string, ICachedEntry<string[]>>();
  private readonly buildsCache = new Map<string, ICachedEntry<string[]>>();

  constructor() {
    this.client = new SatlabRpcServiceClient(getRPCHost());
  }

  /** Clears all cached branch and build suggestion lookups. */
  clearCache(): void {
    this.branchByBuildCache.clear();
    this.branchesCache.clear();
    this.buildsCache.clear();
  }

  /**
   * Resolves the Android Build branch for `buildId` (with optional `target`
   * hint for direct O(1) lookup). Empty responses and errors are never cached.
   */
  getAndroidBuildBranch(buildId: string, target = ''): Observable<string> {
    const normalizedBuildId = buildId.trim();
    if (!normalizedBuildId) {
      return of('');
    }
    const normalizedTarget = target.trim();
    const key = JSON.stringify([normalizedBuildId, normalizedTarget]);
    return this.getCached(
      this.branchByBuildCache,
      key,
      () => {
        const req = new GetAndroidBuildBranchRequest()
          .setBuildId(normalizedBuildId)
          .setTarget(normalizedTarget);
        return this.client
          .getAndroidBuildBranch(
            req,
            deadlineMetadata(SUGGESTIONS_RPC_TIMEOUT_MS)
          )
          .then(resp => resp.getBranch().trim());
      },
      branch => branch,
      branch => branch !== ''
    );
  }

  /**
   * Lists Android branches matching `targets` (typically `[model, board]`).
   */
  listBranches(targets: readonly string[]): Observable<string[]> {
    const normalizedTargets = normalizeUniqueSorted(targets);
    if (normalizedTargets.length === 0) {
      return of([]);
    }
    const key = JSON.stringify(normalizedTargets);
    return this.getCached(
      this.branchesCache,
      key,
      () => {
        const req = new ListAndroidBranchesRequest().setTargetsList(
          normalizedTargets
        );
        return this.client
          .listAndroidBranches(
            req,
            deadlineMetadata(SUGGESTIONS_RPC_TIMEOUT_MS)
          )
          .then(resp => dedupePreservingOrder(resp.getBranchesList()));
      },
      items => [...items],
      () => true
    );
  }

  /**
   * Lists up to 10 recent Android builds for `board`, `branch`, and `targets`.
   */
  listBuilds(
    board: string,
    branch: string,
    targets: readonly string[]
  ): Observable<string[]> {
    const normalizedBoard = board.trim();
    const normalizedBranch = branch.trim();
    const normalizedTargets = normalizeUniqueSorted(targets);
    if (
      !normalizedBoard ||
      !normalizedBranch ||
      normalizedTargets.length === 0
    ) {
      return of([]);
    }
    const key = JSON.stringify([
      normalizedBoard,
      normalizedBranch,
      normalizedTargets,
    ]);
    return this.getCached(
      this.buildsCache,
      key,
      () => {
        const req = new ListAndroidBuildsRequest()
          .setBoard(normalizedBoard)
          .setBranch(normalizedBranch)
          .setTargetsList(normalizedTargets);
        return this.client
          .listAndroidBuilds(req, deadlineMetadata(SUGGESTIONS_RPC_TIMEOUT_MS))
          .then(resp =>
            dedupePreservingOrder(resp.getBuildsList(), MAX_SUGGESTED_BUILDS)
          );
      },
      items => [...items],
      () => true
    );
  }

  private getCached<T>(
    cache: Map<string, ICachedEntry<T>>,
    key: string,
    loader: () => Promise<T>,
    clone: (value: T) => T,
    shouldCache: (value: T) => boolean
  ): Observable<T> {
    const now = Date.now();
    const existing = cache.get(key);
    if (existing && existing.expiresAt > now) {
      return existing.observable$.pipe(map(clone));
    }
    if (existing) {
      cache.delete(key);
    }

    evictCacheIfFull(cache, now, MAX_SUGGESTIONS_CACHE_ENTRIES);

    const observable$ = defer(() => from(loader())).pipe(
      tap(value => {
        if (
          !shouldCache(value) &&
          cache.get(key)?.observable$ === observable$
        ) {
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
      expiresAt: now + SUGGESTIONS_CACHE_TTL_MS,
      observable$,
    });
    return observable$.pipe(map(clone));
  }
}
