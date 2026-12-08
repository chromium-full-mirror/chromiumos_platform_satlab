import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  computed,
  signal,
} from '@angular/core';
import {toObservable, toSignal} from '@angular/core/rxjs-interop';
import {MatIconModule} from '@angular/material/icon';
import {AndroidService} from 'app/services/android.service';
import {
  catchError,
  distinctUntilChanged,
  forkJoin,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

@Component({
  selector: 'app-branch-compatibility-warning',
  imports: [CommonModule, MatIconModule],
  templateUrl: './branch-compatibility-warning.component.html',
  styleUrls: ['./branch-compatibility-warning.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class BranchCompatibilityWarningComponent {
  @Input() set osBranch(val: string) {
    this.osBranchSignal.set((val ?? '').trim());
  }

  @Input() set testBranch(val: string) {
    this.testBranchSignal.set((val ?? '').trim());
  }

  private readonly osBranchSignal = signal<string>('');
  private readonly testBranchSignal = signal<string>('');

  private readonly branchPair = computed(() => ({
    osBranch: this.osBranchSignal(),
    testBranch: this.testBranchSignal(),
  }));

  protected readonly warningMessage = toSignal(
    toObservable(this.branchPair).pipe(
      distinctUntilChanged(
        (a, b) => a.osBranch === b.osBranch && a.testBranch === b.testBranch
      ),
      switchMap(({osBranch, testBranch}) => {
        if (!osBranch || !testBranch || osBranch === testBranch) {
          return of('');
        }
        return forkJoin({
          osIsRelease: this.androidService.isReleaseBranch(osBranch),
          testIsRelease: this.androidService.isReleaseBranch(testBranch),
        }).pipe(
          map(({osIsRelease, testIsRelease}) => {
            if (osIsRelease === testIsRelease) {
              return '';
            }
            const osType = osIsRelease ? 'release' : 'non-release';
            const testType = testIsRelease ? 'release' : 'non-release';
            return (
              `Warning: The selected OS build is from a ${osType} branch (${osBranch}) ` +
              `and the test build is from a ${testType} branch (${testBranch}). ` +
              'Continue only if this is intentional (for example, compliance testing).'
            );
          }),
          startWith(''),
          catchError(err => {
            console.warn('Failed to verify branch release compatibility:', err);
            return of('');
          })
        );
      })
    ),
    {initialValue: ''}
  );

  constructor(private androidService: AndroidService) {}
}
