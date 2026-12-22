import {DestroyRef, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {
  catchError,
  defer,
  EMPTY,
  finalize,
  map,
  Observable,
  of,
  Subject,
  switchMap,
  tap,
  timer,
} from 'rxjs';
import {
  IDriveFile,
  IPresetTestBuildResolution,
  trimText,
} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {TEST_BUILD_DEBOUNCE_MS} from './test-build-helpers';

export interface ITestBuildResolveQuery {
  readonly assignmentId: string;
  readonly presetId: string;
  readonly osBuild: string;
}

export interface ITestBuildControllerState {
  readonly enabled: boolean;
  readonly loading: boolean;
  readonly error: boolean;
  readonly resolution: IPresetTestBuildResolution | null;
  readonly driveType: string;
  readonly driveFiles: readonly IDriveFile[];
  readonly loadingDrive: boolean;
  readonly driveError: boolean;
}

export const INITIAL_TEST_BUILD_STATE: ITestBuildControllerState = {
  enabled: false,
  loading: false,
  error: false,
  resolution: null,
  driveType: '',
  driveFiles: [],
  loadingDrive: false,
  driveError: false,
};

interface IResolveRequest {
  readonly assignmentId: string;
  readonly presetId: string;
  readonly osBuild: string;
  readonly immediate: boolean;
}

/**
 * Owns the reactive `ResolvePresetTestBuilds` and `ListDrive` state machine for
 * one `TestBuildFieldComponent` instance.
 *
 * Initial loads, preset switches, and explicit retries execute immediately
 * (0ms); subsequent `osBuild` edits debounce by `debounceMs` (default 300ms).
 * Stale RPCs are cancelled via `switchMap`, and user input is never modified.
 */
export class TestBuildController {
  readonly state = signal<ITestBuildControllerState>(INITIAL_TEST_BUILD_STATE);

  private readonly resolveRequests$ = new Subject<IResolveRequest | null>();
  private readonly driveRequests$ = new Subject<string | null>();
  private currentAssignmentId = '';
  private currentPresetId = '';
  private currentOsBuild = '';
  private lastScopeKey = '';
  private lastQueryKey = '';
  private activeDriveType = '';
  private retryNonce = 0;

  constructor(
    private readonly suggestionsService: PresetBuildSuggestionsService,
    destroyRef: DestroyRef,
    private readonly debounceMs = TEST_BUILD_DEBOUNCE_MS
  ) {
    this.resolveRequests$
      .pipe(
        switchMap(req => {
          if (!req) {
            return EMPTY;
          }
          this.patchState({enabled: true, loading: true, error: false});
          const trigger$ =
            req.immediate || this.debounceMs <= 0
              ? of(req)
              : timer(this.debounceMs).pipe(map(() => req));
          return trigger$.pipe(switchMap(r => this.loadResolution(r)));
        }),
        takeUntilDestroyed(destroyRef)
      )
      .subscribe();

    this.driveRequests$
      .pipe(
        switchMap(driveType =>
          driveType ? this.loadDriveFiles(driveType) : EMPTY
        ),
        takeUntilDestroyed(destroyRef)
      )
      .subscribe();
  }

  /** Uses a batch result instead of resolving this preset independently. */
  useResolution(resolution: IPresetTestBuildResolution): void {
    if (this.lastScopeKey) {
      this.resetAll();
    }
    if (this.state().resolution !== resolution) {
      this.patchState({enabled: true, resolution});
      this.syncDriveListing(resolution);
    }
  }

  /** Pushes updated query inputs into the resolution pipeline. */
  updateQuery(query: ITestBuildResolveQuery): void {
    const assignmentId = trimText(query.assignmentId);
    const presetId = trimText(query.presetId);
    const osBuild = trimText(query.osBuild);
    if (!assignmentId || !presetId) {
      if (this.lastScopeKey || this.state().enabled) {
        this.resetAll();
      }
      return;
    }

    const scopeKey = JSON.stringify([assignmentId, presetId]);
    const scopeChanged = scopeKey !== this.lastScopeKey;
    if (scopeChanged) {
      this.retryNonce = 0;
    }
    const queryKey = JSON.stringify([
      assignmentId,
      presetId,
      osBuild,
      this.retryNonce,
    ]);
    if (queryKey === this.lastQueryKey) {
      return;
    }

    this.currentAssignmentId = assignmentId;
    this.currentPresetId = presetId;
    this.currentOsBuild = osBuild;
    this.lastScopeKey = scopeKey;
    this.lastQueryKey = queryKey;

    if (scopeChanged) {
      this.resetDriveState();
      this.patchState({
        enabled: true,
        resolution: null,
        error: false,
      });
    }
    this.resolveRequests$.next({
      assignmentId,
      presetId,
      osBuild,
      immediate: scopeChanged,
    });
  }

  /** Immediately re-runs `ResolvePresetTestBuilds` for the active query. */
  retry(): void {
    if (!this.currentAssignmentId || !this.currentPresetId) {
      return;
    }
    this.retryNonce++;
    this.lastQueryKey = JSON.stringify([
      this.currentAssignmentId,
      this.currentPresetId,
      this.currentOsBuild,
      this.retryNonce,
    ]);
    this.resolveRequests$.next({
      assignmentId: this.currentAssignmentId,
      presetId: this.currentPresetId,
      osBuild: this.currentOsBuild,
      immediate: true,
    });
  }

  /** Immediately re-runs `ListDrive` for the active Drive archive type. */
  retryDrive(): void {
    if (!this.activeDriveType) {
      return;
    }
    this.driveRequests$.next(this.activeDriveType);
  }

  private patchState(patch: Partial<ITestBuildControllerState>): void {
    this.state.update(prev => ({...prev, ...patch}));
  }

  private resetAll(): void {
    this.currentAssignmentId = '';
    this.currentPresetId = '';
    this.currentOsBuild = '';
    this.lastScopeKey = '';
    this.lastQueryKey = '';
    this.activeDriveType = '';
    this.retryNonce = 0;
    this.resolveRequests$.next(null);
    this.driveRequests$.next(null);
    this.state.set(INITIAL_TEST_BUILD_STATE);
  }

  private resetDriveState(): void {
    if (
      !this.activeDriveType &&
      !this.state().driveType &&
      !this.state().loadingDrive &&
      !this.state().driveError &&
      this.state().driveFiles.length === 0
    ) {
      return;
    }
    this.activeDriveType = '';
    this.driveRequests$.next(null);
    this.patchState({
      driveType: '',
      driveFiles: [],
      loadingDrive: false,
      driveError: false,
    });
  }

  private syncDriveListing(
    resolution: IPresetTestBuildResolution | null
  ): void {
    const nextDriveType =
      resolution?.input?.kind === 'drive_archive'
        ? trimText(resolution.input.driveType).toLowerCase()
        : '';
    if (!nextDriveType) {
      this.resetDriveState();
      return;
    }
    if (nextDriveType === this.activeDriveType && !this.state().driveError) {
      return;
    }
    this.activeDriveType = nextDriveType;
    this.driveRequests$.next(nextDriveType);
  }

  private loadResolution(req: IResolveRequest): Observable<void> {
    return defer(() => {
      return this.suggestionsService
        .resolvePresetTestBuilds({
          assignmentId: req.assignmentId,
          presetIds: [req.presetId],
          osBuild: req.osBuild,
        })
        .pipe(
          tap(items => {
            const matched =
              items.find(item => item.presetId === req.presetId) ?? null;
            this.patchState({resolution: matched, error: false});
            this.syncDriveListing(matched);
          }),
          catchError(() => {
            this.resetDriveState();
            this.patchState({resolution: null, error: true});
            return EMPTY;
          }),
          finalize(() => this.patchState({loading: false})),
          map(() => undefined)
        );
    });
  }

  private loadDriveFiles(driveType: string): Observable<void> {
    return defer(() => {
      this.patchState({
        driveType,
        driveFiles: [],
        loadingDrive: true,
        driveError: false,
      });
      return this.suggestionsService.listDrive(driveType).pipe(
        tap(driveFiles => this.patchState({driveFiles, driveError: false})),
        catchError(() => {
          this.patchState({driveFiles: [], driveError: true});
          return EMPTY;
        }),
        finalize(() => this.patchState({loadingDrive: false})),
        map(() => undefined)
      );
    });
  }
}
