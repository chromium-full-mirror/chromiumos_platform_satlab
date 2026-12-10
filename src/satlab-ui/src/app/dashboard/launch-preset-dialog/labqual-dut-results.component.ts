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
import {
  DutLaunchState,
  IDutLaunchProgress,
  toSafeHttpsUrl,
} from '../../models/presets';
import {formatLuciBuildLabel} from '../dialog-helpers';
import {formatDutCount} from './labqual-helpers';

const STATE_LABELS: Readonly<Record<DutLaunchState, string>> = {
  pending: 'Pending',
  launching: 'Launching...',
  launched: 'Launched',
  failed: 'Failed',
};

@Component({
  selector: 'app-labqual-dut-results',
  standalone: true,
  imports: [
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

  protected get launchedCount(): number {
    return this.rows.filter(row => row.state === 'launched').length;
  }

  protected get failedCount(): number {
    return this.rows.filter(row => row.state === 'failed').length;
  }

  protected get summaryText(): string {
    return `Launched on ${this.launchedCount} of ${formatDutCount(
      this.rows.length
    )}`;
  }

  protected stateLabel(state: DutLaunchState): string {
    return STATE_LABELS[state];
  }

  protected safeLink(url: string): string | null {
    return toSafeHttpsUrl(url);
  }

  protected formatBuildLink(safeUrl: string): string {
    return formatLuciBuildLabel(safeUrl);
  }

  protected trackRow(_index: number, row: IDutLaunchProgress): string {
    return row.dutHostname;
  }
}
