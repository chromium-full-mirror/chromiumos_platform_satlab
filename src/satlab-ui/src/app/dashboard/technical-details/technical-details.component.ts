import {Clipboard} from '@angular/cdk/clipboard';
import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  Input,
  signal,
} from '@angular/core';
import {MatIconModule} from '@angular/material/icon';
import {
  formatTechnicalDetailsText,
  ITechnicalDetailRow,
} from './technical-details-helpers';

/** How long the "Copied" / "Copy failed" feedback stays visible. */
export const COPY_FEEDBACK_MS = 2000;

type CopyState = 'idle' | 'copied' | 'failed';

const COPY_LABELS: Readonly<Record<CopyState, string>> = {
  idle: 'Copy',
  copied: 'Copied',
  failed: 'Copy failed',
};

const COPY_ICONS: Readonly<Record<CopyState, string>> = {
  idle: 'content_copy',
  copied: 'check',
  failed: 'error_outline',
};

let nextPanelId = 0;

/**
 * Collapsed "Technical details" disclosure shared by the launch flows: the
 * support-only material (IDs, versions, commands, raw errors) that is kept
 * out of the dialog body. Renders nothing when there are no rows.
 */
@Component({
  selector: 'app-technical-details',
  standalone: true,
  imports: [CommonModule, MatIconModule],
  templateUrl: './technical-details.component.html',
  styleUrls: ['./technical-details.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TechnicalDetailsComponent {
  @Input({required: true}) rows: readonly ITechnicalDetailRow[] = [];

  private readonly clipboard = inject(Clipboard);
  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly panelId = `technical-details-panel-${nextPanelId++}`;
  protected readonly expanded = signal(false);
  protected readonly copyState = signal<CopyState>('idle');
  protected readonly copyLabels = COPY_LABELS;
  protected readonly copyIcons = COPY_ICONS;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clearCopyTimer());
  }

  /** Rows are positional, so an expanded panel survives row updates. */
  protected trackRow(index: number): number {
    return index;
  }

  protected toggle(): void {
    this.expanded.update(expanded => !expanded);
  }

  protected copy(): void {
    const copied = this.clipboard.copy(formatTechnicalDetailsText(this.rows));
    this.copyState.set(copied ? 'copied' : 'failed');
    this.clearCopyTimer();
    this.copyResetTimer = setTimeout(() => {
      this.copyState.set('idle');
      this.copyResetTimer = null;
    }, COPY_FEEDBACK_MS);
  }

  private clearCopyTimer(): void {
    if (this.copyResetTimer !== null) {
      clearTimeout(this.copyResetTimer);
      this.copyResetTimer = null;
    }
  }
}
