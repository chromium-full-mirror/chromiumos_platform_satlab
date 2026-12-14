import {Injectable} from '@angular/core';
import {getRPCHost} from 'app/utils/misc';
import {Observable, of} from 'rxjs';
import {SatlabRpcServiceClient} from './SatlabrpcServiceClientPb';
import {deadlineMetadata} from './satlab-rpc.service';
import {
  GetAndroidBuildBranchRequest,
  ListAndroidBranchesRequest,
  ListAndroidBuildsRequest,
} from './satlabrpc_pb';
import {
  evictCacheIfFull,
  getCachedObservable,
  ICachedEntry,
  MAX_SUGGESTIONS_CACHE_ENTRIES,
  SUGGESTIONS_CACHE_TTL_MS,
} from './suggestions-ttl-cache';

export {
  evictCacheIfFull,
  ICachedEntry,
  MAX_SUGGESTIONS_CACHE_ENTRIES,
  SUGGESTIONS_CACHE_TTL_MS,
};

/** Fixed gRPC-Web deadline for non-blocking suggestion lookups. */
export const SUGGESTIONS_RPC_TIMEOUT_MS = 15_000;

/** Maximum recent build suggestions surfaced per query. */
export const MAX_SUGGESTED_BUILDS = 10;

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
    return getCachedObservable({
      cache: this.branchByBuildCache,
      key,
      loader: () => {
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
      clone: branch => branch,
      shouldCache: branch => branch !== '',
    });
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
    return getCachedObservable({
      cache: this.branchesCache,
      key,
      loader: () => {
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
      clone: items => [...items],
    });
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
    return getCachedObservable({
      cache: this.buildsCache,
      key,
      loader: () => {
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
      clone: items => [...items],
    });
  }
}
