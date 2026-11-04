import {CommonModule} from '@angular/common';
import {Component, Input, ChangeDetectionStrategy} from '@angular/core';
import {
  ButtonCell,
  DateCell,
  LinkCell,
  Status,
  StatusCell,
  StringCell,
} from 'app/run_suite/android/auto-qual/auto-qual.component';

@Component({
  selector: 'td[app-table-cell]',
  imports: [CommonModule],
  templateUrl: './table-cell.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./table-cell.component.scss'],
})
export class TableCellComponent {
  @Input() cell?: StringCell | DateCell | LinkCell | StatusCell | ButtonCell[];

  constructor() {}

  getStatusClass(status: string): string {
    switch (status) {
      case Status.PASSED:
        return 'bg-green-100 text-green-800';
      case Status.FAILED:
        return 'bg-red-100 text-red-800';
      case Status.NEEDS_YOUR_ACTION:
        return 'bg-red-50 text-red-700';
      case Status.TESTING:
        return 'bg-yellow-100 text-yellow-800';
      case Status.WAITING_TO_START:
        return 'bg-blue-100 text-blue-800';
      case Status.GOOGLE_INVESTIGATING:
        return 'bg-purple-100 text-purple-800';
      case Status.STOPPED:
      case Status.STOPPING:
      case Status.STOP_FAILED:
        return 'bg-orange-100 text-orange-800';
      case Status.UNKNOWN:
      default:
        return 'bg-gray-100 text-gray-700';
    }
  }
}
