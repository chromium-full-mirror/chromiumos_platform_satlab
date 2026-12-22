import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  EventEmitter,
  inject,
  input,
  untracked,
  Input,
  OnChanges,
  Output,
  signal,
  ViewChild,
} from '@angular/core';
import {MatFormFieldModule} from '@angular/material/form-field';
import {MatIconModule} from '@angular/material/icon';
import {MatInputModule} from '@angular/material/input';
import {MatProgressSpinnerModule} from '@angular/material/progress-spinner';
import {
  IAndroidBuildInput,
  IDriveArchiveInput,
  IPresetTestBuildInput,
  IPresetTestBuildResolution,
  trimText,
} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {BuildAutocompleteFieldComponent} from '../build-autocomplete-field/build-autocomplete-field.component';
import {DriveArchiveFieldComponent} from './drive-archive-field.component';
import {
  availableInputs,
  evaluateChoice,
  initialChoice,
  ITestBuildChoice,
  reconcileChoice,
  testBuildSummary,
} from './test-build-choice';
import {
  ITestTargetsState,
  TestBuildOptionsComponent,
} from './test-build-options.component';
import {TestBuildController} from './test-build-controller';
import {
  areTestBuildFieldStatesEqual,
  formatResolvedTestBuildHint,
  formatTestBuildOverrideLabel,
  isTestBuildOverridden,
  ITestBuildFieldState,
  resolveDriveDisplayText,
} from './test-build-helpers';

let nextEditorId = 0;

