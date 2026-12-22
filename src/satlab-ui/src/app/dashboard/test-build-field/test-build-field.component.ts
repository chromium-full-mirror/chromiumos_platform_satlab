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
  Input,
  OnChanges,
  Output,
  signal,
  ViewChild,
} from '@angular/core';
import {
  MatAutocompleteModule,
  MatAutocompleteSelectedEvent,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import {MatFormFieldModule} from '@angular/material/form-field';
import {MatIconModule} from '@angular/material/icon';
import {MatInputModule} from '@angular/material/input';
import {MatProgressSpinnerModule} from '@angular/material/progress-spinner';
import {
  IAndroidBuildInput,
  IDriveArchiveInput,
  IDriveFile,
  IPresetTestBuildResolution,
  IXtsPinVariant,
  trimText,
} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {BuildAutocompleteFieldComponent} from '../build-autocomplete-field/build-autocomplete-field.component';
import {TestBuildController} from './test-build-controller';
import {
  areTestBuildFieldStatesEqual,
  filterDriveFiles,
  formatDrivePlaceholder,
  formatResolvedTestBuildHint,
  formatTestBuildOverrideLabel,
  getPinnedVariantLabel,
  getPinnedVariantValue,
  isTestBuildOverridden,
  ITestBuildFieldState,
  resolveDriveDisplayText,
} from './test-build-helpers';

@Component({
  selector: 'app-test-build-field',
  standalone: true,
  imports: [
    CommonModule,
    BuildAutocompleteFieldComponent,
    MatAutocompleteModule,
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
  @ViewChild('androidField')
  private androidField?: BuildAutocompleteFieldComponent;
  @ViewChild('driveInput')
  private driveInputEl?: ElementRef<HTMLInputElement>;
  @ViewChild('driveTrigger')
  private driveTrigger?: MatAutocompleteTrigger;
  @ViewChild('manualInput')
  private manualInputEl?: ElementRef<HTMLInputElement>;

  private readonly controller = new TestBuildController(
    inject(PresetBuildSuggestionsService),
    inject(DestroyRef)
  );

  @Input({required: true}) assignmentId = '';
  @Input({required: true}) presetId = '';
  @Input() osBuild = '';
  @Input() board = '';
  @Input() model = '';
  @Input() value = '';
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
  // Recompute restored IDs as Drive data arrives, but never rewrite a query
  // while the partner is typing in the autocomplete.
  protected readonly driveInputText = computed(() =>
    this.isDriveFiltering()
      ? this.valueSig()
      : this.displayDriveValue(this.valueSig())
  );
  private readonly fallbackRequiredSig = signal(false);
  private readonly isDriveFiltering = signal(false);
  private readonly selectedDriveFile = signal<IDriveFile | null>(null);
  private lastEmittedState: ITestBuildFieldState | null = null;

  protected readonly resolution = computed(() => this.ctrlState().resolution);
  protected readonly androidInput = computed<IAndroidBuildInput | null>(() => {
    const input = this.resolution()?.input;
    return input?.kind === 'android_build' ? input : null;
  });
  protected readonly driveInput = computed<IDriveArchiveInput | null>(() => {
    const input = this.resolution()?.input;
    return input?.kind === 'drive_archive' ? input : null;
  });
  protected readonly isReadOnly = computed(() => {
    const res = this.resolution();
    return res !== null && res.input === null && !res.allowOverride;
  });
  protected readonly isRequired = computed(() => {
    const res = this.resolution();
    return res ? res.required : this.fallbackRequiredSig();
  });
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
    trimText(this.resolution()?.defaultBuild.buildId)
  );
  protected readonly defaultHint = computed(() =>
    formatResolvedTestBuildHint(this.resolution(), this.fallbackRequiredSig())
  );
  protected readonly overrideLabel = computed(() =>
    formatTestBuildOverrideLabel(this.resolution())
  );
  protected readonly warnings = computed(
    () => this.resolution()?.warnings ?? []
  );
  protected readonly driveTypeLabel = computed(() =>
    trimText(
      this.driveInput()?.driveType || this.ctrlState().driveType
    ).toUpperCase()
  );
  protected readonly drivePlaceholder = computed(() =>
    formatDrivePlaceholder(this.driveInput()?.driveType ?? '')
  );
  protected readonly pinnedVariants = computed<readonly IXtsPinVariant[]>(
    () => this.driveInput()?.pinnedVariants ?? []
  );
  protected readonly filteredDriveFiles = computed(() =>
    filterDriveFiles({
      files: this.ctrlState().driveFiles,
      inputValue: this.driveInputText(),
      showAll: !this.isDriveFiltering(),
    })
  );

  /** Current effective state snapshot (mirrors `stateChange` emissions). */
  readonly fieldState = computed<ITestBuildFieldState>(() => {
    const value = this.trimmedValue();
    const required = this.isRequired();
    const ctrl = this.ctrlState();
    const label = this.driveInput() ? this.displayDriveValue(value) : value;
    return {
      value,
      ...(label !== value ? {displayName: label} : {}),
      required,
      isValid: !required || value !== '',
      loading: ctrl.loading,
      resolution: ctrl.resolution,
      error: ctrl.error,
    };
  });

  protected readonly trackDriveFile = (_i: number, file: IDriveFile): string =>
    file.id;
  protected readonly trackVariant = (
    _i: number,
    variant: IXtsPinVariant
  ): string => `${variant.arch}:${getPinnedVariantValue(variant)}`;
  protected readonly variantLabel = getPinnedVariantLabel;
  protected readonly displayDriveValue = (val: string): string =>
    resolveDriveDisplayText({
      value: val,
      selectedFile: this.selectedDriveFile(),
      files: this.ctrlState().driveFiles,
      variants: this.pinnedVariants(),
    });

  constructor() {
    effect(() => {
      const next = this.fieldState();
      if (!areTestBuildFieldStatesEqual(this.lastEmittedState, next)) {
        this.lastEmittedState = next;
        this.stateChange.emit(next);
      }
    });
  }

  ngOnChanges(): void {
    const nextValue = this.value || '';
    const prevValue = this.valueSig();
    this.fallbackRequiredSig.set(Boolean(this.fallbackRequired));
    if (this.preResolved) {
      this.controller.useResolution(this.preResolved);
    } else {
      this.controller.updateQuery({
        assignmentId: this.assignmentId,
        presetId: this.presetId,
        osBuild: this.osBuild,
      });
    }
    if (nextValue !== prevValue) {
      this.valueSig.set(nextValue);
      this.selectedDriveFile.set(null);
      this.isDriveFiltering.set(false);
    }
  }

  /** Focuses the active input without leaving autocomplete suggestions open. */
  focusInputQuietly(): void {
    if (this.androidField) {
      this.androidField.focusInputQuietly();
      return;
    }
    if (this.driveInputEl) {
      this.driveInputEl.nativeElement.focus();
      this.driveTrigger?.closePanel();
      return;
    }
    this.manualInputEl?.nativeElement.focus();
  }

  protected onAndroidValueChange(next: string): void {
    this.selectedDriveFile.set(null);
    this.emitUserValue(next);
  }

  protected onManualInput(event: Event): void {
    const next = (event.target as HTMLInputElement).value;
    this.selectedDriveFile.set(null);
    this.emitUserValue(next);
  }

  protected onDriveInput(event: Event): void {
    const next = (event.target as HTMLInputElement).value;
    this.selectedDriveFile.set(null);
    this.isDriveFiltering.set(trimText(next) !== '');
    this.emitUserValue(next);
  }

  protected onDriveOptionSelected(event: MatAutocompleteSelectedEvent): void {
    const id = String(event.option.value);
    const match = this.ctrlState().driveFiles.find(file => file.id === id);
    this.selectedDriveFile.set(match ?? null);
    this.isDriveFiltering.set(false);
    this.emitUserValue(id);
  }

  protected onDriveEnterKey(
    event: Event,
    trigger: MatAutocompleteTrigger
  ): void {
    if (trigger.panelOpen && !trigger.activeOption) {
      event.preventDefault();
      trigger.closePanel();
    }
  }

  protected selectPinnedVariant(variant: IXtsPinVariant): void {
    const id = getPinnedVariantValue(variant);
    if (!id) {
      return;
    }
    const name = getPinnedVariantLabel(variant);
    this.selectedDriveFile.set({id, name});
    this.isDriveFiltering.set(false);
    this.driveTrigger?.closePanel();
    this.emitUserValue(id);
  }

  protected isVariantSelected(variant: IXtsPinVariant): boolean {
    const current = this.trimmedValue();
    if (!current) {
      return false;
    }
    const variantId = getPinnedVariantValue(variant);
    const variantName = getPinnedVariantLabel(variant);
    return current === variantId || current === variantName;
  }

  protected isDefaultDriveFile(file: IDriveFile): boolean {
    const db = this.resolution()?.defaultBuild;
    if (!db) {
      return false;
    }
    const defaultId = trimText(db.buildId);
    const defaultName = trimText(db.displayName);
    return (
      (defaultId !== '' && file.id === defaultId) ||
      (defaultName !== '' && file.name === defaultName)
    );
  }

  protected onReset(): void {
    this.selectedDriveFile.set(null);
    this.isDriveFiltering.set(false);
    this.valueSig.set('');
    this.valueChange.emit('');
    this.focusInputQuietly();
  }

  protected retryResolve(): void {
    if (this.preResolved) {
      this.retryBatch.emit();
    } else {
      this.controller.retry();
    }
  }

  protected retryDrive(): void {
    this.driveInputEl?.nativeElement.focus();
    this.controller.retryDrive();
  }

  private emitUserValue(next: string): void {
    this.valueSig.set(next);
    this.valueChange.emit(next);
  }
}
