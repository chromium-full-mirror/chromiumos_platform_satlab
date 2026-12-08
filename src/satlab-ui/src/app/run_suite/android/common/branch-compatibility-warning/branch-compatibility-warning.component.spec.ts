import {ComponentFixture, TestBed} from '@angular/core/testing';
import {AndroidService} from 'app/services/android.service';
import {of, Subject, throwError} from 'rxjs';

import {BranchCompatibilityWarningComponent} from './branch-compatibility-warning.component';

describe('BranchCompatibilityWarningComponent', () => {
  let component: BranchCompatibilityWarningComponent;
  let fixture: ComponentFixture<BranchCompatibilityWarningComponent>;
  let androidServiceSpy: jasmine.SpyObj<AndroidService>;

  beforeEach(() => {
    androidServiceSpy = jasmine.createSpyObj('AndroidService', [
      'isReleaseBranch',
    ]);
    androidServiceSpy.isReleaseBranch.and.callFake((branch: string) =>
      of(branch.includes('release'))
    );

    TestBed.configureTestingModule({
      imports: [BranchCompatibilityWarningComponent],
      providers: [{provide: AndroidService, useValue: androidServiceSpy}],
    });
    fixture = TestBed.createComponent(BranchCompatibilityWarningComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  function getAlertElement(): HTMLElement | null {
    return fixture.nativeElement.querySelector('[role="alert"]');
  }

  it('should not show warning or call RPC when either branch is empty', () => {
    component.osBranch = 'arsp-26Q2-desktop-release';
    component.testBranch = '';
    fixture.detectChanges();

    expect(getAlertElement()).toBeNull();
    expect(androidServiceSpy.isReleaseBranch).not.toHaveBeenCalled();

    component.osBranch = '';
    component.testBranch = 'arsp-main';
    fixture.detectChanges();

    expect(getAlertElement()).toBeNull();
    expect(androidServiceSpy.isReleaseBranch).not.toHaveBeenCalled();
  });

  it('should not show warning or call RPC when both branches are identical', () => {
    component.osBranch = 'arsp-26Q2-desktop-release';
    component.testBranch = 'arsp-26Q2-desktop-release';
    fixture.detectChanges();

    expect(getAlertElement()).toBeNull();
    expect(androidServiceSpy.isReleaseBranch).not.toHaveBeenCalled();
  });

  it('should not show warning when both branches have the same release status', () => {
    component.osBranch = 'arsp-26Q2-desktop-release';
    component.testBranch = 'android16-tests-release';
    fixture.detectChanges();

    expect(getAlertElement()).toBeNull();
    expect(androidServiceSpy.isReleaseBranch).toHaveBeenCalledWith(
      'arsp-26Q2-desktop-release'
    );
    expect(androidServiceSpy.isReleaseBranch).toHaveBeenCalledWith(
      'android16-tests-release'
    );

    component.osBranch = 'arsp-main';
    component.testBranch = 'partner-android17-tests-dev';
    fixture.detectChanges();

    expect(getAlertElement()).toBeNull();
  });

  it('should show warning when OS branch is release and test branch is non-release', () => {
    component.osBranch = 'arsp-26Q2-desktop-release';
    component.testBranch = 'partner-android17-tests-dev';
    fixture.detectChanges();

    const alert = getAlertElement();
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain('release branch (arsp-26Q2-desktop-release)');
    expect(alert!.textContent).toContain(
      'non-release branch (partner-android17-tests-dev)'
    );
    expect(alert!.textContent).toContain('compliance testing');
  });

  it('should show warning when OS branch is non-release and test branch is release', () => {
    component.osBranch = 'arsp-main';
    component.testBranch = 'android16-tests-release';
    fixture.detectChanges();

    const alert = getAlertElement();
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain('non-release branch (arsp-main)');
    expect(alert!.textContent).toContain(
      'release branch (android16-tests-release)'
    );
  });

  it('should hide warning when a branch is cleared', () => {
    component.osBranch = 'arsp-26Q2-desktop-release';
    component.testBranch = 'arsp-main';
    fixture.detectChanges();
    expect(getAlertElement()).not.toBeNull();

    component.osBranch = '';
    fixture.detectChanges();
    expect(getAlertElement()).toBeNull();
  });

  it('should fail open without showing warning when RPC fails', () => {
    spyOn(console, 'warn');
    androidServiceSpy.isReleaseBranch.and.returnValue(
      throwError(() => new Error('branch not found'))
    );

    component.osBranch = 'arsp-26Q2-desktop-release';
    component.testBranch = 'typo-branch';
    fixture.detectChanges();

    expect(getAlertElement()).toBeNull();
  });

  it('should ignore stale responses when branches change while a request is in flight', () => {
    const firstOs$ = new Subject<boolean>();
    const firstTest$ = new Subject<boolean>();
    const secondOs$ = new Subject<boolean>();
    const secondTest$ = new Subject<boolean>();

    androidServiceSpy.isReleaseBranch.and.callFake((branch: string) => {
      switch (branch) {
        case 'branch-a':
          return firstOs$;
        case 'branch-b':
          return firstTest$;
        case 'branch-c':
          return secondOs$;
        default:
          return secondTest$;
      }
    });

    component.osBranch = 'branch-a';
    component.testBranch = 'branch-b';
    fixture.detectChanges();

    // Switch branches before first pair resolves.
    component.osBranch = 'branch-c';
    component.testBranch = 'branch-d';
    fixture.detectChanges();

    // Stale mismatch arrives late; must be ignored.
    firstOs$.next(true);
    firstOs$.complete();
    firstTest$.next(false);
    firstTest$.complete();
    fixture.detectChanges();
    expect(getAlertElement()).toBeNull();

    // Current pair resolves as compatible.
    secondOs$.next(true);
    secondOs$.complete();
    secondTest$.next(true);
    secondTest$.complete();
    fixture.detectChanges();
    expect(getAlertElement()).toBeNull();
  });
});
