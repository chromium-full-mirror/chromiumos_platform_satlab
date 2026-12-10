import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  QueryList,
  ViewChildren,
} from '@angular/core';
import {MatButtonModule} from '@angular/material/button';
import {MatIconModule} from '@angular/material/icon';
import {MatProgressSpinnerModule} from '@angular/material/progress-spinner';
import {IDutLaunchProgress} from '../../models/presets';
import {BuildLinkChipComponent} from '../build-link-chip/build-link-chip.component';
import {DutRowTone, dutRowTone, formatDutCount} from './labqual-helpers';

/** How a row of each tone is presented. */
interface IRowView {
  readonly badge: string;
  readonly icon: string;
  /** Label, icon and aria-label verb of the row's action button. */
  readonly action: string;
  readonly actionIcon: string;
  readonly actionAriaVerb: string;
}

const RETRY = {action: 'Retry', actionIcon: 'refresh', actionAriaVerb: 'Retry'};

const ROW_VIEWS: Readonly<Record<DutRowTone, IRowView>> = {
  pending: {badge: 'Pending', icon: 'schedule', ...RETRY},
  launching: {badge: 'Launching...', icon: 'schedule', ...RETRY},
  launched: {badge: 'Launched', icon: 'check_circle_outline', ...RETRY},
  failed: {badge: 'Failed', icon: 'error_outline', ...RETRY},
  // Not a failure: the launch waits for the extra-run confirmation.
  unconfirmed: {
    badge: 'Needs confirmation',
    icon: 'schedule',
    action: 'Launch',
    actionIcon: 'play_arrow',
    actionAriaVerb: 'Launch on',
  },
};

@Component({
  selector: 'app-labqual-dut-results',
  standalone: true,
  imports: [
    BuildLinkChipComponent,
    CommonModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './labqual-dut-results.component.html',
  styleUrls: ['./labqual-dut-results.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LabqualDutResultsComponent {
  @Input({required: true}) rows: readonly IDutLaunchProgress[] = [];
  @Input() retryDisabled = false;
  @Output() readonly retryDut = new EventEmitter<string>();

  @ViewChildren('retryBtn', {read: ElementRef})
  private retryButtons?: QueryList<ElementRef<HTMLButtonElement>>;

  /** Focuses the Retry button for `dutHostname` when rendered and enabled. */
  focusRetry(dutHostname: string): boolean {
    const match = this.retryButtons?.find(
      btn => btn.nativeElement.getAttribute('data-dut-hostname') === dutHostname
    );
    const el = match?.nativeElement;
    if (!el || el.disabled) {
      return false;
    }
    el.focus();
    return true;
  }

  protected get isLaunching(): boolean {
    return this.rows.some(row => row.state === 'launching');
  }

  protected get failedCount(): number {
    return this.rows.filter(row => dutRowTone(row) === 'failed').length;
  }

  protected get progressText(): string {
    const launched = this.rows.filter(row => row.state === 'launched').length;
    return `Launched on ${launched} of ${formatDutCount(this.rows.length)}`;
  }

  protected readonly tone = dutRowTone;

  protected view(row: IDutLaunchProgress): IRowView {
    return ROW_VIEWS[dutRowTone(row)];
  }

  protected trackRow(_index: number, row: IDutLaunchProgress): string {
    return row.dutHostname;
  }

  protected trackLink(index: number, link: string): string {
    return `${index}:${link}`;
  }
}