@Component({
  selector: 'app-test-build-field',
  standalone: true,
  imports: [
    CommonModule,
    BuildAutocompleteFieldComponent,
    DriveArchiveFieldComponent,
    TestBuildOptionsComponent,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './test-build-field.component.html',
  styleUrls: ['./test-build-field.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TestBuildFieldComponent implements OnChanges {
  @ViewChild(TestBuildOptionsComponent)
  private optionsField?: TestBuildOptionsComponent;
  @ViewChild('sourceGroup') private sourceGroup?: ElementRef<HTMLElement>;
  @ViewChild('androidField')
  private androidField?: BuildAutocompleteFieldComponent;
  @ViewChild(DriveArchiveFieldComponent)
  private driveField?: DriveArchiveFieldComponent;
  @ViewChild('manualInput')
  private manualInputEl?: ElementRef<HTMLInputElement>;

  private readonly controller = new TestBuildController(
    inject(PresetBuildSuggestionsService),
    inject(DestroyRef)
  );

  /** A batch already supplies its own per-row disclosure. */
  readonly collapsible = input(false);
  protected readonly editorId = `test-build-editor-${++nextEditorId}`;
  protected readonly expanded = signal(false);
  protected readonly canCollapse = computed(() => {
    const res = this.resolution();
    return (
      this.collapsible() && !!res?.allowOverride && !!res.input && !res.required
    );
  });
  protected readonly showEditor = computed(
    () => !this.canCollapse() || this.expanded()
  );
  protected readonly summary = computed(() => {
    const state = this.fieldState();
    return (
      testBuildSummary(state.resolution ?? undefined, state) ||
      'Use preset default'
    );
  });

  @Input({required: true}) assignmentId = '';
  @Input({required: true}) presetId = '';
  @Input() osBuild = '';
  @Input() board = '';
  @Input() model = '';
  @Input() value = '';
  @Input() savedChoice?: ITestBuildChoice;
  /** Requirement state used before resolution finishes or if resolution fails. */
  @Input() fallbackRequired = false;
  @Input() allowManualFallback = true;
  @Input() label = 'Test build';
  /** When provided, the parent owns resolution and retries for the batch. */
  @Input() preResolved?: IPresetTestBuildResolution;
  @Output() readonly retryBatch = new EventEmitter<void>();

  @Output() readonly valueChange = new EventEmitter<string>();
  @Output() readonly stateChange = new EventEmitter<ITestBuildFieldState>();

  protected readonly ctrlState = this.controller.state;
  protected readonly valueSig = signal('');
  private readonly fallbackRequiredSig = signal(false);
  private lastEmittedState: ITestBuildFieldState | null = null;

  protected readonly resolution = computed(() => this.ctrlState().resolution);
  protected readonly choice = signal<ITestBuildChoice | undefined>(undefined);
  protected readonly choiceCleared = signal(false);
  protected readonly inputs = computed(() =>
    availableInputs(this.resolution())
  );
  protected readonly options = computed(() =>
    evaluateChoice(
      this.resolution(),
      this.choice(),
      this.trimmedValue(),
      this.fallbackRequiredSig()
    )
  );
  protected readonly androidInput = computed<IAndroidBuildInput | null>(() => {
    const input = this.options().input;
    return input?.kind === 'android_build' ? input : null;
  });
  protected readonly driveInput = computed<IDriveArchiveInput | null>(() => {
    const input = this.options().input;
    return input?.kind === 'drive_archive' ? input : null;
  });
  protected readonly isReadOnly = computed(() => {
    const res = this.resolution();
    return res !== null && res.input === null && !res.allowOverride;
  });
  protected readonly isRequired = computed(() => this.options().required);
  protected readonly trimmedValue = computed(() => trimText(this.valueSig()));
  protected readonly hasValue = computed(() => this.trimmedValue() !== '');
  protected readonly isOverridden = computed(() =>
    isTestBuildOverridden(
      this.trimmedValue(),
      this.resolution(),
      this.fallbackRequiredSig()
    )
  );
  protected readonly defaultBuildId = computed(() =>
    this.choice() ? '' : trimText(this.resolution()?.defaultBuild.buildId)
  );
  protected readonly defaultHint = computed(() => {
    const options = this.options();
    if (options.targetRequired && !options.active?.target) {
      return 'Select a test target for this build.';
    }
    if (this.choice()) {
      if (this.hasValue()) {
        return '';
      }
      return this.driveInput()
        ? 'Select an archive or enter a Drive file ID.'
        : 'Select or enter a build ID to use these settings.';
    }
    return formatResolvedTestBuildHint(
      this.resolution(),
      this.fallbackRequiredSig()
    );
  });
  protected readonly overrideLabel = computed(() =>
    formatTestBuildOverrideLabel(this.resolution())
  );
  protected readonly warnings = computed(
    () => this.resolution()?.warnings ?? []
  );
  /** Current effective state snapshot (mirrors `stateChange` emissions). */
  readonly fieldState = computed<ITestBuildFieldState>(() => {
    const value = this.trimmedValue();
    const required = this.isRequired();
    const ctrl = this.ctrlState();
    const drive = this.driveInput();
    const issue = this.options().issue;
    const blockedByError = ctrl.error && !!this.resolution();
    const label = drive
      ? resolveDriveDisplayText({
          value,
          selectedFile: null,
          files: ctrl.driveFiles,
          variants: drive.pinnedVariants,
        })
      : value;
    return {
      value,
      ...(label !== value ? {displayName: label} : {}),
      required,
      choice: this.choice(),
      testTarget: this.options().testTarget,
      issue: this.choice() || value ? issue : undefined,
      isValid: !issue && !blockedByError,
      loading: ctrl.loading,
      resolution: ctrl.resolution,
      error: ctrl.error,
    };
  });

  constructor() {
    effect(() => {
      const type =
        this.showEditor() || this.hasValue()
          ? this.driveInput()?.driveType
          : '';
      untracked(() => this.controller.setDriveType(type ?? ''));
    });
    effect(() => {
      const next = this.fieldState();
      const previous = this.lastEmittedState;
      // Bulk rows are reconciled by their owner, including hidden editors.
      if (
        !this.preResolved &&
        !next.error &&
        previous?.resolution &&
        previous.resolution !== next.resolution &&
        (next.value || next.choice)
      ) {
        // The target list may have updated the choice since the last emission.
        const retained = reconcileChoice(
          {...next, resolution: previous.resolution},
          next.resolution ?? undefined
        );
        if (!retained || retained.choice !== next.choice) {
          this.lastEmittedState = null;
          this.choice.set(retained?.choice);
          if (!retained) {
            this.emitUserValue('');
            this.choiceCleared.set(true);
          }
          return;
        }
      }
      if (!areTestBuildFieldStatesEqual(this.lastEmittedState, next)) {
        this.lastEmittedState = next;
        this.stateChange.emit(next);
      }
    });
  }

  ngOnChanges(): void {
    this.valueSig.set(this.value || '');
    this.fallbackRequiredSig.set(Boolean(this.fallbackRequired));
    if (this.preResolved) {
      this.choice.set(this.savedChoice);
      this.controller.useResolution(this.preResolved);
    } else {
      this.controller.updateQuery({
        assignmentId: this.assignmentId,
        presetId: this.presetId,
        osBuild: this.osBuild,
      });
    }
  }

  /** Focuses the active input without leaving autocomplete suggestions open. */
  focusInputQuietly(): void {
    if (this.androidField) {
      this.androidField.focusInputQuietly();
      return;
    }
    if (this.driveField) {
      this.driveField.focusInputQuietly();
      return;
    }
    this.manualInputEl?.nativeElement.focus();
  }

  protected changeSource(input: IPresetTestBuildInput): void {
    this.updateChoice(initialChoice(input));
  }

  protected changeBranch(branch: string): void {
    const input = this.androidInput();
    if (!input || input.branchLocked) {
      return;
    }
    const target = input.targetSelectable
      ? this.options().active?.target ?? ''
      : trimText(input.defaultTarget);
    this.updateChoice({
      ...initialChoice(input),
      branch,
      target,
      ...(input.targetSelectable ? {targetCheck: 'loading'} : {}),
    });
  }

  protected onTargetsStateChange(event: ITestTargetsState): void {
    const choice = this.choice();
    if (!choice?.targetCheck || event.branch !== choice.branch) {
      return;
    }
    if (event.loading || event.failed) {
      const targetCheck = event.loading ? 'loading' : 'failed';
      if (targetCheck !== choice.targetCheck) {
        this.choice.set({...choice, targetCheck});
      }
      return;
    }
    const {kind, branch, target} = choice;
    if (target && !event.items.includes(target)) {
      this.updateChoice({kind, branch, target: ''});
    } else {
      this.choice.set({kind, branch, target});
    }
  }

  protected changeTarget(target: string): void {
    const current = this.options().active;
    if (current) {
      this.updateChoice({...current, target}, !target);
    }
  }

  private updateChoice(choice: ITestBuildChoice, filtering = false): void {
    const input = this.resolution()?.input;
    const original = input && initialChoice(input);
    const unchanged =
      original?.kind === choice.kind &&
      original.branch === choice.branch &&
      original.target === choice.target;
    this.choice.set(unchanged && !filtering ? undefined : choice);
    this.emitUserValue('');
  }

  protected onManualInput(event: Event): void {
    this.expanded.set(true);
    this.emitUserValue((event.target as HTMLInputElement).value);
  }

  protected onReset(): void {
    this.choice.set(undefined);
    this.optionsField?.resetSearch();
    this.emitUserValue('');
    const source =
      this.sourceGroup?.nativeElement.querySelector<HTMLInputElement>('input');
    if (source) {
      source.focus();
    } else {
      this.focusInputQuietly();
    }
  }

  protected retryResolve(): void {
    if (this.preResolved) {
      this.retryBatch.emit();
    } else {
      this.controller.retry();
    }
  }

  protected retryDrive(): void {
    this.controller.retryDrive();
  }

  protected emitUserValue(next: string): void {
    this.choiceCleared.set(false);
    this.valueSig.set(next);
    this.valueChange.emit(next);
  }
}
