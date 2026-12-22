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
import {
  MatAutocompleteModule,
  MatAutocompleteSelectedEvent,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import {MatFormFieldModule} from '@angular/material/form-field';
import {MatIconModule} from '@angular/material/icon';
import {MatInputModule} from '@angular/material/input';
import {MatProgressSpinnerModule} from '@angular/material/progress-spinner';
import {MatSelectModule} from '@angular/material/select';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {
  computeBranchOptions,
  computeBranchToggleLabel,
  computeNoBranchCaption,
  filterBuildSuggestions,
  IBuildContextInputs,
  trimText,
} from './build-autocomplete-helpers';
import {BuildSuggestionsController} from './build-suggestions-controller';

let nextBranchPickerId = 0;

@Component({
  selector: 'app-build-autocomplete-field',
  standalone: true,
  imports: [
    CommonModule,
    MatAutocompleteModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
  ],
  templateUrl: './build-autocomplete-field.component.html',
  styleUrls: ['./build-autocomplete-field.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuildAutocompleteFieldComponent implements OnChanges {
  @ViewChild('buildInput') private buildInputEl?: ElementRef<HTMLInputElement>;
  @ViewChild(MatAutocompleteTrigger)
  private suggestionsTrigger?: MatAutocompleteTrigger;

  private readonly controller = new BuildSuggestionsController(
    inject(PresetBuildSuggestionsService),
    inject(DestroyRef)
  );

  @Input({required: true}) label = '';
  @Input() value = '';
  @Input() required = false;
  @Input() placeholder = '';
  @Input() inputName = '';
  @Input() cycleBuild = '';
  @Input() cycleTag = '(Assigned)';
  @Input() overridden = false;
  /** Optional custom copy shown in the override hint instead of "Overrides assigned build <id>". */
  @Input() overrideLabel = '';
  @Input() defaultHint = '';
  @Input() inputTestId = '';
  @Input() hintTestId = '';
  @Input() overrideCueTestId = '';
  @Input() resetBtnTestId = '';
  @Input() board = '';
  @Input() model = '';
  @Input() targets: readonly string[] = [];
  @Input() branchLookupTargets: readonly string[] = [];
  @Input() fixedBranch = '';
  /** Preselected branch when `fixedBranch` is empty and branch switching stays enabled. */
  @Input() defaultBranch = '';
  @Input() allowBranchSwitch = true;
  @Input() autoOpenBranchPicker = true;

  @Output() readonly valueChange = new EventEmitter<string>();
  @Output() readonly resetToCycle = new EventEmitter<void>();

  protected readonly branchPickerId = `branch-picker-${++nextBranchPickerId}`;
  protected readonly valueSig = signal('');
  protected readonly trimmedCycleBuild = signal('');
  protected readonly overriddenSig = signal(false);
  protected readonly trimmedOverrideLabel = signal('');
  protected readonly showOverrideHint = computed(
    () =>
      this.overriddenSig() &&
      (this.trimmedOverrideLabel() !== '' || this.trimmedCycleBuild() !== '')
  );
  protected readonly state = this.controller.state;
  private readonly isFiltering = signal(false);

  protected readonly filteredBuilds = computed(() =>
    filterBuildSuggestions(
      this.state().builds,
      this.valueSig(),
      this.trimmedCycleBuild(),
      !this.isFiltering()
    )
  );
  protected readonly branchOptions = computed(() =>
    computeBranchOptions(this.state())
  );
  protected readonly branchToggleLabel = computed(() =>
    computeBranchToggleLabel(this.state())
  );
  protected readonly noBranchCaption = computed(() =>
    computeNoBranchCaption(this.state())
  );
  protected readonly trackValue = (_i: number, item: string): string => item;

  ngOnChanges(): void {
    const nextValue = this.value || '';
    const nextCycle = trimText(this.cycleBuild);
    this.valueSig.set(nextValue);
    this.trimmedCycleBuild.set(nextCycle);
    this.overriddenSig.set(Boolean(this.overridden));
    this.trimmedOverrideLabel.set(trimText(this.overrideLabel));
    const trimmedValue = trimText(nextValue);
    if (trimmedValue === '' || trimmedValue === nextCycle) {
      this.isFiltering.set(false);
    }
    this.controller.updateInputs(this.contextInputs());
  }

  /** Moves keyboard focus to the build `<input>` (preserves U9 focus rules). */
  focusInput(): void {
    this.buildInputEl?.nativeElement.focus();
  }

  /**
   * Focuses the input without leaving the suggestions open. Used after Reset:
   * the list would otherwise cover the controls below the field (a click
   * meant for Launch would pick a build). Typing, clicking the input or
   * ArrowDown opens it again.
   */
  focusInputQuietly(): void {
    this.focusInput();
    this.suggestionsTrigger?.closePanel();
  }

  protected onInput(event: Event): void {
    const next = (event.target as HTMLInputElement).value;
    const trimmed = trimText(next);
    this.isFiltering.set(
      trimmed !== '' && trimmed !== this.trimmedCycleBuild()
    );
    this.updateValue(next);
  }

  protected onOptionSelected(event: MatAutocompleteSelectedEvent): void {
    this.isFiltering.set(false);
    this.updateValue(String(event.option.value));
  }

  protected onEnterKey(event: Event, trigger: MatAutocompleteTrigger): void {
    if (trigger.panelOpen && !trigger.activeOption) {
      event.preventDefault();
      trigger.closePanel();
    }
  }

  protected toggleBranchPicker(): void {
    this.controller.toggleBranchPicker(this.contextInputs());
  }

  protected onBranchSelected(branch: string): void {
    if (this.controller.selectBranch(branch, this.contextInputs())) {
      this.isFiltering.set(false);
    }
  }

  protected retryBuilds(): void {
    this.focusInput();
    this.controller.retryBuilds(this.contextInputs());
  }

  protected isCycleBuild(build: string): boolean {
    const cycle = this.trimmedCycleBuild();
    return cycle !== '' && build === cycle;
  }

  private updateValue(next: string): void {
    this.valueSig.set(next);
    this.valueChange.emit(next);
  }

  private contextInputs(): IBuildContextInputs {
    return {
      board: this.board,
      model: this.model,
      targets: this.targets,
      branchLookupTargets: this.branchLookupTargets,
      fixedBranch: this.fixedBranch,
      defaultBranch: this.defaultBranch,
      cycleBuild: this.cycleBuild,
      allowBranchSwitch: this.allowBranchSwitch,
      autoOpenBranchPicker: this.autoOpenBranchPicker,
    };
  }
}
