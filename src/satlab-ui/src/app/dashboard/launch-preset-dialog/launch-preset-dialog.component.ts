import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  ElementRef,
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
import {finalize, Observable} from 'rxjs';
import {
  formatDeviceKey,
  IDutLaunchProgress,
  ILaunchPresetParams,
  ILaunchPresetResult,
  trimText,
} from '../../models/presets';
import {PresetsDashboardService} from '../../services/presets-dashboard.service';
import {BuildAutocompleteFieldComponent} from '../build-autocomplete-field/build-autocomplete-field.component';
import {BuildLinkChipComponent} from '../build-link-chip/build-link-chip.component';
import * as dialogHelpers from '../dialog-helpers';
import {ILaunchPresetDialogData} from '../dialog-helpers';
import {FirmwareAutocompleteFieldComponent} from '../firmware-autocomplete-field/firmware-autocomplete-field.component';
import {createFirmwareOverrideState} from '../firmware-autocomplete-field/firmware-override-state';
import {TechnicalDetailsComponent} from '../technical-details/technical-details.component';
import {
  buildPresetLaunchDetails,
  formatResolvedTestBuildDetail,
} from '../technical-details/technical-details-helpers';
import {explicitTestBuild} from '../test-build-field/test-build-choice';
import {TestBuildFieldComponent} from '../test-build-field/test-build-field.component';
import {ITestBuildFieldState} from '../test-build-field/test-build-helpers';
import {LabqualDutResultsComponent} from './labqual-dut-results.component';
import * as labqualHelpers from './labqual-helpers';

export {ILaunchPresetDialogData};

