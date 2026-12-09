import {Injectable} from '@angular/core';
import {defer, from, Observable, Subscriber, Subscription} from 'rxjs';
import {IDut} from '../models/dut';
import {
  extractPresetErrorMessage,
  IDevicePresetsResponse,
  IDutLaunchProgress,
  ILaunchAssignmentPresetsParams,
  ILaunchAssignmentPresetsResult,
  ILaunchPresetParams,
  ILaunchPresetResult,
  isSupplementalConfirmationError,
} from '../models/presets';
import {SatlabRpcService} from './satlab-rpc.service';

/**
 * Dashboard service wrapping preset assignment queries, preset launches, and
 * device/pool resolution for the Satlab Test Execution Dashboard.
 */
@Injectable({
  providedIn: 'root',
})
export class PresetsDashboardService {
  constructor(private readonly rpcService: SatlabRpcService) {}

  getDevicePresets(forceRefresh = false): Observable<IDevicePresetsResponse> {
    return defer(() => from(this.rpcService.getDevicePresets(forceRefresh)));
  }

  launchPreset(params: ILaunchPresetParams): Observable<ILaunchPresetResult> {
    return defer(() => from(this.rpcService.launchPreset(params)));
  }

  /**
   * Launches one preset sequentially across `dutHostnames` (one RPC per DUT),
   * emitting full per-DUT progress snapshots. Continues after ordinary DUT
   * failures and stops immediately on supplemental-confirmation errors.
   */
  launchPresetSequentially(
    params: Omit<ILaunchPresetParams, 'dutHostname'>,
    dutHostnames: readonly string[]
  ): Observable<readonly IDutLaunchProgress[]> {
    return new Observable<readonly IDutLaunchProgress[]>(observer => {
      const rows: IDutLaunchProgress[] = dutHostnames.map(dutHostname => ({
        dutHostname,
        state: 'pending',
      }));
      observer.next([...rows]);
      if (rows.length === 0) {
        observer.complete();
        return undefined;
      }
      return this.driveSequentialLaunches(observer, params, rows);
    });
  }

  private driveSequentialLaunches(
    observer: Subscriber<readonly IDutLaunchProgress[]>,
    params: Omit<ILaunchPresetParams, 'dutHostname'>,
    rows: IDutLaunchProgress[]
  ): () => void {
    let activeSub: Subscription | null = null;
    let cancelled = false;
    const runStep = (index: number): void => {
      if (cancelled || index >= rows.length) {
        observer.complete();
        return;
      }
      const dutHostname = rows[index].dutHostname;
      rows[index] = {dutHostname, state: 'launching'};
      observer.next([...rows]);
      if (cancelled || observer.closed) {
        return;
      }
      let stepDone = false;
      const sub = this.launchPreset({...params, dutHostname}).subscribe({
        next: result => {
          stepDone = true;
          activeSub = null;
          rows[index] = {dutHostname, state: 'launched', result};
          observer.next([...rows]);
          runStep(index + 1);
        },
        error: err => {
          stepDone = true;
          activeSub = null;
          const failed = toFailedProgress(dutHostname, err);
          rows[index] = failed;
          observer.next([...rows]);
          if (failed.supplementalRequired) {
            observer.complete();
            return;
          }
          runStep(index + 1);
        },
      });
      if (!stepDone && !sub.closed) {
        activeSub = sub;
        if (cancelled) {
          sub.unsubscribe();
        }
      }
    };

    if (!observer.closed) {
      runStep(0);
    }
    return () => {
      cancelled = true;
      activeSub?.unsubscribe();
    };
  }

  launchAssignmentPresets(
    params: ILaunchAssignmentPresetsParams
  ): Observable<ILaunchAssignmentPresetsResult> {
    return defer(() => from(this.rpcService.launchAssignmentPresets(params)));
  }

  listEnrolledDuts(): Observable<IDut[]> {
    return defer(() => from(this.rpcService.listEnrolledDUTs()));
  }

  /**
   * Returns enrolled DUTs matching the assignment's board and model, sorted by
   * hostname.
   */
  getDutsForDevice(
    duts: readonly IDut[],
    board: string,
    model: string
  ): IDut[] {
    const targetBoard = (board ?? '').trim().toLowerCase();
    const targetModel = (model ?? '').trim().toLowerCase();
    return duts
      .filter(
        dut =>
          Boolean(dut.hostname) &&
          (dut.board ?? '').trim().toLowerCase() === targetBoard &&
          (dut.model ?? '').trim().toLowerCase() === targetModel
      )
      .sort((a, b) => a.hostname.localeCompare(b.hostname));
  }

  /**
   * Returns distinct sorted pool names attached to DUTs of the given device.
   */
  getPoolsForDevice(
    duts: readonly IDut[],
    board: string,
    model: string
  ): string[] {
    const poolSet = new Set<string>();
    for (const dut of this.getDutsForDevice(duts, board, model)) {
      for (const pool of dut.pools ?? []) {
        const trimmed = pool.trim();
        if (trimmed) {
          poolSet.add(trimmed);
        }
      }
    }
    return Array.from(poolSet).sort((a, b) => a.localeCompare(b));
  }
}

function toFailedProgress(
  dutHostname: string,
  err: unknown
): IDutLaunchProgress {
  const supplementalRequired = isSupplementalConfirmationError(err);
  return {
    dutHostname,
    state: 'failed',
    error: extractPresetErrorMessage(err, 'Failed to launch preset.'),
    ...(supplementalRequired ? {supplementalRequired: true} : {}),
  };
}
