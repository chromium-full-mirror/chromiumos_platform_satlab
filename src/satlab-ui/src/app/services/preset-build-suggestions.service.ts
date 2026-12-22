import {Injectable} from '@angular/core';
import {getRPCHost} from 'app/utils/misc';
import {Observable, of} from 'rxjs';
import {
  IDriveFile,
  IPresetTestBuildInput,
  IPresetTestBuildResolution,
  IResolvePresetTestBuildsParams,
  trimText,
} from '../models/presets';
import {SatlabRpcServiceClient} from './SatlabrpcServiceClientPb';
import {toDriveFile} from './presets-proto-mapper';
import {deadlineMetadata, SatlabRpcService} from './satlab-rpc.service';
import {
  GetAndroidBuildBranchRequest,
  ListAndroidBranchesRequest,
  ListAndroidBuildsRequest,
  ListAndroidTargetsRequest,
  ListDriveRequest,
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

function normalizeDriveFiles(files: readonly IDriveFile[]): IDriveFile[] {
  const seen = new Set<string>();
  const result: IDriveFile[] = [];
  for (const file of files) {
    const id = trimText(file.id);
    const name = trimText(file.name);
    if (!id || !name || seen.has(id)) {
      continue;
    }
    seen.add(id);
    result.push({id, name});
  }
  return result;
}

function clonePresetTestBuildInput(
  input: IPresetTestBuildInput
): IPresetTestBuildInput {
  if (input.kind === 'android_build') {
    return {
      ...input,
      targets: [...input.targets],
      branchLookupTargets: [...input.branchLookupTargets],
    };
  }
  return {
    ...input,
    pinnedVariants: input.pinnedVariants.map(variant => ({...variant})),
  };
}

function clonePresetTestBuildResolution(
  item: IPresetTestBuildResolution
): IPresetTestBuildResolution {
  return {
    presetId: item.presetId,
    suite: item.suite,
    defaultBuild: {...item.defaultBuild},
    required: item.required,
    allowOverride: item.allowOverride,
    warnings: [...item.warnings],
    input: item.input && clonePresetTestBuildInput(item.input),
    alternativeInputs: item.alternativeInputs?.map(clonePresetTestBuildInput),
  };
}

/**
 * Focused, non-blocking suggestion lookup service for dashboard launch dialogs.
 *
 * Default resolution uses the 60-second ResolvePresetTestBuilds deadline;
 * build suggestions and Drive listings use 15 seconds. Bounded 5-minute
 * TTL caches let repeated dialog opens reuse recent lookups.
 */
@Injectable({
  providedIn: 'root',
})
export class PresetBuildSuggestionsService {
  private readonly client: SatlabRpcServiceClient;
  private readonly branchByBuildCache = new Map<string, ICachedEntry<string>>();
  private readonly branchesCache = new Map<string, ICachedEntry<string[]>>();
  private readonly testTargetsCache = new Map<string, ICachedEntry<string[]>>();
  private readonly buildsCache = new Map<string, ICachedEntry<string[]>>();
  private readonly resolvedTestBuildsCache = new Map<
    string,
    ICachedEntry<IPresetTestBuildResolution[]>
  >();
  private readonly driveFilesCache = new Map<
    string,
    ICachedEntry<IDriveFile[]>
  >();

  constructor(private readonly rpcService: SatlabRpcService) {
    this.client = new SatlabRpcServiceClient(getRPCHost());
  }

  /** Clears all cached lookups. */
  clearCache(): void {
    this.branchByBuildCache.clear();
    this.branchesCache.clear();
    this.testTargetsCache.clear();
    this.buildsCache.clear();
    this.resolvedTestBuildsCache.clear();
    this.driveFilesCache.clear();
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

  /** Lists only targets that hold test suites on the selected branch. */
  listTestTargets(branch: string): Observable<string[]> {
    const normalizedBranch = branch.trim();
    if (!normalizedBranch) {
      return of([]);
    }
    return getCachedObservable({
      cache: this.testTargetsCache,
      key: normalizedBranch,
      loader: () => {
        const req = new ListAndroidTargetsRequest()
          .setBranch(normalizedBranch)
          .setTestSuitesOnly(true);
        return this.client
          .listAndroidTargets(req, deadlineMetadata(SUGGESTIONS_RPC_TIMEOUT_MS))
          .then(resp => dedupePreservingOrder(resp.getTargetsList()));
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

  /**
   * Resolves effective default test builds, requirement state, and picker
   * configuration for presets of an assignment against `params.osBuild`.
   *
   * Responses containing non-blocking warnings and RPC errors are never cached
   * so inline retries re-query the server.
   */
  resolvePresetTestBuilds(
    params: IResolvePresetTestBuildsParams
  ): Observable<IPresetTestBuildResolution[]> {
    const assignmentId = trimText(params.assignmentId);
    if (!assignmentId) {
      return of([]);
    }
    const hasExplicitPresetIds =
      params.presetIds !== undefined && params.presetIds.length > 0;
    const normalizedPresetIds = normalizeUniqueSorted(params.presetIds ?? []);
    if (hasExplicitPresetIds && normalizedPresetIds.length === 0) {
      return of([]);
    }
    const osBuild = trimText(params.osBuild);
    const key = JSON.stringify([assignmentId, osBuild, normalizedPresetIds]);
    return getCachedObservable({
      cache: this.resolvedTestBuildsCache,
      key,
      loader: () =>
        this.rpcService.resolvePresetTestBuilds({
          assignmentId,
          presetIds: normalizedPresetIds,
          osBuild,
        }),
      clone: items => items.map(clonePresetTestBuildResolution),
      shouldCache: items => items.every(item => item.warnings.length === 0),
    });
  }

  /**
   * Lists `.zip` archives in the shared Drive subfolder matching `driveType`
   * (trimmed, case-insensitive, e.g. `"gts"`, `"sts"`). Blank types
   * short-circuit to `[]` without querying the server.
   */
  listDrive(driveType: string): Observable<IDriveFile[]> {
    const normalizedType = trimText(driveType).toLowerCase();
    if (!normalizedType) {
      return of([]);
    }
    return getCachedObservable({
      cache: this.driveFilesCache,
      key: normalizedType,
      loader: () => {
        const req = new ListDriveRequest().setType(normalizedType);
        return this.client
          .listDrive(req, deadlineMetadata(SUGGESTIONS_RPC_TIMEOUT_MS))
          .then(resp =>
            normalizeDriveFiles(resp.getFilesList().map(toDriveFile))
          );
      },
      clone: files => files.map(file => ({...file})),
    });
  }
}
