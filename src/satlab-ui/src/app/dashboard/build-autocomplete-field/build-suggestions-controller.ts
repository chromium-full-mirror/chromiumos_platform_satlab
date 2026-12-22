import {DestroyRef, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {
  catchError,
  distinctUntilChanged,
  EMPTY,
  finalize,
  map,
  Observable,
  of,
  Subject,
  switchMap,
  tap,
} from 'rxjs';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {
  computeDeviceKey,
  createBuildLoadContext,
  IBuildContextInputs,
  IBuildLoadContext,
  INITIAL_SUGGESTION_STATE,
  ISuggestionLoadState,
  resolveBranchLookupTargets,
  trimText,
} from './build-autocomplete-helpers';

const GRPC_NOT_FOUND = 5;

function isGrpcNotFound(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as {code?: unknown}).code === GRPC_NOT_FOUND
  );
}

/**
 * Owns the reactive suggestion-loading state machine for one
 * `BuildAutocompleteFieldComponent` instance, cancelling stale RPCs via
 * `switchMap` and tearing down cleanly via `takeUntilDestroyed`.
 */
export class BuildSuggestionsController {
  readonly state = signal<ISuggestionLoadState>(INITIAL_SUGGESTION_STATE);

  private readonly contextChanges$ = new Subject<IBuildLoadContext>();
  private readonly branchListRequests$ = new Subject<
    readonly string[] | null
  >();
  private userSelectedBranch = '';
  private branchesLoadedKey = '';
  private lastDeviceKey = '';
  private resolvedCycleBuild = '';
  private resolvedCycleBranch = '';
  private pickerOpenedByUser = false;
  private pickerDismissedByUser = false;
  private retryNonce = 0;

  constructor(
    private readonly suggestionsService: PresetBuildSuggestionsService,
    destroyRef: DestroyRef
  ) {
    this.contextChanges$
      .pipe(
        distinctUntilChanged((a, b) => a.key === b.key),
        switchMap(ctx => this.loadForContext(ctx)),
        takeUntilDestroyed(destroyRef)
      )
      .subscribe();
    this.branchListRequests$
      .pipe(
        switchMap(targets => (targets ? this.loadBranchList(targets) : EMPTY)),
        takeUntilDestroyed(destroyRef)
      )
      .subscribe();
  }

  /** Pushes updated component inputs into the suggestion stream. */
  updateInputs(inputs: IBuildContextInputs): void {
    const nextDeviceKey = computeDeviceKey(
      inputs.board,
      inputs.model,
      inputs.branchLookupTargets
    );
    if (this.lastDeviceKey && this.lastDeviceKey !== nextDeviceKey) {
      this.resetDeviceScope(false);
    }
    this.contextChanges$.next(
      createBuildLoadContext(inputs, this.userSelectedBranch, this.retryNonce)
    );
  }

  /** Toggles the compact branch picker and lazy-loads device branches on open. */
  toggleBranchPicker(inputs: IBuildContextInputs): void {
    if (this.state().branchPickerOpen) {
      this.pickerOpenedByUser = false;
      this.pickerDismissedByUser = true;
      this.patchState({branchPickerOpen: false});
      return;
    }
    this.pickerDismissedByUser = false;
    const targets = resolveBranchLookupTargets(
      inputs.branchLookupTargets,
      inputs.model,
      inputs.board
    );
    this.openBranchPicker(targets, true);
  }

  /** Switches active suggestions to `branch` if different from current. */
  selectBranch(branch: string, inputs: IBuildContextInputs): boolean {
    const trimmed = trimText(branch);
    if (!trimmed || trimmed === this.state().activeBranch) {
      return false;
    }
    this.pickerOpenedByUser = true;
    this.userSelectedBranch = trimmed;
    this.updateInputs(inputs);
    return true;
  }

  /** Retries loading builds for the current context after a transient error. */
  retryBuilds(inputs: IBuildContextInputs): void {
    this.retryNonce++;
    this.updateInputs(inputs);
  }

  private patchState(patch: Partial<ISuggestionLoadState>): void {
    this.state.update(prev => ({...prev, ...patch}));
  }

  private resetDeviceScope(clearAll: boolean): void {
    this.branchesLoadedKey = '';
    this.resolvedCycleBuild = '';
    this.resolvedCycleBranch = '';
    this.pickerOpenedByUser = false;
    this.pickerDismissedByUser = false;
    this.userSelectedBranch = '';
    this.branchListRequests$.next(null);
    if (clearAll) {
      this.lastDeviceKey = '';
      this.state.set(INITIAL_SUGGESTION_STATE);
    } else {
      this.patchState({
        branches: [],
        branchPickerOpen: false,
        branchesError: false,
        loadingBranches: false,
      });
    }
  }