@Component({
  selector: 'app-launch-preset-dialog',
  standalone: true,
  imports: [
    BuildAutocompleteFieldComponent,
    BuildLinkChipComponent,
    CommonModule,
    FirmwareAutocompleteFieldComponent,
    FormsModule,
    LabqualDutResultsComponent,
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
  templateUrl: './launch-preset-dialog.component.html',
  styleUrls: ['./launch-preset-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LaunchPresetDialogComponent implements OnDestroy {
  @ViewChild('dialogHeading') private dialogTitleEl?: ElementRef<HTMLElement>;
  @ViewChild('osBuildField')
  private osBuildField?: BuildAutocompleteFieldComponent;
  @ViewChild('firmwareField')
  private firmwareField?: FirmwareAutocompleteFieldComponent;
  @ViewChild(LabqualDutResultsComponent)
  private dutResultsComp?: LabqualDutResultsComponent;

  private readonly destroyRef = inject(DestroyRef);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly dashboardService = inject(PresetsDashboardService);
  private readonly dialogRef = inject(
    MatDialogRef<LaunchPresetDialogComponent>,
    {optional: true}
  );
  private readonly data = inject<ILaunchPresetDialogData>(MAT_DIALOG_DATA);
  private destroyed = false;

  protected readonly assignment = this.data.assignment;
  protected readonly preset = this.data.preset;
  protected readonly availablePools = this.data.availablePools;
  protected readonly availableDuts = dialogHelpers.sortDutsReadyFirst(
    this.data.availableDuts
  );
  protected readonly dutsLoading = Boolean(this.data.dutsLoading);
  protected readonly dutsError = this.data.dutsError || null;

  protected readonly deviceLabel = formatDeviceKey(
    this.assignment.board,
    this.assignment.model
  );
  private readonly initialSelections = dialogHelpers.resolveInitialSelections(
    this.data,
    this.availableDuts
  );

  protected readonly selectedPool = signal(this.initialSelections.pool);
  protected readonly selectedDut = signal(this.initialSelections.dut);
  protected readonly selectedDuts = signal<string[]>(
    this.initialSelections.duts
  );
  protected readonly manualLabqualDuts = signal('');
  protected readonly osBuild = signal(this.initialSelections.osBuild);
  private readonly hasEditedOsBuild = signal(false);
  protected readonly testBuild = signal('');
  protected readonly testBuildState = signal<ITestBuildFieldState | null>(null);
  protected readonly confirmSupplemental = signal(false);
  protected readonly requiresSupplementalConfirm = signal(
    this.assignment.state === 'COMPLETED'
  );
  protected readonly isSubmitting = signal(false);
  protected readonly errorMessage = signal('');
  /** Raw message behind `errorMessage`, shown only in Technical details. */
  private readonly errorDetail = signal('');
  protected readonly result = signal<ILaunchPresetResult | null>(null);
  protected readonly labqualRows = signal<readonly IDutLaunchProgress[]>([]);

  protected readonly isLabqual = this.preset.tab === 'LABQUAL';
  protected readonly firmware = createFirmwareOverrideState(
    this.isLabqual ? this.preset.firmwareVersion : ''
  );
  protected readonly isSingleDut = !this.isLabqual && this.preset.singleDut;
  protected readonly needsPool = !this.isLabqual;
  protected readonly showOsBuildInput =
    this.isLabqual || this.preset.requiresOsBuild;
  protected readonly osBuildRequired =
    !this.isLabqual && this.preset.requiresOsBuild;
  // Static NONE can still resolve to a required STS architecture picker.
  protected readonly showTestBuildInput = !this.isLabqual;
  protected readonly testBuildRequired = computed(
    () =>
      this.showTestBuildInput &&
      (this.testBuildState()?.required ?? this.preset.testBuild === 'REQUIRED')
  );
  protected readonly osTargets: readonly string[] = trimText(
    this.preset.osTarget
  )
    ? [trimText(this.preset.osTarget)]
    : [];
  protected readonly osBuildHint = dialogHelpers.formatOsBuildHint(
    this.assignment.osBuild,
    this.isLabqual
  );
  protected readonly dutOptionLabel = dialogHelpers.formatDutOptionLabel;
  protected readonly formatDutsError = dialogHelpers.formatDutsErrorWarning;

  protected readonly poolOptions = computed(() =>
    this.isSingleDut
      ? dialogHelpers.getDutPools(
          this.availableDuts.find(d => d.hostname === this.selectedDut().trim())
        )
      : this.availablePools
  );

  protected readonly isOsBuildOverridden = computed(
    () =>
      this.showOsBuildInput &&
      dialogHelpers.isOsBuildOverride(this.osBuild(), this.assignment.osBuild)
  );
  /** Amber, non-blocking warning when the chosen DUTs or pool are not ready. */
  protected readonly readinessWarning = computed(() =>
    dialogHelpers.formatDutReadinessWarning(
      this.availableDuts,
      this.isLabqual ? this.selectedDuts() : [this.selectedDut()],
      this.selectedPool()
    )
  );
  protected readonly technicalRows = computed(() =>
    buildPresetLaunchDetails(this.assignment, this.preset, {
      result: this.result(),
      labqualRows: this.labqualRows(),
      errorDetail: this.errorDetail(),
      firmwareOverride: this.firmware.effectiveOverride(),
    })
  );
  protected readonly showResults = computed(
    () => this.result() !== null || this.labqualRows().length > 0
  );
  protected readonly labqualLaunchedCount = computed(
    () => this.labqualRows().filter(r => r.state === 'launched').length
  );
  protected readonly canResumeLabqual = computed(
    () =>
      !this.isSubmitting() &&
      labqualHelpers.hasPendingLabqualRow(this.labqualRows())
  );
  protected readonly retryDisabled = computed(
    () =>
      Boolean(this.firmware.error()) ||
      labqualHelpers.isLabqualRetryDisabled(
        this.isSubmitting(),
        this.labqualRows(),
        this.requiresSupplementalConfirm(),
        this.confirmSupplemental()
      )
  );
  protected readonly dialogTitle = computed(() =>
    labqualHelpers.computeLaunchDialogTitle(
      this.preset.displayName,
      this.result(),
      this.labqualRows(),
      this.isSubmitting()
    )
  );
  protected readonly canSubmit = computed(() => {
    const rows = this.labqualRows();
    if (
      this.isSubmitting() ||
      this.result() !== null ||
      (rows.length > 0 && !labqualHelpers.hasPendingLabqualRow(rows)) ||
      (this.requiresSupplementalConfirm() && !this.confirmSupplemental())
    ) {
      return false;
    }
    return (
      (!this.isLabqual || this.selectedDuts().length > 0) &&
      (!this.isSingleDut || Boolean(this.selectedDut().trim())) &&
      (!this.needsPool || Boolean(this.selectedPool().trim())) &&
      (!this.osBuildRequired || Boolean(this.osBuild().trim())) &&
      (!this.testBuildState()?.loading ||
        (!this.hasEditedOsBuild() &&
          this.preset.testBuild !== 'REQUIRED' &&
          !this.testBuildState()?.resolution)) &&
      this.testBuildState()?.isValid !== false &&
      (!this.testBuildRequired() ||
        (this.testBuildState()?.resolution?.allowOverride !== false &&
          Boolean(this.testBuild().trim()))) &&
      !this.firmware.error()
    );
  });

  ngOnDestroy(): void {
    this.destroyed = true;
  }

  protected readonly poolOptionLabel = (pool: string): string =>
    dialogHelpers.formatPoolOptionLabel(pool, this.availableDuts);

  protected resolvedTestBuildLabel(res: ILaunchPresetResult): string {
    return formatResolvedTestBuildDetail(
      res.resolvedTestBuild,
      res.resolvedTestBuildName
    );
  }

  protected onOsBuildChange(value: string): void {
    // An edit can interrupt the initial lookup before a default is available.
    if (value.trim() !== this.osBuild().trim()) {
      this.hasEditedOsBuild.set(true);
    }
    this.osBuild.set(value);
  }

  protected resetOsBuild(): void {
    this.onOsBuildChange((this.assignment.osBuild ?? '').trim());
    this.osBuildField?.focusInputQuietly();
  }

  protected resetFirmware(): void {
    this.firmware.reset();
    this.firmwareField?.focusInputQuietly();
  }

  protected onSingleDutChange(hostname: string): void {
    this.selectedDut.set(hostname);
    if (this.availableDuts.length > 0) {
      this.selectedPool.set(
        dialogHelpers.resolveSingleDutPool(
          this.poolOptions(),
          this.selectedPool()
        )
      );
    }
  }

  protected onManualLabqualDutsChange(value: string): void {
    this.manualLabqualDuts.set(value);
    this.selectedDuts.set(labqualHelpers.parseHostnames(value));
  }

  protected submit(): void {
    if (!this.canSubmit()) {
      return;
    }
    if (this.isLabqual) {
      const prior = this.labqualRows();
      this.runLaunchCall(
        this.dashboardService.launchPresetSequentially(
          this.buildLaunchParams(),
          labqualHelpers.selectLabqualTargets(prior, this.selectedDuts())
        )
      ).subscribe({
        next: batch =>
          this.applyLabqualTransition(
            labqualHelpers.resolveLabqualBatchUpdate(
              prior,
              batch,
              this.requiresSupplementalConfirm()
            )
          ),
        complete: () => this.scheduleFocus(),
      });
      return;
    }
    this.runLaunchCall(
      this.dashboardService.launchPreset(this.buildLaunchParams())
    ).subscribe({
      next: res => {
        this.result.set(res);
        this.scheduleFocus();
      },
      error: err => this.handleSingleError(err),
    });
  }

  protected retryLabqualDut(dutHostname: string): void {
    if (this.retryDisabled()) {
      return;
    }
    this.labqualRows.update(rows =>
      labqualHelpers.patchDutRow(rows, {dutHostname, state: 'launching'})
    );
    this.runLaunchCall(
      this.dashboardService.launchPreset(this.buildLaunchParams(dutHostname))
    ).subscribe({
      next: res => {
        this.labqualRows.update(rows =>
          labqualHelpers.markDutLaunched(rows, dutHostname, res)
        );
        this.scheduleFocus();
      },
      error: err =>
        this.applyLabqualTransition(
          labqualHelpers.resolveLabqualRetryFailure(
            this.labqualRows(),
            dutHostname,
            err,
            this.requiresSupplementalConfirm()
          ),
          dutHostname
        ),
    });
  }

  private runLaunchCall<T>(obs$: Observable<T>): Observable<T> {
    this.isSubmitting.set(true);
    this.errorMessage.set('');
    this.errorDetail.set('');
    this.dialogTitleEl?.nativeElement.focus();
    if (this.dialogRef) {
      this.dialogRef.disableClose = true;
    }
    return obs$.pipe(
      finalize(() => {
        this.isSubmitting.set(false);
        if (this.dialogRef) {
          this.dialogRef.disableClose = false;
        }
      }),
      takeUntilDestroyed(this.destroyRef)
    );
  }

  private handleSingleError(err: unknown): void {
    const resolved = dialogHelpers.resolveLaunchError(
      err,
      this.requiresSupplementalConfirm()
    );
    if (resolved.promptSupplemental) {
      this.requiresSupplementalConfirm.set(true);
      this.confirmSupplemental.set(false);
    }
    this.errorMessage.set(resolved.message);
    this.errorDetail.set(resolved.detail);
    this.scheduleFocus();
  }

  private applyLabqualTransition(
    transition: labqualHelpers.ILabqualTransition,
    focusTarget?: string
  ): void {
    const wasShowing = this.showResults();
    if (transition.promptSupplemental) {
      this.requiresSupplementalConfirm.set(true);
      this.confirmSupplemental.set(false);
      this.errorMessage.set(dialogHelpers.SUPPLEMENTAL_NOW_REQUIRED_MESSAGE);
    }
    this.labqualRows.set(transition.rows);
    if (focusTarget || (!wasShowing && this.showResults())) {
      this.scheduleFocus(focusTarget);
    }
  }

  private scheduleFocus(dutToRetry?: string): void {
    queueMicrotask(() => {
      if (this.destroyed) {
        return;
      }
      if (dutToRetry) {
        this.cdr.detectChanges();
        if (this.dutResultsComp?.focusRetry(dutToRetry)) {
          return;
        }
      }
      this.dialogTitleEl?.nativeElement.focus();
    });
  }

  private buildLaunchParams(dutHostname = ''): ILaunchPresetParams {
    const allowOverride =
      this.testBuildState()?.resolution?.allowOverride ??
      this.preset.testBuild !== 'NONE';
    const params = dialogHelpers.buildPresetLaunchParams({
      assignment: this.assignment,
      preset: this.preset,
      dutHostname: dialogHelpers.resolveTargetDut(
        this.isLabqual,
        this.isSingleDut,
        dutHostname,
        this.selectedDut()
      ),
      osBuild: this.showOsBuildInput ? this.osBuild() : '',
      testBuild:
        this.showTestBuildInput && allowOverride ? this.testBuild() : '',
      pool: this.needsPool ? this.selectedPool() : '',
      confirmSupplemental:
        this.requiresSupplementalConfirm() && this.confirmSupplemental(),
      firmwareVersion: this.firmware.effectiveOverride(),
    });
    const override = explicitTestBuild(this.testBuildState());
    return override && params.testBuild === override.testBuild
      ? {...params, ...override}
      : params;
  }
}
