import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import {MatButtonModule} from '@angular/material/button';
import {MatCheckboxModule} from '@angular/material/checkbox';
import {MatIconModule} from '@angular/material/icon';
import {MatTooltipModule} from '@angular/material/tooltip';
import {
  getNonLaunchableReason,
  IAssignmentView,
  IPresetView,
  PresetTab,
} from '../../models/presets';

let nextCheckboxId = 0;

const TAB_LABELS: Readonly<Record<PresetTab, string>> = {
  SUITE: 'Suite',
  TEST: 'Test',
  TESTPLAN: 'Testplan',
  AVL: 'AVL',
  LABQUAL: 'LabQual',
  UNKNOWN: 'Unsupported',
};

@Component({
  selector: 'app-preset-row',
  standalone: true,
  imports: [
    CommonModule,
    MatButtonModule,
    MatCheckboxModule,
    MatIconModule,
    MatTooltipModule,
  ],
  templateUrl: './preset-row.component.html',
  styleUrls: ['./preset-row.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PresetRowComponent {
  @Input({required: true}) assignment!: IAssignmentView;
  @Input({required: true}) preset!: IPresetView;
  /** Shows the leading checkbox for rows in a card's "Run together" group. */
  @Input() showCheckbox = false;
  @Input() selected = false;

  /** Id of the selection checkbox; its input is labelled by the title. */
  readonly checkboxId = `preset-select-${nextCheckboxId++}`;

  @Output() readonly runPreset = new EventEmitter<IPresetView>();
  @Output() readonly toggleSelect = new EventEmitter<void>();

  get isUpcoming(): boolean {
    return this.assignment.state === 'UPCOMING';
  }

  /**
   * Whether the Run action is available. Degrades safely for assignment states
   * this UI does not know about (only ACTIVE and COMPLETED are launchable),
   * even if the server reports the preset itself as launchable.
   */
  get canLaunch(): boolean {
    const state = this.assignment.state;
    return (
      this.preset.launchable && (state === 'ACTIVE' || state === 'COMPLETED')
    );
  }

  get hasKnownTab(): boolean {
    return this.preset.tab !== 'UNKNOWN';
  }

  get tabLabel(): string {
    return TAB_LABELS[this.preset.tab] ?? 'Unsupported';
  }

  get showRowDisabledReason(): boolean {
    return !this.canLaunch && !this.isUpcoming;
  }

  get disabledReason(): string {
    return this.canLaunch
      ? ''
      : getNonLaunchableReason(this.assignment, this.preset);
  }

  onToggleSelect(): void {
    this.toggleSelect.emit();
  }

  onRunClick(): void {
    if (!this.canLaunch) {
      return;
    }
    this.runPreset.emit(this.preset);
  }
}
