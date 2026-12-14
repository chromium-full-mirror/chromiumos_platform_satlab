import {DestroyRef, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {
  catchError,
  defer,
  EMPTY,
  finalize,
  map,
  Observable,
  Subject,
  switchMap,
  tap,
} from 'rxjs';
import {trimText} from '../../models/presets';
import {PresetFirmwareSuggestionsService} from '../../services/preset-firmware-suggestions.service';
import {selectNewestMilestone} from './firmware-version-helpers';

export interface IFirmwareSuggestionsState {
  readonly enabled: boolean;
  readonly milestones: readonly string[];
  readonly activeMilestone: string;
  readonly versions: readonly string[];
  readonly loadingMilestones: boolean;
  readonly loadingVersions: boolean;
  readonly milestonesError: boolean;
  readonly versionsError: boolean;
  readonly pickerOpen: boolean;
}

export const INITIAL_FIRMWARE_SUGGESTIONS_STATE: IFirmwareSuggestionsState = {
  enabled: false,
  milestones: [],
  activeMilestone: '',
  versions: [],
  loadingMilestones: false,
  loadingVersions: false,
  milestonesError: false,
  versionsError: false,
  pickerOpen: false,
};

interface IDeviceRequest {
  readonly board: string;
  readonly model: string;
}

interface IVersionRequest {
  readonly board: string;
  readonly model: string;
  readonly milestone: string;
}

/**
 * Owns the reactive firmware suggestions state machine for one
 * `FirmwareAutocompleteFieldComponent` instance.
 *
 * Loads firmware milestones for `(board, model)`, auto-selects the newest
 * milestone, and loads its versions. Milestone changes route through a
 * `Subject` + `switchMap` so stale responses can never overwrite a newer
 * selection. Never writes the user's input value.
 */
export class FirmwareSuggestionsController {
  readonly state = signal<IFirmwareSuggestionsState>(
    INITIAL_FIRMWARE_SUGGESTIONS_STATE
  );

  private readonly deviceRequests$ = new Subject<IDeviceRequest | null>();
  private readonly versionRequests$ = new Subject<IVersionRequest | null>();
  private currentBoard = '';
  private currentModel = '';

  constructor(
    private readonly suggestionsService: PresetFirmwareSuggestionsService,
    destroyRef: DestroyRef
  ) {
    this.deviceRequests$
      .pipe(
        switchMap(req => (req ? this.loadMilestones(req) : EMPTY)),
        takeUntilDestroyed(destroyRef)
      )
      .subscribe();
    this.versionRequests$
      .pipe(
        switchMap(req => (req ? this.loadVersions(req) : EMPTY)),
        takeUntilDestroyed(destroyRef)
      )
      .subscribe();
  }

  /** Updates `(board, model)` and reloads milestones only when they change. */
  updateDevice(board: string, model: string): void {
    const nextBoard = trimText(board);
    const nextModel = trimText(model);
    if (!nextBoard || !nextModel) {
      if (this.currentBoard || this.currentModel || this.state().enabled) {
        this.currentBoard = '';
        this.currentModel = '';
        this.versionRequests$.next(null);
        this.deviceRequests$.next(null);
        this.state.set(INITIAL_FIRMWARE_SUGGESTIONS_STATE);
      }
      return;
    }
    if (nextBoard === this.currentBoard && nextModel === this.currentModel) {
      return;
    }
    this.currentBoard = nextBoard;
    this.currentModel = nextModel;
    this.versionRequests$.next(null);
    this.deviceRequests$.next({board: nextBoard, model: nextModel});
  }

  /** Switches active suggestions to `milestone` via `switchMap`. */
  selectMilestone(milestone: string): boolean {
    const trimmed = trimText(milestone);
    if (
      !trimmed ||
      !this.currentBoard ||
      !this.currentModel ||
      trimmed === this.state().activeMilestone
    ) {
      return false;
    }
    this.versionRequests$.next({
      board: this.currentBoard,
      model: this.currentModel,
      milestone: trimmed,
    });
    return true;
  }

  /** Toggles the compact milestone picker when multiple milestones exist. */
  togglePicker(): void {
    if (this.state().milestones.length <= 1) {
      return;
    }
    this.patchState({pickerOpen: !this.state().pickerOpen});
  }

  /** Re-runs only the failed step (milestones or active milestone versions). */
  retry(): void {
    if (!this.currentBoard || !this.currentModel) {
      return;
    }
    const cur = this.state();
    if (cur.milestonesError) {
      this.versionRequests$.next(null);
      this.deviceRequests$.next({
        board: this.currentBoard,
        model: this.currentModel,
      });
      return;
    }
    if (cur.versionsError && cur.activeMilestone) {
      this.versionRequests$.next({
        board: this.currentBoard,
        model: this.currentModel,
        milestone: cur.activeMilestone,
      });
    }
  }

  private patchState(patch: Partial<IFirmwareSuggestionsState>): void {
    this.state.update(prev => ({...prev, ...patch}));
  }

  private loadMilestones(req: IDeviceRequest): Observable<void> {
    return defer(() => {
      this.patchState({
        enabled: true,
        milestones: [],
        activeMilestone: '',
        versions: [],
        loadingMilestones: true,
        loadingVersions: false,
        milestonesError: false,
        versionsError: false,
        pickerOpen: false,
      });
      return this.suggestionsService
        .listFirmwareMilestones(req.board, req.model)
        .pipe(
          tap(milestones => {
            this.patchState({milestones});
            const newest = selectNewestMilestone(milestones);
            if (newest) {
              this.versionRequests$.next({
                board: req.board,
                model: req.model,
                milestone: newest,
              });
            }
          }),
          catchError(() => {
            this.patchState({milestonesError: true});
            return EMPTY;
          }),
          finalize(() => this.patchState({loadingMilestones: false})),
          map(() => undefined)
        );
    });
  }

  private loadVersions(req: IVersionRequest): Observable<void> {
    return defer(() => {
      this.patchState({
        activeMilestone: req.milestone,
        versions: [],
        loadingVersions: true,
        versionsError: false,
      });
      return this.suggestionsService
        .listFirmwareVersions(req.board, req.model, req.milestone)
        .pipe(
          tap(versions => this.patchState({versions})),
          catchError(() => {
            this.patchState({versionsError: true});
            return EMPTY;
          }),
          finalize(() => this.patchState({loadingVersions: false})),
          map(() => undefined)
        );
    });
  }
}
