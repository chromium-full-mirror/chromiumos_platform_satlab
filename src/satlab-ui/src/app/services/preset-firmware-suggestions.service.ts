import {Injectable} from '@angular/core';
import {getRPCHost} from 'app/utils/misc';
import {Observable, of} from 'rxjs';
import {BARE_FIRMWARE_VERSION_RE} from '../models/presets';
import {SatlabRpcServiceClient} from './SatlabrpcServiceClientPb';
import {dedupePreservingOrder} from './preset-build-suggestions.service';
import {deadlineMetadata} from './satlab-rpc.service';
import {
  BuildItem,
  ListBuildVersionsRequest,
  ListMilestonesRequest,
} from './satlabrpc_pb';
import {getCachedObservable, ICachedEntry} from './suggestions-ttl-cache';

const FIRMWARE_FILTER_TYPE = 'all';
const MILESTONE_RE = /^\d+$/;
const MAX_INT32 = 2_147_483_647;

/**
 * Per-RPC gRPC-Web deadline for firmware milestone/version lookups.
 * `ListMilestones(all)` and large milestones (e.g. `brya` M100) do two GCS
 * scans plus paged Moblab `ListBuilds` calls (~10s live), so 30s leaves ample
 * headroom while still bounding hung RPCs.
 */
export const FIRMWARE_SUGGESTIONS_RPC_TIMEOUT_MS = 30_000;

/**
 * Returns trimmed, unique milestone numbers matching `^\d+$` (within int32
 * range) while preserving server order.
 */
export function normalizeFirmwareMilestones(
  values: readonly string[]
): string[] {
  return dedupePreservingOrder(values).filter(
    v => MILESTONE_RE.test(v) && Number(v) <= MAX_INT32
  );
}

/**
 * Returns trimmed, unique bare firmware versions (`^\d+\.\d+\.\d+$`) while
 * preserving server order.
 */
export function normalizeFirmwareVersions(values: readonly string[]): string[] {
  return dedupePreservingOrder(values).filter(v =>
    BARE_FIRMWARE_VERSION_RE.test(v)
  );
}

/**
 * Focused, non-blocking firmware suggestion lookup service for LabQual launch
 * dialogs.
 *
 * Calls `ListMilestones` and `ListBuildVersions` directly with
 * `filter_type='all'` (matching native Android LabQual so firmware, release,
 * and partner-bucket release/local staged builds are included), a fixed
 * 30-second gRPC-Web deadline, and bounded 5-minute TTL caches. Only passing
 * builds (`BUILD_STATUS_PASS`) are suggested; users can still enter any version
 * manually. Empty lists are cached; RPC errors are never cached.
 */
@Injectable({
  providedIn: 'root',
})
export class PresetFirmwareSuggestionsService {
  private readonly client: SatlabRpcServiceClient;
  private readonly milestonesCache = new Map<string, ICachedEntry<string[]>>();
  private readonly versionsCache = new Map<string, ICachedEntry<string[]>>();

  constructor() {
    this.client = new SatlabRpcServiceClient(getRPCHost());
  }

  /** Clears all cached firmware milestone and version lookups. */
  clearCache(): void {
    this.milestonesCache.clear();
    this.versionsCache.clear();
  }

  /**
   * Lists recent firmware milestones for `(board, model)`, keeping only numeric
   * milestones in server order.
   */
  listFirmwareMilestones(board: string, model: string): Observable<string[]> {
    const normalizedBoard = board.trim();
    const normalizedModel = model.trim();
    if (!normalizedBoard || !normalizedModel) {
      return of([]);
    }
    const key = JSON.stringify([normalizedBoard, normalizedModel]);
    return getCachedObservable({
      cache: this.milestonesCache,
      key,
      loader: () => {
        const req = new ListMilestonesRequest()
          .setBoard(normalizedBoard)
          .setModel(normalizedModel)
          .setFilterType(FIRMWARE_FILTER_TYPE);
        return this.client
          .listMilestones(
            req,
            deadlineMetadata(FIRMWARE_SUGGESTIONS_RPC_TIMEOUT_MS)
          )
          .then(resp =>
            normalizeFirmwareMilestones(
              resp.getMilestonesList().map(item => item.getValue())
            )
          );
      },
      clone: items => [...items],
    });
  }

  /**
   * Lists passing firmware versions (`BUILD_STATUS_PASS`) for
   * `(board, model, milestone)`, keeping only bare `major.minor.patch`
   * versions in server order.
   */
  listFirmwareVersions(
    board: string,
    model: string,
    milestone: string
  ): Observable<string[]> {
    const normalizedBoard = board.trim();
    const normalizedModel = model.trim();
    const normalizedMilestone = milestone.trim();
    if (
      !normalizedBoard ||
      !normalizedModel ||
      !MILESTONE_RE.test(normalizedMilestone)
    ) {
      return of([]);
    }
    const milestoneNum = Number(normalizedMilestone);
    if (milestoneNum > MAX_INT32) {
      return of([]);
    }
    const key = JSON.stringify([
      normalizedBoard,
      normalizedModel,
      normalizedMilestone,
    ]);
    return getCachedObservable({
      cache: this.versionsCache,
      key,
      loader: () => {
        const req = new ListBuildVersionsRequest()
          .setBoard(normalizedBoard)
          .setModel(normalizedModel)
          .setMilestone(milestoneNum)
          .setFilterType(FIRMWARE_FILTER_TYPE);
        return this.client
          .listBuildVersions(
            req,
            deadlineMetadata(FIRMWARE_SUGGESTIONS_RPC_TIMEOUT_MS)
          )
          .then(resp =>
            normalizeFirmwareVersions(
              resp
                .getBuildVersionsList()
                .filter(
                  item =>
                    item.getStatus() === BuildItem.BuildStatus.BUILD_STATUS_PASS
                )
                .map(item => item.getValue())
            )
          );
      },
      clone: items => [...items],
    });
  }
}