  private loadBranchList(targets: readonly string[]): Observable<void> {
    const key = JSON.stringify(targets);
    this.patchState({
      branches: [],
      loadingBranches: true,
      branchesError: false,
    });
    return this.suggestionsService.listBranches(targets).pipe(
      tap(branches => {
        this.branchesLoadedKey = key;
        this.patchState({branches});
      }),
      catchError(() => {
        this.patchState({branchesError: true});
        return EMPTY;
      }),
      finalize(() => this.patchState({loadingBranches: false})),
      map(() => undefined)
    );
  }

  private loadForContext(ctx: IBuildLoadContext): Observable<void> {
    if (!ctx.key) {
      this.resetDeviceScope(true);
      return EMPTY;
    }
    this.lastDeviceKey = ctx.deviceKey;
    if (ctx.cycleBuild !== this.resolvedCycleBuild) {
      this.resolvedCycleBuild = '';
      this.resolvedCycleBranch = '';
    }
    this.patchState({
      enabled: true,
      canSwitchBranch: ctx.allowBranchSwitch,
      buildsError: false,
      branchResolveFailed: false,
    });
    const knownBranch =
      ctx.userBranch ||
      ctx.fixedBranch ||
      ctx.defaultBranch ||
      (ctx.cycleBuild && ctx.cycleBuild === this.resolvedCycleBuild
        ? this.resolvedCycleBranch
        : '');
    if (knownBranch) {
      this.patchState({
        resolvingBranch: false,
        ...(!ctx.userBranch && !this.pickerOpenedByUser
          ? {branchPickerOpen: false}
          : {}),
      });
      return this.loadBuildsForBranch(ctx.board, knownBranch, ctx.targets);
    }
    if (!ctx.cycleBuild) {
      this.patchState({activeBranch: '', builds: [], resolvingBranch: false});
      if (ctx.autoOpenBranchPicker && !this.pickerDismissedByUser) {
        this.openBranchPicker(ctx.branchLookupTargets, false);
      }
      return EMPTY;
    }
    return this.resolveCycleBranchAndLoadBuilds(ctx);
  }

  private resolveCycleBranchAndLoadBuilds(
    ctx: IBuildLoadContext
  ): Observable<void> {
    this.patchState({activeBranch: '', builds: [], resolvingBranch: true});
    const targetHint = ctx.targets.length === 1 ? ctx.targets[0] : '';
    return this.resolveCycleBranch(ctx.cycleBuild, targetHint).pipe(
      finalize(() => this.patchState({resolvingBranch: false})),
      switchMap(branch => {
        if (!branch) {
          this.patchState({
            activeBranch: '',
            builds: [],
            branchResolveFailed: true,
          });
          if (ctx.autoOpenBranchPicker && !this.pickerDismissedByUser) {
            this.openBranchPicker(ctx.branchLookupTargets, false);
          }
          return EMPTY;
        }
        this.resolvedCycleBuild = ctx.cycleBuild;
        this.resolvedCycleBranch = branch;
        if (!this.pickerOpenedByUser) {
          this.patchState({branchPickerOpen: false});
        }
        return this.loadBuildsForBranch(ctx.board, branch, ctx.targets);
      })
    );
  }

  private resolveCycleBranch(
    cycleBuild: string,
    targetHint: string
  ): Observable<string> {
    const query = (target: string): Observable<string> =>
      this.suggestionsService.getAndroidBuildBranch(cycleBuild, target).pipe(
        map(trimText),
        catchError(() => of(''))
      );
    if (!targetHint) {
      return query('');
    }
    return this.suggestionsService
      .getAndroidBuildBranch(cycleBuild, targetHint)
      .pipe(
        map(trimText),
        switchMap(branch => (branch ? of(branch) : query(''))),
        catchError(err => (isGrpcNotFound(err) ? query('') : of('')))
      );
  }

  private loadBuildsForBranch(
    board: string,
    branch: string,
    targets: readonly string[]
  ): Observable<void> {
    this.patchState({
      activeBranch: branch,
      builds: [],
      buildsError: false,
      loadingBuilds: true,
    });
    return this.suggestionsService.listBuilds(board, branch, targets).pipe(
      tap(builds => this.patchState({builds})),
      catchError(() => {
        this.patchState({buildsError: true});
        return EMPTY;
      }),
      finalize(() => this.patchState({loadingBuilds: false})),
      map(() => undefined)
    );
  }

  private openBranchPicker(
    targets: readonly string[],
    openedByUser: boolean
  ): void {
    if (!openedByUser && this.state().branchPickerOpen) {
      return;
    }
    if (openedByUser) {
      this.pickerOpenedByUser = true;
    }
    this.patchState({branchPickerOpen: true});
    const key = JSON.stringify(targets);
    if (this.branchesLoadedKey !== key) {
      this.branchListRequests$.next(targets);
    }
  }
}
