import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  EventEmitter,
  inject,
  Input,
  OnChanges,
  Output,
  signal,
  ViewChild,
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  ReactiveFormsModule,
  ValidationErrors,
} from '@angular/forms';
import {
  MatAutocompleteModule,
  MatAutocompleteSelectedEvent,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import {ErrorStateMatcher} from '@angular/material/core';
import {MatFormFieldModule} from '@angular/material/form-field';
import {MatIconModule} from '@angular/material/icon';
import {MatInputModule} from '@angular/material/input';
import {MatProgressSpinnerModule} from '@angular/material/progress-spinner';
import {MatSelectModule} from '@angular/material/select';
import {trimText} from '../../models/presets';
import {PresetFirmwareSuggestionsService} from '../../services/preset-firmware-suggestions.service';
import {FirmwareSuggestionsController} from './firmware-suggestions-controller';
import {
  filterFirmwareSuggestions,
  formatFirmwareDefaultHint,
  isFirmwareOverride,
  validateFirmwareVersion,
} from './firmware-version-helpers';

let nextMilestonePickerId = 0;

function firmwareVersionValidator(
  control: AbstractControl<string>
): ValidationErrors | null {
  const err = validateFirmwareVersion(control.value);
  return err ? {firmwareVersion: err} : null;
}

class DirtyOrTouchedErrorStateMatcher implements ErrorStateMatcher {
  isErrorState(control: AbstractControl | null): boolean {
    return Boolean(control?.invalid && (control.dirty || control.touched));
  }
}

@Component({
  selector: 'app-firmware-autocomplete-field',
  standalone: true,
  imports: [
    CommonModule,
    MatAutocompleteModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    ReactiveFormsModule,
  ],
  templateUrl: './firmware-autocomplete-field.component.html',
  styleUrls: ['./firmware-autocomplete-field.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FirmwareAutocompleteFieldComponent implements OnChanges {
  @ViewChild('firmwareInput')
  private firmwareInputEl?: ElementRef<HTMLInputElement>;
  @ViewChild(MatAutocompleteTrigger)
  private suggestionsTrigger?: MatAutocompleteTrigger;

  private readonly destroyRef = inject(DestroyRef);
  private readonly controller = new FirmwareSuggestionsController(
    inject(PresetFirmwareSuggestionsService),
    this.destroyRef
  );

  @Input() value = '';
  @Input() checklistFirmware = '';
  @Input() board = '';
  @Input() model = '';

  @Output() readonly valueChange = new EventEmitter<string>();
  @Output() readonly resetToChecklist = new EventEmitter<void>();

  protected readonly milestonePickerId = `milestone-picker-${++nextMilestonePickerId}`;
  protected readonly control = new FormControl<string>('', {
    nonNullable: true,
    validators: [firmwareVersionValidator],
  });
  protected readonly errorStateMatcher = new DirtyOrTouchedErrorStateMatcher();

  protected readonly valueSig = signal('');
  protected readonly trimmedChecklist = signal('');
  protected readonly state = this.controller.state;
  private readonly isFiltering = signal(false);

  protected readonly errorMessage = computed(() =>
    validateFirmwareVersion(this.valueSig())
  );
  protected readonly isOverridden = computed(() =>
    isFirmwareOverride(this.valueSig(), this.trimmedChecklist())
  );
  protected readonly defaultHint = computed(() =>
    formatFirmwareDefaultHint(this.valueSig(), this.trimmedChecklist())
  );
  protected readonly filteredVersions = computed(() =>
    filterFirmwareSuggestions({
      versions: this.state().versions,
      inputValue: this.valueSig(),
      checklistFirmware: this.trimmedChecklist(),
      showAll: !this.isFiltering(),
    })
  );
  protected readonly trackValue = (_i: number, item: string): string => item;

  constructor() {
    this.control.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(next => {
        const trimmed = trimText(next);
        this.isFiltering.set(
          trimmed !== '' && trimmed !== this.trimmedChecklist()
        );
        this.valueSig.set(next);
        this.valueChange.emit(next);
      });
  }

  ngOnChanges(): void {
    const nextValue = this.value || '';
    const nextChecklist = trimText(this.checklistFirmware);
    this.valueSig.set(nextValue);
    this.trimmedChecklist.set(nextChecklist);
    if (nextValue !== this.control.value) {
      this.control.setValue(nextValue, {emitEvent: false});
      if (
        trimText(nextValue) === nextChecklist &&
        validateFirmwareVersion(nextValue) === null
      ) {
        this.control.markAsPristine();
        this.control.markAsUntouched();
      }
    }
    const trimmedValue = trimText(nextValue);
    if (trimmedValue === '' || trimmedValue === nextChecklist) {
      this.isFiltering.set(false);
    }
    this.controller.updateDevice(this.board, this.model);
  }

  /** Focuses the input without leaving the suggestions panel open. */
  focusInputQuietly(): void {
    this.firmwareInputEl?.nativeElement.focus();
    this.suggestionsTrigger?.closePanel();
  }

  protected onOptionSelected(event: MatAutocompleteSelectedEvent): void {
    const selected = String(event.option.value);
    this.isFiltering.set(false);
    if (this.valueSig() !== selected) {
      this.control.setValue(selected, {emitEvent: false});
      this.valueSig.set(selected);
      this.valueChange.emit(selected);
    }
  }

  protected onEnterKey(event: Event, trigger: MatAutocompleteTrigger): void {
    if (this.control.invalid) {
      this.control.markAsTouched();
    }
    if (trigger.panelOpen && !trigger.activeOption) {
      event.preventDefault();
      trigger.closePanel();
    } else if (this.control.invalid) {
      event.preventDefault();
    }
  }

  protected onResetClick(): void {
    this.control.markAsPristine();
    this.control.markAsUntouched();
    this.isFiltering.set(false);
    this.resetToChecklist.emit();
  }

  protected toggleMilestonePicker(): void {
    this.controller.togglePicker();
  }

  protected onMilestoneSelected(milestone: string): void {
    if (this.controller.selectMilestone(milestone)) {
      this.isFiltering.set(false);
    }
  }

  protected retrySuggestions(): void {
    this.firmwareInputEl?.nativeElement.focus();
    this.controller.retry();
  }

  protected isChecklistVersion(version: string): boolean {
    const checklist = this.trimmedChecklist();
    return checklist !== '' && version === checklist;
  }
}
