import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  EventEmitter,
  Input,
  input,
  Output,
  signal,
  ViewChild,
} from '@angular/core';
import {MatButtonModule} from '@angular/material/button';
import {MatCardModule} from '@angular/material/card';
import {MatCheckboxModule} from '@angular/material/checkbox';
import {MatIconModule} from '@angular/material/icon';
import {MatTooltipModule} from '@angular/material/tooltip';
import {
  formatDeviceKey,
  IAssignmentView,
  IPresetView,
  isBulkLaunchable,
} from '../../models/presets';
import {PresetRowComponent} from '../preset-row/preset-row.component';

/** Emitted by the bulk CTA; `presetIds` is set only for a strict subset. */
export interface IRunAssignmentEvent {
  readonly assignment: IAssignmentView;
  /** Selected bulk-eligible preset IDs in checklist order. */
  readonly presetIds?: readonly string[];
}

/** Presets the user unchecked, scoped to the assignment they belong to. */
interface IDeselection {
  readonly assignmentId: string;
  readonly presetIds: ReadonlySet<string>;
}

const NO_DESELECTION: IDeselection = {assignmentId: '', presetIds: new Set()};

@Component({
  selector: 'app-assignment-card',
  standalone: true,
  imports: [
    CommonModule,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatIconModule,
    MatTooltipModule,
    PresetRowComponent,
  ],
  templateUrl: './assignment-card.component.html',
  styleUrls: ['./assignment-card.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssignmentCardComponent {
  readonly assignmentInput = input.required<IAssignmentView>({
    alias: 'assignment',
  });
  @Input() readyDutCount: number | null = null;
  @Input() totalDutCount: number | null = null;
  /** Shows "Cycle N": on completed cards and to tell duplicate cards apart. */
  @Input() showCycle = false;
  /** Level of the card title; 3 when the card sits under a section heading. */
  @Input() headingLevel: 2 | 3 = 2;

  @ViewChild('titleEl') private titleEl?: ElementRef<HTMLElement>;

  @Output() readonly runPreset = new EventEmitter<{
    assignment: IAssignmentView;
    preset: IPresetView;
  }>();
  @Output() readonly runAll = new EventEmitter<IRunAssignmentEvent>();

  protected readonly bulkEligiblePresets = computed<readonly IPresetView[]>(
    () => this.assignmentInput().presets.filter(isBulkLaunchable)
  );

  protected readonly nonBulkPresets = computed<readonly IPresetView[]>(() =>
    this.assignmentInput().presets.filter(preset => !isBulkLaunchable(preset))
  );

  /**
   * Batch selection (two labelled groups, checkboxes, and the bulk CTA) is
   * offered only on launchable cards with at least two bulk-eligible presets;
   * otherwise each row's own Run action already covers it.
   */
  protected readonly isSelectionEnabled = computed<boolean>(() => {
    const state = this.assignmentInput().state;
    return (
      (state === 'ACTIVE' || state === 'COMPLETED') &&
      this.bulkEligiblePresets().length >= 2
    );
  });

  /**
   * Every bulk-eligible preset is selected unless the user unchecked it, so
   * presets added on refresh start selected and removed ones are ignored.
   * Unchecked IDs reset when the card shows a different assignment.
   */
  private readonly deselection = signal<IDeselection>(NO_DESELECTION);

  private readonly deselectedIds = computed<ReadonlySet<string>>(() => {
    const deselection = this.deselection();
    return deselection.assignmentId === this.assignmentInput().assignmentId
      ? deselection.presetIds
      : NO_DESELECTION.presetIds;
  });

  /** Selected bulk-eligible presets, in checklist order. */
  protected readonly selectedPresets = computed<readonly IPresetView[]>(() => {
    if (!this.isSelectionEnabled()) {
      return [];
    }
    const deselected = this.deselectedIds();
    return this.bulkEligiblePresets().filter(
      preset => !deselected.has(preset.presetId)
    );
  });

  protected readonly selectedCount = computed<number>(
    () => this.selectedPresets().length
  );

  protected readonly allSelected = computed<boolean>(
    () =>
      this.isSelectionEnabled() &&
      this.selectedCount() === this.bulkEligiblePresets().length
  );

  protected readonly someSelected = computed<boolean>(
    () => this.selectedCount() > 0 && !this.allSelected()
  );

  get assignment(): IAssignmentView {
    return this.assignmentInput();
  }

  /** Moves focus to the card title without scrolling the page. */
  focusTitle(): void {
    this.titleEl?.nativeElement.focus({preventScroll: true});
  }

  get deviceLabel(): string {
    return formatDeviceKey(this.assignment.board, this.assignment.model);
  }

  get isCompleted(): boolean {
    return this.assignment.state === 'COMPLETED';
  }

  /** Active cards need no badge; completed and unknown states get one. */
  get showStateBadge(): boolean {
    return this.assignment.state !== 'ACTIVE';
  }

  get stateLabel(): string {
    return this.isCompleted ? 'Completed' : this.assignment.state || 'Unknown';
  }

  get hasDutReadiness(): boolean {
    return this.totalDutCount !== null;
  }

  get resolvedReadyDutCount(): number {
    return this.readyDutCount ?? 0;
  }

  get dutReadinessLabel(): string {
    const total = this.totalDutCount ?? 0;
    const ready = this.resolvedReadyDutCount;
    return `${ready}/${total} ${total === 1 ? 'DUT' : 'DUTs'} ready`;
  }

  /** Supporting text for the "Run individually" group subheader. */
  get individualGroupHint(): string {
    return this.nonBulkPresets().every(preset => !preset.launchable)
      ? "Can't be launched from this dashboard"
      : 'Each needs its own DUT or test build';
  }

  get canRunAll(): boolean {
    return this.selectedCount() > 0;
  }

  get runAllButtonLabel(): string {
    const selected = this.selectedCount();
    if (this.isCompleted) {
      return selected > 0 ? `Run ${selected} extra` : 'Run extra';
    }
    if (selected === 0) {
      return 'Run presets';
    }
    return `Run ${selected} ${selected === 1 ? 'preset' : 'presets'}`;
  }

  /** Why the bulk action is disabled; the enabled action needs no tooltip. */
  get runAllDisabledReason(): string {
    return this.isCompleted
      ? 'Select at least 1 preset for an extra run'
      : 'Select at least 1 preset to run';
  }

  trackPreset(_index: number, preset: IPresetView): string {
    return preset.presetId;
  }

  isPresetSelected(preset: IPresetView): boolean {
    return this.selectedPresets().some(
      selected => selected.presetId === preset.presetId
    );
  }

  onTogglePresetSelection(preset: IPresetView): void {
    if (!this.isSelectionEnabled() || !isBulkLaunchable(preset)) {
      return;
    }
    const next = new Set(this.deselectedIds());
    if (!next.delete(preset.presetId)) {
      next.add(preset.presetId);
    }
    this.setDeselected(next);
  }

  /** Master checkbox: clears all when all are selected, otherwise selects all. */
  toggleSelectAll(): void {
    this.setDeselected(
      new Set(
        this.allSelected()
          ? this.bulkEligiblePresets().map(preset => preset.presetId)
          : []
      )
    );
  }

  onPresetRun(preset: IPresetView): void {
    this.runPreset.emit({assignment: this.assignment, preset});
  }

  onRunAllClick(): void {
    if (!this.canRunAll) {
      return;
    }
    this.runAll.emit(
      this.allSelected()
        ? {assignment: this.assignment}
        : {
            assignment: this.assignment,
            presetIds: this.selectedPresets().map(preset => preset.presetId),
          }
    );
  }

  private setDeselected(presetIds: ReadonlySet<string>): void {
    this.deselection.set({
      assignmentId: this.assignment.assignmentId,
      presetIds,
    });
  }
}
