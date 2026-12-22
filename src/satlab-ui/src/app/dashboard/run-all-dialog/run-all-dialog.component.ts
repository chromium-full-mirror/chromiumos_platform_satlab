import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  Inject,
  inject,
  OnDestroy,
  signal,
  ViewChild,
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {MatButtonModule} from '@angular/material/button';
import {MatCheckboxModule} from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import {MatFormFieldModule} from '@angular/material/form-field';
import {MatIconModule} from '@angular/material/icon';
import {MatInputModule} from '@angular/material/input';
import {MatProgressSpinnerModule} from '@angular/material/progress-spinner';
import {MatSelectModule} from '@angular/material/select';
import {RouterModule} from '@angular/router';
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
import {IDut} from '../../models/dut';
import {
  formatDeviceKey,
  IAssignmentView,
  ILaunchAssignmentPresetsResult,
  IPresetTestBuildResolution,
  IPresetView,
  ITestBuildOverride,
  trimText,
} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {PresetsDashboardService} from '../../services/presets-dashboard.service';
import {BuildAutocompleteFieldComponent} from '../build-autocomplete-field/build-autocomplete-field.component';
import {collectUniqueOsTargets} from '../build-autocomplete-field/build-autocomplete-helpers';
import {BuildLinkChipComponent} from '../build-link-chip/build-link-chip.component';
import {
  formatDutReadinessWarning,
  formatDutsErrorWarning,
  formatOsBuildHint,
  formatPoolOptionLabel,
  IDutDialogContext,
  isOsBuildOverride,
  resolveLaunchError,
} from '../dialog-helpers';
import {TechnicalDetailsComponent} from '../technical-details/technical-details.component';
import {buildRunAllDetails} from '../technical-details/technical-details-helpers';
import {TestBuildFieldComponent} from '../test-build-field/test-build-field.component';
import {
  formatResolvedTestBuildBadge,
  isTestBuildOverridden,
  ITestBuildFieldState,
  TEST_BUILD_DEBOUNCE_MS,
} from '../test-build-field/test-build-helpers';
import {
  classifyAssignmentPresets,
  countExcludedPresets,
  EXCLUDED_COUNT_LABELS,
  formatExcludedSummary,
  formatFailureParts,
  hasTestBuildPicker,
  IClassifiedPresets,
  IExcludedCounts,
  IFailureDisplayParts,
  ISkippedPresetItem,
  RUN_ALL_ERROR_COPY,
} from './run-all-helpers';

export interface IRunAllDialogData
  extends Omit<IDutDialogContext, 'availableDuts'> {
  readonly assignment: IAssignmentView;
  readonly availableDuts?: readonly IDut[];
  /** Presets selected on the checklist card; empty or absent means all. */
  readonly selectedPresetIds?: readonly string[];
}

