import {Component, signal} from '@angular/core';
import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {NEVER, of, Subject, throwError} from 'rxjs';
import {IPresetTestBuildResolution} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {TestBuildFieldComponent} from './test-build-field.component';
import {
  ITestBuildFieldState,
  TEST_BUILD_DEBOUNCE_MS,
} from './test-build-helpers';

@Component({
  standalone: true,
  imports: [TestBuildFieldComponent],
  template: `
    <app-test-build-field
      [assignmentId]="assignmentId()"
      [presetId]="presetId()"
      [osBuild]="osBuild()"
      [board]="board()"
      [model]="model()"
      [value]="value()"
      [allowManualFallback]="allowManualFallback()"
      [fallbackRequired]="fallbackRequired()"
      [preResolved]="preResolved()"
      (retryBatch)="batchRetries = batchRetries + 1"
      (valueChange)="onValueChange($event)"
      (stateChange)="onStateChange($event)"
    />
    <button
      type="button"
      [disabled]="!latestState()?.isValid"
      data-testid="host-submit"
    >
      Launch
    </button>
  `,
})
class TestHostComponent {
  readonly assignmentId = signal('a-1');
  readonly presetId = signal('p-cts');
  readonly osBuild = signal('15200215');
  readonly board = signal('brya');
  readonly model = signal('vell');
  readonly value = signal('');
  readonly allowManualFallback = signal(true);
  readonly fallbackRequired = signal(false);
  readonly preResolved = signal<IPresetTestBuildResolution | undefined>(
    undefined
  );
  batchRetries = 0;
  readonly latestState = signal<ITestBuildFieldState | null>(null);
  readonly emittedValues: string[] = [];
  readonly emittedStates: ITestBuildFieldState[] = [];

  onValueChange(next: string): void {
    this.emittedValues.push(next);
    this.value.set(next);
  }

  onStateChange(next: ITestBuildFieldState): void {
    this.emittedStates.push(next);
    this.latestState.set(next);
  }
}

function androidResolution(
  overrides: Partial<IPresetTestBuildResolution> = {}
): IPresetTestBuildResolution {
  return {
    presetId: 'p-cts',
    suite: 'cts',
    defaultBuild: {
      source: 'PINNED',
      buildId: '15300001',
      displayName: '',
      device: 'brya',
      branch: 'git_main-cts',
    },
    required: false,
    allowOverride: true,
    warnings: [],
    input: {
      kind: 'android_build',
      targets: ['test_suites_x86_64'],
      branchLookupTargets: ['aosp_x86_64'],
      defaultBranch: 'git_main-cts',
      branchLocked: false,
    },
    ...overrides,
  };
}

