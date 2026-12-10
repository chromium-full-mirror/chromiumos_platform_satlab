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
  getBulkSkipReason,
  getNonLaunchableReason,
  IAssignmentView,
  ILaunchAssignmentPresetsResult,
  IPresetView,
  isBulkLaunchable,
  toSafeHttpsUrl,
} from '../../models/presets';
import {PresetsDashboardService} from '../../services/presets-dashboard.service';
import {BuildAutocompleteFieldComponent} from '../build-autocomplete-field/build-autocomplete-field.component';
import {collectUniqueOsTargets} from '../build-autocomplete-field/build-autocomplete-helpers';
import {
  formatLuciBuildLabel,
  formatPoolOptionLabel,
  IDutDialogContext,
  isOsBuildOverride,
  isSupplementalConfirmationError,
} from '../dialog-helpers';
import {extractErrorMessage} from '../error-helpers';

const STATE_LABELS: ReadonlyMap<string, string> = new Map([
  ['ACTIVE', 'Active'],
  ['COMPLETED', 'Completed'],
  ['UPCOMING', 'Upcoming'],
]);

const RUN_ALL_FALLBACK_ERROR = 'Failed to launch assignment presets.';
const SUPPLEMENTAL_NOW_REQUIRED_MESSAGE =
  'This checklist was completed while this dialog was open. Confirm ' +
  'supplemental runs below to launch anyway.';

/**
 * Words that follow "pool" in prose ("pool is required", "POOL preset does
 * not accept ...") and must never be highlighted as a pool name.
 */
const POOL_STOPWORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'and',
  'are',
  'be',
  'cannot',
  'does',
  'empty',
  'for',
  'is',
  'missing',
  'must',
  'name',
  'not',
  'of',
  'or',
  'preset',
  'presets',
  'required',
  'specified',
  'the',
  'to',
  'was',
  'were',
]);

/**
 * A pool identifier; may contain dots but never ends with one, so sentence
 * punctuation ("... in pool foo.") is not highlighted.
 */
