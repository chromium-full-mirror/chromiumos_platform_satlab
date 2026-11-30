import {CommonModule} from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Output,
  ChangeDetectionStrategy,
} from '@angular/core';
import {Observable, of, Subscription} from 'rxjs';
import {MatIconModule} from '@angular/material/icon';
import {MatProgressBarModule} from '@angular/material/progress-bar';
import {MatTooltipModule} from '@angular/material/tooltip';

export interface LoadingState {
  show: boolean;
  message: string;
  progress?: number;
  cancellable?: boolean;
}

@Component({
  selector: 'app-loading',
  templateUrl: './loading.component.html',
  styleUrls: ['./loading.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    CommonModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
  ],
})
export class LoadingComponent implements OnInit, OnDestroy {
  @Input() loading$: Observable<LoadingState> = of({
    show: false,
    message: '',
  });
  @Output() cancelled = new EventEmitter<void>();

  protected show = false;
  protected message = '';
  protected progress?: number;
  protected cancellable = false;

  private disposer?: Subscription;

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.disposer = this.loading$.subscribe(e => {
      this.show = e.show;
      this.message = e.message;
      this.progress = e.progress;
      this.cancellable = e.cancellable ?? false;
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy(): void {
    this.disposer?.unsubscribe();
  }

  protected onCancelClicked(): void {
    this.cancelled.emit();
  }
}