describe('TestBuildFieldComponent', () => {
  let spy: jasmine.SpyObj<PresetBuildSuggestionsService>;

  function setup(
    configure?: (s: jasmine.SpyObj<PresetBuildSuggestionsService>) => void,
    initHost?: (host: TestHostComponent) => void
  ): {
    fixture: ComponentFixture<TestHostComponent>;
    host: TestHostComponent;
    el: HTMLElement;
  } {
    spy = jasmine.createSpyObj<PresetBuildSuggestionsService>(
      'PresetBuildSuggestionsService',
      [
        'getAndroidBuildBranch',
        'listBranches',
        'listBuilds',
        'resolvePresetTestBuilds',
        'listDrive',
      ]
    );
    spy.getAndroidBuildBranch.and.returnValue(of(''));
    spy.listBranches.and.returnValue(of([]));
    spy.listBuilds.and.returnValue(of([]));
    spy.resolvePresetTestBuilds.and.returnValue(of([]));
    spy.listDrive.and.returnValue(of([]));
    configure?.(spy);

    TestBed.configureTestingModule({
      imports: [TestHostComponent, NoopAnimationsModule],
      providers: [{provide: PresetBuildSuggestionsService, useValue: spy}],
    });

    const fixture = TestBed.createComponent(TestHostComponent);
    const host = fixture.componentInstance;
    initHost?.(host);
    fixture.detectChanges();
    return {fixture, host, el: fixture.nativeElement as HTMLElement};
  }

  function query<T extends HTMLElement = HTMLElement>(
    el: HTMLElement,
    testId: string
  ): T | null {
    return el.querySelector<T>(`[data-testid="${testId}"]`);
  }

  function typeInto(
    fixture: ComponentFixture<TestHostComponent>,
    el: HTMLElement,
    value: string
  ): HTMLInputElement {
    const input = query<HTMLInputElement>(el, 'test-build-input')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    return input;
  }

  it('renders android_build mode with server-driven branch, unlocked switcher, hint, and override/Reset', () => {
    const {fixture, host, el} = setup(s => {
      s.resolvePresetTestBuilds.and.returnValue(of([androidResolution()]));
      s.listBuilds.and.returnValue(of(['15300001', '15300002']));
    });

    expect(query(el, 'test-build-android-field')).not.toBeNull();
    expect(query(el, 'test-build-drive-field')).toBeNull();
    expect(query(el, 'test-build-hint')?.textContent).toContain(
      'Default: pinned 15300001 (on git_main-cts, for brya).'
    );
    expect(spy.listBuilds).toHaveBeenCalledWith('brya', 'git_main-cts', [
      'test_suites_x86_64',
    ]);
    // Unlocked defaultBranch keeps "Change branch" visible.
    expect(query(el, 'toggle-branch-picker-btn')?.textContent?.trim()).toBe(
      'Change branch'
    );
    expect(host.latestState()).toEqual(
      jasmine.objectContaining({value: '', required: false, isValid: true})
    );

    // Entering an override shows overrideLabel + Reset, and Reset emits ''.
    typeInto(fixture, el, '15300002');
    expect(query(el, 'test-build-override-cue')?.textContent).toContain(
      'Overrides pinned 15300001'
    );
    expect(host.value()).toBe('15300002');

    query<HTMLButtonElement>(el, 'test-build-reset-btn')!.click();
    fixture.detectChanges();
    expect(host.value()).toBe('');
    expect(query(el, 'test-build-override-cue')).toBeNull();
  });

  it('locks branch switching in android_build mode when branchLocked is true', () => {
    const {el} = setup(s => {
      s.resolvePresetTestBuilds.and.returnValue(
        of([
          androidResolution({
            defaultBuild: {
              source: 'TEST_BRANCH',
              buildId: '',
              displayName: '',
              device: '',
              branch: 'git_main-locked',
            },
            input: {
              kind: 'android_build',
              targets: ['test_suites_x86_64'],
              branchLookupTargets: ['aosp_x86_64'],
              defaultBranch: 'git_main-locked',
              branchLocked: true,
            },
          }),
        ])
      );
      s.listBuilds.and.returnValue(of(['15400001']));
    });

    expect(query(el, 'toggle-branch-picker-btn')).toBeNull();
    expect(query(el, 'test-build-hint')?.textContent).toContain(
      'Default: latest build on git_main-locked.'
    );
  });

  it('preserves user input across loading and debounced osBuild re-resolution without blocking', fakeAsync(() => {
    const pending$ = new Subject<IPresetTestBuildResolution[]>();
    spy = jasmine.createSpyObj<PresetBuildSuggestionsService>(
      'PresetBuildSuggestionsService',
      [
        'getAndroidBuildBranch',
        'listBranches',
        'listBuilds',
        'resolvePresetTestBuilds',
        'listDrive',
      ]
    );
    spy.getAndroidBuildBranch.and.returnValue(of(''));
    spy.listBranches.and.returnValue(of([]));
    spy.listBuilds.and.returnValue(of([]));
    spy.listDrive.and.returnValue(of([]));
    spy.resolvePresetTestBuilds.and.returnValues(
      pending$,
      of([
        androidResolution({
          defaultBuild: {
            source: 'PINNED',
            buildId: '15999999',
            displayName: '',
            device: 'brya',
            branch: 'git_main-cts',
          },
        }),
      ])
    );

    TestBed.configureTestingModule({
      imports: [TestHostComponent, NoopAnimationsModule],
      providers: [{provide: PresetBuildSuggestionsService, useValue: spy}],
    });
    const fixture = TestBed.createComponent(TestHostComponent);
    const host = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    // While loading, manual input is immediately editable.
    expect(query(el, 'test-build-loading-spinner')).not.toBeNull();
    typeInto(fixture, el, '15555555');
    expect(host.value()).toBe('15555555');

    // Resolution arrives: switches to android_build without overwriting user input.
    pending$.next([androidResolution()]);
    pending$.complete();
    fixture.detectChanges();
    expect(query(el, 'test-build-android-field')).not.toBeNull();
    expect(query<HTMLInputElement>(el, 'test-build-input')!.value).toBe(
      '15555555'
    );

    // Changing osBuild re-resolves after 300ms and still preserves user input.
    host.osBuild.set('15999000');
    fixture.detectChanges();
    tick(TEST_BUILD_DEBOUNCE_MS);
    fixture.detectChanges();
    expect(host.value()).toBe('15555555');
    expect(query(el, 'test-build-override-cue')?.textContent).toContain(
      'Overrides pinned 15999999'
    );
  }));

  it('shows warnings and resolve errors with inline Retry and respects fallbackRequired', () => {
    const {fixture, host, el} = setup(
      s => {
        s.resolvePresetTestBuilds.and.returnValues(
          of([
            androidResolution({
              warnings: ['Pin lookup timed out.', 'Using OS build.'],
            }),
          ]),
          throwError(() => new Error('unavailable'))
        );
      },
      h => h.fallbackRequired.set(true)
    );

    expect(query(el, 'test-build-warnings')?.textContent).toContain(
      'Pin lookup timed out. · Using OS build.'
    );
    expect(host.latestState()?.required).toBeFalse();

    query<HTMLButtonElement>(el, 'retry-resolve-btn')!.click();
    fixture.detectChanges();
    expect(query(el, 'test-build-resolve-error')).not.toBeNull();
    expect(host.latestState()?.error).toBeTrue();
    expect(host.latestState()?.required).toBeTrue();
    expect(host.latestState()?.isValid).toBeFalse();
    typeInto(fixture, el, '123');
    expect(query(el, 'test-build-override-cue')).toBeNull();
    expect(query(el, 'test-build-reset-btn')?.textContent).toContain('Clear');
  });

  it('announces the initial lookup even without a manual field', () => {
    const {el} = setup(
      s => s.resolvePresetTestBuilds.and.returnValue(NEVER),
      h => h.allowManualFallback.set(false)
    );
    expect(query(el, 'test-build-input')).toBeNull();
    expect(query(el, 'test-build-resolving')?.textContent).toContain(
      'Resolving default test build'
    );
  });

  it('only suggests manual entry after failure when an input is visible', () => {
    const {fixture, host, el} = setup(s => {
      s.resolvePresetTestBuilds.and.returnValue(
        throwError(() => new Error('unavailable'))
      );
    });
    expect(query(el, 'test-build-resolve-error')?.textContent).toContain(
      'enter one above'
    );
    host.allowManualFallback.set(false);
    fixture.detectChanges();
    expect(query(el, 'test-build-input')).toBeNull();
    expect(query(el, 'test-build-resolve-error')?.textContent).not.toContain(
      'enter one above'
    );
  });

  it('renders read-only note when input is null and allowOverride is false', () => {
    const {el} = setup(s => {
      s.resolvePresetTestBuilds.and.returnValue(
        of([
          androidResolution({
            allowOverride: false,
            input: null,
          }),
        ])
      );
    });

    expect(query(el, 'test-build-readonly')).not.toBeNull();
    expect(query(el, 'test-build-input')).toBeNull();
  });
});