const POOL_ID_PATTERN = '[A-Za-z0-9_-](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?';
/** `pool "name"` or `pool 'name'` (optionally `pool: "name"`). */
const QUOTED_POOL_RE = /^(.*?\bpool\s*[=:]?\s*)(["'])([^"']+)\2(.*)$/i;
/** `pool=name` or `pool: name`. */
const EXPLICIT_POOL_RE = new RegExp(
  String.raw`^(.*?\bpool\s*[=:]\s*)(${POOL_ID_PATTERN})(.*)$`,
  'i'
);
/** `in pool name` or `matching pool name`. */
const IN_POOL_RE = new RegExp(
  String.raw`^(.*?\b(?:in|matching)\s+pool\s+)(${POOL_ID_PATTERN})(.*)$`,
  'i'
);
/** Any other `pool name` (still skipping English stopwords). */
const BARE_POOL_RE = new RegExp(
  String.raw`^(.*?\bpool\s+)(${POOL_ID_PATTERN})(.*)$`,
  'i'
);

export interface IRunAllDialogData
  extends Omit<IDutDialogContext, 'availableDuts'> {
  readonly assignment: IAssignmentView;
  readonly availableDuts?: readonly IDut[];
  /** Presets selected on the checklist card; empty or absent means all. */
  readonly selectedPresetIds?: readonly string[];
}

interface ISkippedPresetItem {
  readonly preset: IPresetView;
  readonly reason: string;
}

interface IExcludedCounts {
  readonly notIncluded: number;
  readonly unsupported: number;
}

interface IFailureDisplayParts {
  readonly presetName: string;
  readonly beforeCode: string;
  readonly codeToken: string;
  readonly afterCode: string;
}

interface IClassifiedPresets {
  readonly runnable: IPresetView[];
  readonly individualSkipped: ISkippedPresetItem[];
  readonly unsupported: ISkippedPresetItem[];
}

function classifyAssignmentPresets(
  assignment: IAssignmentView,
  presetsById: Map<string, IPresetView>
): IClassifiedPresets {
  const runnable: IPresetView[] = [];
  const individualSkipped: ISkippedPresetItem[] = [];
  const unsupported: ISkippedPresetItem[] = [];
  for (const preset of assignment.presets) {
    presetsById.set(preset.presetId, preset);
    if (isBulkLaunchable(preset)) {
      runnable.push(preset);
    } else if (!preset.launchable) {
      unsupported.push({
        preset,
        reason: getNonLaunchableReason(assignment, preset),
      });
    } else {
      individualSkipped.push({
        preset,
        reason: getBulkSkipReason(preset) ?? 'Skipped in bulk launch',
      });
    }
  }
  return {runnable, individualSkipped, unsupported};
}

function formatExcludedSummary(
  individualCount: number,
  unsupportedCount: number
): string {
  const summaryParts: string[] = [];
  if (individualCount > 0) {
    summaryParts.push(`${individualCount} run individually`);
  }
  if (unsupportedCount > 0) {
    summaryParts.push(`${unsupportedCount} unsupported`);
  }
  return summaryParts.join(' \u00b7 ');
}

@Component({
  selector: 'app-run-all-dialog',
  standalone: true,
  imports: [
    BuildAutocompleteFieldComponent,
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
  protected readonly dutsError: string | null;
  protected readonly deviceLabel: string;
  protected readonly stateLabel: string;
  protected readonly runnablePresets: readonly IPresetView[];
  protected readonly individualSkippedPresets: readonly ISkippedPresetItem[];
  protected readonly unsupportedPresets: readonly ISkippedPresetItem[];
  protected readonly hasExcludedPresets: boolean;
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

  /** Number of presets sent in the last launch request. */
  private readonly launchedAttemptCount = signal<number>(0);

  /**
   * Result counts of presets left out of the launch, independent of which
   * presets were chosen: the pre-flight "run individually" and unsupported
   * lists, plus any other preset the server skipped (unknown IDs, or presets a
   * newer checklist no longer runs together) as "not included".
   */
  protected readonly resultExcludedCounts = computed<IExcludedCounts>(() => {
    const unsupported = new Set(
      this.unsupportedPresets.map(item => item.preset.presetId)
    );
    const notIncluded = new Set(
      [
        ...this.individualSkippedPresets.map(item => item.preset.presetId),
        ...(this.result()?.skippedPresetIds ?? []),
      ].filter(id => !unsupported.has(id))
    );
    return {notIncluded: notIncluded.size, unsupported: unsupported.size};
  });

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
    const attempted = this.launchedAttemptCount();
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
    this.dutsError = data.dutsError || null;
    this.deviceLabel = formatDeviceKey(
      this.assignment.board,
      this.assignment.model
    );
    this.stateLabel =
      STATE_LABELS.get(this.assignment.state) ??
      (this.assignment.state || 'Unknown');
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
    const colonIdx = rawError.indexOf(':');
    let presetName = '';
    let detail = rawError;
    if (colonIdx > 0) {
      const prefix = rawError.slice(0, colonIdx).trim();
      const preset = this.presetsById.get(prefix);
      if (preset) {
        presetName = preset.displayName;
        detail = rawError.slice(colonIdx + 1).trim();
      }
    }
    const quoted = detail.match(QUOTED_POOL_RE);
    if (quoted) {
      return {
        presetName,
        beforeCode: quoted[1],
        codeToken: quoted[3],
        afterCode: quoted[4],
      };
    }
    for (const re of [EXPLICIT_POOL_RE, IN_POOL_RE, BARE_POOL_RE]) {
      const match = detail.match(re);
      if (match && !POOL_STOPWORDS.has(match[2].toLowerCase())) {
        return {
          presetName,
          beforeCode: match[1],
          codeToken: match[2],
          afterCode: match[3],
        };
      }
    }
    return {
      presetName,
      beforeCode: detail,
      codeToken: '',
      afterCode: '',
    };
  }

  protected safeLink(url: string): string | null {
    return toSafeHttpsUrl(url);
  }

  protected formatBuildLink(safeUrl: string): string {
    return formatLuciBuildLabel(safeUrl);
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
    if (
      !this.requiresSupplementalConfirm() &&
      isSupplementalConfirmationError(err)
    ) {
      this.requiresSupplementalConfirm.set(true);
      this.confirmSupplemental.set(false);
      this.errorMessage.set(SUPPLEMENTAL_NOW_REQUIRED_MESSAGE);
    } else {
      this.errorMessage.set(extractErrorMessage(err, RUN_ALL_FALLBACK_ERROR));
    }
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