@Component({
  selector: 'app-run-all-dialog',
  standalone: true,
  imports: [
    BuildAutocompleteFieldComponent,
    BuildLinkChipComponent,
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    RouterModule,
    TechnicalDetailsComponent,
    TestBuildFieldComponent,
  ],
  templateUrl: './run-all-dialog.component.html',
  styleUrls: ['./run-all-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RunAllDialogComponent implements OnDestroy {
  @ViewChild('dialogHeading') private dialogTitleEl?: ElementRef<HTMLElement>;
  @ViewChild('osBuildField')
  private osBuildField?: BuildAutocompleteFieldComponent;

  private readonly destroyRef = inject(DestroyRef);
  private readonly dashboardService = inject(PresetsDashboardService);
  private readonly suggestionsService = inject(PresetBuildSuggestionsService);
  private readonly dialogRef = inject(MatDialogRef<RunAllDialogComponent>, {
    optional: true,
  });
  private destroyed = false;
  private readonly hasResolvablePresets: boolean;
  private readonly hasExplicitPreselection: boolean;
  private readonly initialPreselectedIds: ReadonlySet<string>;
  private readonly excludedFromAutoSelection = new Set<string>();
  private readonly selectionModeLatched = signal(false);
  protected readonly clearedOverrides = signal<readonly string[]>([]);
  protected readonly expandedTestBuildIds = signal<ReadonlySet<string>>(
    new Set()
  );
  protected readonly testBuildStatesById = signal<
    ReadonlyMap<string, ITestBuildFieldState>
  >(new Map());
  private readonly resolveRequests$ = new Subject<{
    readonly osBuild: string;
    readonly immediate: boolean;
  } | null>();
  private lastResolvedOsBuild: string | null = null;
  private readonly pendingResolution = signal(false);
  // Initial resolution remains non-blocking. Once a partner has seen a
  // default, never let them launch against a stale badge while refreshing.
  protected readonly refreshingDefaults = computed(
    () =>
      (this.pendingResolution() || this.resolveTestBuildsError()) &&
      this.resolutionsById().size > 0
  );

  protected readonly assignment: IAssignmentView;
  protected readonly availablePools: readonly string[];
  protected readonly availableDuts: readonly IDut[];
  protected readonly dutsLoading: boolean;
  /** DUT list failure from the page, with what to do about it here. */
  protected readonly dutsErrorWarning: string;
  protected readonly dutsListUnavailable: boolean;
  protected readonly deviceLabel: string;
  protected readonly osBuildHint: string;
  protected readonly excludedLabels = EXCLUDED_COUNT_LABELS;
  private readonly presetsById = new Map<string, IPresetView>();
  protected readonly resolutionsById = signal<
    ReadonlyMap<string, IPresetTestBuildResolution>
  >(new Map());
  protected readonly resolvingTestBuilds = signal<boolean>(false);
  protected readonly resolveTestBuildsError = signal<boolean>(false);

  private readonly classified = computed<IClassifiedPresets>(() =>
    classifyAssignmentPresets(
      this.assignment,
      new Map(),
      this.resolutionsById()
    )
  );
  protected readonly runnablePresets = computed<readonly IPresetView[]>(
    () => this.classified().runnable
  );
  protected readonly individualSkippedPresets = computed<
    readonly ISkippedPresetItem[]
  >(() => this.classified().individualSkipped);
  protected readonly unsupportedPresets = computed<
    readonly ISkippedPresetItem[]
  >(() => this.classified().unsupported);
  protected readonly hasExcludedPresets = computed<boolean>(
    () =>
      this.individualSkippedPresets().length > 0 ||
      this.unsupportedPresets().length > 0
  );
  protected readonly excludedSummaryText = computed<string>(() =>
    formatExcludedSummary(
      this.individualSkippedPresets().length,
      this.unsupportedPresets().length
    )
  );
  // Keep checkboxes after demotion, even once the last row is checked again.
  protected readonly isChoosable = computed(
    () => this.runnablePresets().length > 0 && this.selectionModeLatched()
  );

  protected readonly selectedPool = signal<string>('');
  protected readonly osBuild = signal<string>('');
  protected readonly confirmSupplemental = signal<boolean>(false);
  /**
   * Whether supplemental-run confirmation is required. Starts from the
   * page-load snapshot and flips on if the server reports the assignment was
   * completed while this dialog was open.
   */
  protected readonly requiresSupplementalConfirm = signal<boolean>(false);
  protected readonly showExcludedDetails = signal<boolean>(false);
  protected readonly isSubmitting = signal<boolean>(false);
  protected readonly errorMessage = signal<string>('');
  /** Raw message behind `errorMessage`, shown only in Technical details. */
  private readonly errorDetail = signal<string>('');
  protected readonly result = signal<ILaunchAssignmentPresetsResult | null>(
    null
  );
  /** Runnable preset IDs chosen to launch. */
  protected readonly chosenPresetIds = signal<ReadonlySet<string>>(new Set());

  /** Chosen runnable presets, in checklist order. */
  protected readonly chosenPresets = computed<readonly IPresetView[]>(() => {
    const chosen = this.chosenPresetIds();
    return this.runnablePresets().filter(preset => chosen.has(preset.presetId));
  });

  protected readonly allChosen = computed<boolean>(
    () => this.chosenPresets().length === this.runnablePresets().length
  );

  protected readonly someChosen = computed<boolean>(
    () => this.chosenPresets().length > 0 && !this.allChosen()
  );

  /** Amber, non-blocking warning when the chosen pool has no ready DUT. */
  protected readonly readinessWarning = computed<string>(() =>
    formatDutReadinessWarning(this.availableDuts, [], this.selectedPool())
  );

  protected readonly technicalRows = computed(() =>
    buildRunAllDetails(this.assignment, this.chosenPresets(), {
      result: this.result(),
      errorDetail: this.errorDetail(),
    })
  );

  /** Number of presets sent in the last launch request. */
  private readonly launchedAttemptCount = signal<number>(0);

  /** Presets the finished launch left out, by reason. */
  protected readonly resultExcludedCounts = computed<IExcludedCounts>(() =>
    countExcludedPresets(
      this.classified(),
      this.chosenPresetIds(),
      this.result()?.skippedPresetIds ?? []
    )
  );

  protected readonly runnableCountText = computed<string>(() =>
    this.isChoosable()
      ? `${this.chosenPresets().length} of ${this.runnablePresets().length}`
      : String(this.runnablePresets().length)
  );

  /** True when at least one chosen preset provisions an OS. */
  protected readonly osBuildRequired = computed<boolean>(() =>
    this.chosenPresets().some(preset => preset.requiresOsBuild)
  );

  private readonly demoted = signal<readonly IPresetView[]>([]);
  protected readonly removedNames = computed(() =>
    this.demoted()
      .map(p => p.displayName)
      .join(', ')
  );
  // Keep Reset reachable even if the edit removed the last provisioning row.
  // Skip-provisioning launches must still use an empty OS build.
  protected readonly showOsBuild = computed(
    () => this.osBuildRequired() || this.demoted().some(p => p.requiresOsBuild)
  );

  private readonly effectiveOsBuild = computed(() =>
    this.osBuildRequired() ? this.osBuild().trim() : ''
  );

  /** Unique sorted OS build targets across chosen OS-provisioning presets. */
  protected readonly chosenOsTargets = computed<readonly string[]>(() =>
    collectUniqueOsTargets(this.chosenPresets())
  );

  /** Static while choosing so the title never jumps as checkboxes toggle. */
  protected readonly dialogTitle = computed<string>(() => {
    const res = this.result();
    if (!res) {
      return 'Run presets';
    }
    const launched = res.results.length;
    if (res.errors.length === 0) {
      return `${launched} ${launched === 1 ? 'preset' : 'presets'} launched`;
    }
    const attempted = Math.max(
      this.launchedAttemptCount(),
      launched + res.errors.length
    );
    return `Launched ${launched} of ${attempted} ${
      attempted === 1 ? 'preset' : 'presets'
    }`;
  });

  protected readonly launchButtonLabel = computed<string>(() => {
    const count = this.chosenPresets().length;
    if (count === 0) {
      return 'Launch';
    }
    return `Launch ${count} ${count === 1 ? 'preset' : 'presets'}`;
  });

  protected readonly isOsBuildOverridden = computed<boolean>(
    () =>
      this.showOsBuild() &&
      isOsBuildOverride(this.osBuild(), this.assignment.osBuild)
  );

  protected readonly canSubmit = computed<boolean>(() => {
    if (
      this.isSubmitting() ||
      this.refreshingDefaults() ||
      this.result() !== null ||
      this.chosenPresets().length === 0
    ) {
      return false;
    }
    if (!this.selectedPool().trim()) {
      return false;
    }
    if (this.osBuildRequired() && !this.osBuild().trim()) {
      return false;
    }
    if (this.requiresSupplementalConfirm() && !this.confirmSupplemental()) {
      return false;
    }
    return this.chosenPresets().every(({presetId}) => {
      const state = this.testBuildStatesById().get(presetId);
      const required = this.resolutionsById().get(presetId)?.required;
      return (
        (!required || !!trimText(state?.value)) && (state?.isValid ?? true)
      );
    });
  });

  constructor(@Inject(MAT_DIALOG_DATA) data: IRunAllDialogData) {
    this.assignment = data.assignment;
    this.availablePools = data.availablePools;
    this.availableDuts = data.availableDuts ?? [];
    this.dutsLoading = Boolean(data.dutsLoading);
    this.dutsErrorWarning = formatDutsErrorWarning(
      data.dutsError || null,
      this.availablePools.length > 0,
      false,
      false
    );
    this.dutsListUnavailable = this.dutsLoading || Boolean(data.dutsError);
    this.deviceLabel = formatDeviceKey(
      this.assignment.board,
      this.assignment.model
    );
    this.osBuildHint = formatOsBuildHint(this.assignment.osBuild);
    this.requiresSupplementalConfirm.set(this.assignment.state === 'COMPLETED');

    for (const preset of this.assignment.presets) {
      this.presetsById.set(preset.presetId, preset);
    }
    const runnable = this.runnablePresets();
    const runnableIds = runnable.map(preset => preset.presetId);
    const preselected = new Set(data.selectedPresetIds ?? []);
    this.initialPreselectedIds = preselected;
    this.hasExplicitPreselection = preselected.size > 0;
    this.selectionModeLatched.set(
      runnable.length >= 2 || this.hasExplicitPreselection
    );
    const initialIds = runnableIds.filter(id => preselected.has(id));
    this.chosenPresetIds.set(
      new Set(initialIds.length > 0 ? initialIds : runnableIds)
    );

    const resolvable = this.assignment.presets.filter(
      preset =>
        preset.launchable && preset.tab !== 'LABQUAL' && !preset.singleDut
    );
    if (resolvable.some(preset => preset.requiresOsBuild)) {
      this.osBuild.set((this.assignment.osBuild ?? '').trim());
    }
    if (this.availablePools.length === 1) {
      this.selectedPool.set(this.availablePools[0]);
    }

    this.hasResolvablePresets =
      Boolean(trimText(this.assignment.assignmentId)) && resolvable.length > 0;
    this.resolveRequests$
      .pipe(
        switchMap(req => {
          if (!req) {
            return EMPTY;
          }
          const trigger$ = req.immediate
            ? of(req.osBuild)
            : timer(TEST_BUILD_DEBOUNCE_MS).pipe(map(() => req.osBuild));
          return trigger$.pipe(switchMap(build => this.loadResolutions(build)));
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
    this.requestTestBuildResolution(true);
  }

  protected poolOptionLabel(pool: string): string {
    return formatPoolOptionLabel(pool, this.availableDuts);
  }

  protected presetDisplayName(presetId: string): string {
    return this.presetsById.get(presetId)?.displayName ?? presetId;
  }

  protected formatFailureParts(rawError: string): IFailureDisplayParts {
    return formatFailureParts(rawError, this.presetsById);
  }

  protected isChosen(preset: IPresetView): boolean {
    return this.chosenPresetIds().has(preset.presetId);
  }

  private setChosen(ids: ReadonlySet<string>): void {
    this.chosenPresetIds.set(ids);
    this.demoted.update(rows => rows.filter(p => !ids.has(p.presetId)));
  }

  protected toggleChosen(preset: IPresetView): void {
    const next = new Set(this.chosenPresetIds());
    if (!next.delete(preset.presetId)) {
      next.add(preset.presetId);
      this.excludedFromAutoSelection.delete(preset.presetId);
    } else {
      this.excludedFromAutoSelection.add(preset.presetId);
    }
    this.setChosen(next);
    this.requestTestBuildResolution(true);
  }

  /** Selects every runnable preset, or clears all when all are chosen. */
  protected toggleAllChosen(): void {
    const runnable = this.runnablePresets();
    if (this.allChosen()) {
      for (const preset of runnable) {
        this.excludedFromAutoSelection.add(preset.presetId);
      }
      this.setChosen(new Set());
    } else {
      for (const preset of runnable) {
        this.excludedFromAutoSelection.delete(preset.presetId);
      }
      this.setChosen(new Set(runnable.map(preset => preset.presetId)));
    }
    this.requestTestBuildResolution(true);
  }

  protected testBuildPicker(
    presetId: string
  ): IPresetTestBuildResolution | undefined {
    const res = this.resolutionsById().get(presetId);
    return this.chosenPresetIds().has(presetId) && hasTestBuildPicker(res)
      ? res
      : undefined;
  }

  protected toggleTestBuild(presetId: string): void {
    const next = new Set(this.expandedTestBuildIds());
    if (!next.delete(presetId)) {
      next.add(presetId);
    }
    this.expandedTestBuildIds.set(next);
  }

  protected onTestBuildState(
    presetId: string,
    state: ITestBuildFieldState
  ): void {
    if (state.value && this.clearedOverrides().includes(presetId)) {
      this.clearedOverrides.update(ids => ids.filter(id => id !== presetId));
    }
    this.testBuildStatesById.update(prev => new Map(prev).set(presetId, state));
  }

  protected testBuildBadge(presetId: string): string {
    const res = this.testBuildPicker(presetId);
    const state = this.testBuildStatesById().get(presetId);
    const value = trimText(state?.value);
    if (res && value) {
      const label = trimText(state?.displayName) || value;
      return isTestBuildOverridden(value, res, false)
        ? `Override: ${label}`
        : `Selected: ${label}`;
    }
    return this.refreshingDefaults()
      ? ''
      : formatResolvedTestBuildBadge(this.resolutionsById().get(presetId));
  }

  private chosenTestBuildOverrides(
    presetIds: readonly string[]
  ): Record<string, ITestBuildOverride> {
    const overrides = new Map<string, ITestBuildOverride>();
    for (const id of presetIds) {
      const value = trimText(this.testBuildStatesById().get(id)?.value);
      if (value && this.testBuildPicker(id)) {
        overrides.set(id, {testBuild: value});
      }
    }
    return Object.fromEntries(overrides);
  }

  protected onOsBuildChange(next: string): void {
    this.osBuild.set(next);
    this.requestTestBuildResolution(false);
  }

  protected retryResolveTestBuilds(): void {
    this.requestTestBuildResolution(true, true);
  }

  protected toggleExcludedDetails(): void {
    this.showExcludedDetails.update(expanded => !expanded);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
  }

  protected resetOsBuild(): void {
    const next = (this.assignment.osBuild ?? '').trim();
    this.osBuild.set(next);
    this.requestTestBuildResolution(false);
    this.osBuildField?.focusInputQuietly();
  }

  protected submit(): void {
    if (!this.canSubmit()) {
      return;
    }
    this.isSubmitting.set(true);
    const resumeResolution = this.pendingResolution();
    this.cancelPendingResolution();
    this.errorMessage.set('');
    this.errorDetail.set('');
    this.setDisableClose(true);
    this.dialogTitleEl?.nativeElement.focus();

    // Always send the OS build the user saw (when required) so a server-side
    // cycle refresh cannot silently launch a different build.
    const osBuild = this.effectiveOsBuild();
    // Always name the presets the user confirmed, even when every box is
    // checked, so a newer server-side checklist cannot launch a different set.
    const presetIds = this.chosenPresets().map(preset => preset.presetId);
    const testBuildOverrides = this.chosenTestBuildOverrides(presetIds);
    this.launchedAttemptCount.set(presetIds.length);

    this.dashboardService
      .launchAssignmentPresets({
        assignmentId: this.assignment.assignmentId,
        selection: 'ALL',
        osBuild,
        pool: this.selectedPool().trim(),
        confirmSupplemental:
          this.requiresSupplementalConfirm() && this.confirmSupplemental(),
        presetIds,
        ...(Object.keys(testBuildOverrides).length ? {testBuildOverrides} : {}),
      })
      .pipe(
        finalize(() => {
          this.isSubmitting.set(false);
          this.setDisableClose(false);
          if (resumeResolution && !this.destroyed && !this.result()) {
            this.requestTestBuildResolution(true);
          }
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: res => {
          this.result.set(res);
          this.scheduleFocus();
        },
        error: err => this.handleSubmitError(err),
      });
  }

  private handleSubmitError(err: unknown): void {
    this.lastResolvedOsBuild = null;
    const resolved = resolveLaunchError(
      err,
      this.requiresSupplementalConfirm(),
      RUN_ALL_ERROR_COPY
    );
    if (resolved.promptSupplemental) {
      this.requiresSupplementalConfirm.set(true);
      this.confirmSupplemental.set(false);
    }
    this.errorMessage.set(resolved.message);
    this.errorDetail.set(resolved.detail);
    this.scheduleFocus();
  }

  private scheduleFocus(): void {
    queueMicrotask(() => {
      if (!this.destroyed) {
        this.dialogTitleEl?.nativeElement.focus();
      }
    });
  }

  private isResolutionFrozen(): boolean {
    return this.result() !== null || this.isSubmitting();
  }

  private cancelPendingResolution(): void {
    if (this.pendingResolution()) {
      this.lastResolvedOsBuild = null;
      this.pendingResolution.set(false);
    }
    this.resolveRequests$.next(null);
  }

  private requestTestBuildResolution(immediate: boolean, force = false): void {
    if (!this.hasResolvablePresets || this.isResolutionFrozen()) {
      return;
    }
    const osBuild = this.effectiveOsBuild();
    if (!force && osBuild === this.lastResolvedOsBuild) {
      return;
    }
    this.lastResolvedOsBuild = osBuild;
    this.pendingResolution.set(true);
    this.resolveRequests$.next({osBuild, immediate});
  }

  private loadResolutions(osBuild: string): Observable<void> {
    return defer(() => {
      if (this.isResolutionFrozen()) {
        return EMPTY;
      }
      this.resolvingTestBuilds.set(true);
      this.resolveTestBuildsError.set(false);
      return this.suggestionsService
        .resolvePresetTestBuilds({
          assignmentId: this.assignment.assignmentId,
          osBuild,
        })
        .pipe(
          tap(items => this.applyResolutions(items)),
          catchError(() => {
            // A failed refresh says nothing about eligibility or overrides.
            this.pendingResolution.set(false);
            this.resolveTestBuildsError.set(true);
            return EMPTY;
          }),
          finalize(() => this.resolvingTestBuilds.set(false)),
          map(() => undefined)
        );
    });
  }

  private applyResolutions(items: readonly IPresetTestBuildResolution[]): void {
    this.pendingResolution.set(false);
    if (this.isResolutionFrozen()) {
      return;
    }
    this.resolveTestBuildsError.set(false);
    if (items.length === 0 && this.resolutionsById().size === 0) {
      return;
    }
    const prevRunnableIds = new Set(
      this.runnablePresets().map(preset => preset.presetId)
    );
    const nextMap = new Map<string, IPresetTestBuildResolution>();
    for (const item of items) {
      nextMap.set(item.presetId, item);
    }
    const previousChoices = this.chosenPresets();
    this.resolutionsById.set(nextMap);
    const eligible = new Set(this.runnablePresets().map(p => p.presetId));
    const removed = previousChoices.filter(p => !eligible.has(p.presetId));
    if (removed.length) {
      this.demoted.update(rows => [...rows, ...removed]);
    }
    // A demoted OS preset may be runnable again on the assignment build.
    // Do not auto-select it and bounce between that and the edited build.
    if (!this.osBuildRequired()) {
      for (const preset of previousChoices) {
        if (preset.requiresOsBuild) {
          this.excludedFromAutoSelection.add(preset.presetId);
        }
      }
    }
    this.reconcileTestBuildStates();
    const promoted = this.runnablePresets().filter(
      preset =>
        !prevRunnableIds.has(preset.presetId) &&
        !this.excludedFromAutoSelection.has(preset.presetId) &&
        (!this.hasExplicitPreselection ||
          this.initialPreselectedIds.has(preset.presetId))
    );
    const chosen = new Set(this.chosenPresets().map(p => p.presetId));
    for (const preset of promoted) {
      chosen.add(preset.presetId);
    }
    this.setChosen(chosen);
    if (this.runnablePresets().length >= 2 || chosen.size === 0) {
      this.selectionModeLatched.set(true);
    }
    this.requestTestBuildResolution(true);
  }

  /** A changed or hidden picker must not keep stale validation or IDs. */
  private reconcileTestBuildStates(): void {
    const retained = new Map<string, ITestBuildFieldState>();
    for (const [id, state] of this.testBuildStatesById()) {
      const res = this.resolutionsById().get(id);
      if (!state.value) {
        continue;
      }
      const previous = state.resolution?.input;
      const current = res?.input;
      if (
        hasTestBuildPicker(res) &&
        current &&
        current.kind === previous?.kind &&
        (current.kind !== 'drive_archive' ||
          (previous.kind === 'drive_archive' &&
            current.driveType === previous.driveType))
      ) {
        retained.set(id, state);
      } else {
        this.clearedOverrides.update(ids => [...ids, id]);
      }
    }
    this.testBuildStatesById.set(retained);
  }

  private setDisableClose(disabled: boolean): void {
    if (this.dialogRef) {
      this.dialogRef.disableClose = disabled;
    }
  }
}
