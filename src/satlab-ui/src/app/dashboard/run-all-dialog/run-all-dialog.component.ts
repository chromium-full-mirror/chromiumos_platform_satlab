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
import {finalize} from 'rxjs';
import {IDut} from '../../models/dut';
import {
  formatDeviceKey,
  IAssignmentView,
  ILaunchAssignmentPresetsResult,
  IPresetView,
} from '../../models/presets';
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
import {
  classifyAssignmentPresets,
  countExcludedPresets,
  EXCLUDED_COUNT_LABELS,
  formatExcludedSummary,
  formatFailureParts,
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
  private readonly dialogRef = inject(MatDialogRef<RunAllDialogComponent>, {
    optional: true,
  });
  private destroyed = false;

  protected readonly assignment: IAssignmentView;
  protected readonly availablePools: readonly string[];
  protected readonly availableDuts: readonly IDut[];
  protected readonly dutsLoading: boolean;
  /** DUT list failure from the page, with what to do about it here. */
  protected readonly dutsErrorWarning: string;
  protected readonly dutsListUnavailable: boolean;
  protected readonly deviceLabel: string;
  protected readonly osBuildHint: string;
  protected readonly runnablePresets: readonly IPresetView[];
  protected readonly individualSkippedPresets: readonly ISkippedPresetItem[];
  protected readonly unsupportedPresets: readonly ISkippedPresetItem[];
  protected readonly hasExcludedPresets: boolean;
  protected readonly excludedLabels = EXCLUDED_COUNT_LABELS;
  protected readonly excludedSummaryText: string;
  /**
   * Whether runnable presets can be individually chosen (2 or more). The card
   * only offers Run all with 2 or more eligible presets, so the single-preset
   * layout is a defensive fallback for direct or future callers.
   */
  protected readonly isChoosable: boolean;
  private readonly presetsById = new Map<string, IPresetView>();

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
    return this.runnablePresets.filter(preset => chosen.has(preset.presetId));
  });

  protected readonly allChosen = computed<boolean>(
    () => this.chosenPresets().length === this.runnablePresets.length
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
      {
        runnable: this.runnablePresets,
        individualSkipped: this.individualSkippedPresets,
        unsupported: this.unsupportedPresets,
      },
      this.chosenPresetIds(),
      this.result()?.skippedPresetIds ?? []
    )
  );

  protected readonly runnableCountText = computed<string>(() =>
    this.isChoosable
      ? `${this.chosenPresets().length} of ${this.runnablePresets.length}`
      : String(this.runnablePresets.length)
  );

  /** True when at least one chosen preset provisions an OS. */
  protected readonly osBuildRequired = computed<boolean>(() =>
    this.chosenPresets().some(preset => preset.requiresOsBuild)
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
      this.osBuildRequired() &&
      isOsBuildOverride(this.osBuild(), this.assignment.osBuild)
  );

  protected readonly canSubmit = computed<boolean>(() => {
    if (
      this.isSubmitting() ||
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
    return true;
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

    const {runnable, individualSkipped, unsupported} =
      classifyAssignmentPresets(this.assignment, this.presetsById);
    this.runnablePresets = runnable;
    this.isChoosable = runnable.length >= 2;
    const runnableIds = runnable.map(preset => preset.presetId);
    const preselected = new Set(data.selectedPresetIds ?? []);
    const initialIds = runnableIds.filter(id => preselected.has(id));
    this.chosenPresetIds.set(
      new Set(initialIds.length > 0 ? initialIds : runnableIds)
    );
    this.individualSkippedPresets = individualSkipped;
    this.unsupportedPresets = unsupported;
    this.hasExcludedPresets =
      individualSkipped.length > 0 || unsupported.length > 0;
    this.excludedSummaryText = formatExcludedSummary(
      individualSkipped.length,
      unsupported.length
    );

    if (runnable.some(preset => preset.requiresOsBuild)) {
      this.osBuild.set((this.assignment.osBuild ?? '').trim());
    }
    if (this.availablePools.length === 1) {
      this.selectedPool.set(this.availablePools[0]);
    }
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

  protected toggleChosen(preset: IPresetView): void {
    const next = new Set(this.chosenPresetIds());
    if (!next.delete(preset.presetId)) {
      next.add(preset.presetId);
    }
    this.chosenPresetIds.set(next);
  }

  /** Selects every runnable preset, or clears all when all are chosen. */
  protected toggleAllChosen(): void {
    this.chosenPresetIds.set(
      new Set(
        this.allChosen()
          ? []
          : this.runnablePresets.map(preset => preset.presetId)
      )
    );
  }

  protected toggleExcludedDetails(): void {
    this.showExcludedDetails.update(expanded => !expanded);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
  }

  protected resetOsBuild(): void {
    this.osBuild.set((this.assignment.osBuild ?? '').trim());
    this.osBuildField?.focusInputQuietly();
  }

  protected submit(): void {
    if (!this.canSubmit()) {
      return;
    }
    this.isSubmitting.set(true);
    this.errorMessage.set('');
    this.errorDetail.set('');
    this.setDisableClose(true);
    this.dialogTitleEl?.nativeElement.focus();

    // Always send the OS build the user saw (when required) so a server-side
    // cycle refresh cannot silently launch a different build.
    const osBuild = this.osBuildRequired() ? this.osBuild().trim() : '';
    // Always name the presets the user confirmed, even when every box is
    // checked, so a newer server-side checklist cannot launch a different set.
    const presetIds = this.chosenPresets().map(preset => preset.presetId);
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
      })
      .pipe(
        finalize(() => {
          this.isSubmitting.set(false);
          this.setDisableClose(false);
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

  private setDisableClose(disabled: boolean): void {
    if (this.dialogRef) {
      this.dialogRef.disableClose = disabled;
    }
  }
}
