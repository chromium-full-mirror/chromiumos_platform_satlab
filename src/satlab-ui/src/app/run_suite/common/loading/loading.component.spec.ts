import {ComponentFixture, TestBed} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {MatProgressBar} from '@angular/material/progress-bar';
import {BehaviorSubject, Observable} from 'rxjs';

import {LoadingComponent, LoadingState} from './loading.component';

describe('LoadingComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [LoadingComponent],
    });
  });

  const createComponent = (
    loading$?: Observable<LoadingState>
  ): ComponentFixture<LoadingComponent> => {
    const fixture = TestBed.createComponent(LoadingComponent);
    if (loading$) {
      fixture.componentInstance.loading$ = loading$;
    }
    return fixture;
  };

  it('should create', () => {
    const fixture = createComponent();
    fixture.detectChanges();
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('switches between indeterminate and determinate progress bar modes', () => {
    const state$ = new BehaviorSubject<LoadingState>({
      show: true,
      message: 'Prefetching artifacts...',
    });
    const fixture = createComponent(state$.asObservable());
    fixture.detectChanges();

    const bar = fixture.debugElement.query(By.directive(MatProgressBar))
      .componentInstance as MatProgressBar;
    expect(bar.mode).toBe('indeterminate');

    state$.next({
      show: true,
      message: '[1/2] Caching android-cts.zip... 65%',
      progress: 65,
    });
    fixture.detectChanges();

    expect(bar.mode).toBe('determinate');
    expect(bar.value).toBe(65);
    expect(fixture.debugElement.query(By.css('.cancel-button'))).toBeNull();
  });

  it('shows cancel button and emits cancelled when cancellable is true', () => {
    const state$ = new BehaviorSubject<LoadingState>({
      show: true,
      message: 'Caching android-cts.zip... 20%',
      progress: 20,
      cancellable: true,
    });
    const fixture = createComponent(state$.asObservable());
    const cancelSpy = jasmine.createSpy('cancelled');
    fixture.componentInstance.cancelled.subscribe(cancelSpy);
    fixture.detectChanges();

    const btn = fixture.debugElement.query(By.css('.cancel-button'));
    expect(btn).not.toBeNull();
    btn.nativeElement.click();
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });
});
