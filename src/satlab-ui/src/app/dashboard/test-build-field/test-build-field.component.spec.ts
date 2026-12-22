import {TestbedHarnessEnvironment} from '@angular/cdk/testing/testbed';
import {MatAutocompleteHarness} from '@angular/material/autocomplete/testing';
import {MatSelectHarness} from '@angular/material/select/testing';
import {Component, signal} from '@angular/core';
import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {NEVER, of, Subject, throwError} from 'rxjs';
import {IDriveFile, IPresetTestBuildResolution} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {ITestBuildChoice} from './test-build-choice';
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
      [savedChoice]="savedChoice()"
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
  readonly savedChoice = signal<ITestBuildChoice | undefined>(undefined);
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
    this.savedChoice.set(next.choice);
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

function driveResolution(
  overrides: Partial<IPresetTestBuildResolution> = {}
): IPresetTestBuildResolution {
  return {
    presetId: 'p-sts',
    suite: 'sts',
    defaultBuild: {
      source: 'PINNED_MULTI_ARCH',
      buildId: '',
      displayName: 'android-sts-17-{arch}.zip',
      device: 'brya',
      branch: '',
    },
    required: true,
    allowOverride: true,
    warnings: [],
    input: {
      kind: 'drive_archive',
      driveType: 'sts',
      pinnedVariants: [
        {
          arch: 'arm64',
          testBuild: 'id-arm64',
          testBuildName: 'android-sts-17-arm64.zip',
        },
        {
          arch: 'x86_64',
          testBuild: 'id-x86',
          testBuildName: 'android-sts-17-x86_64.zip',
        },
      ],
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
        'listTestTargets',
        'listBuilds',
        'resolvePresetTestBuilds',
        'listDrive',
      ]
    );
    spy.getAndroidBuildBranch.and.returnValue(of(''));
    spy.listBranches.and.returnValue(of([]));
    spy.listTestTargets.and.returnValue(of([]));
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

  function queryAll<T extends HTMLElement = HTMLElement>(
    el: HTMLElement,
    testId: string
  ): T[] {
    return Array.from(el.querySelectorAll<T>(`[data-testid="${testId}"]`));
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
    expect(query(el, 'test-branch-select')).not.toBeNull();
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

  it('clears dependent values in order and scopes build suggestions to the chosen target', async () => {
    const {el, fixture, host} = setup(s => {
      s.listBranches.and.returnValue(of(['main', 'other']));
      s.listTestTargets.and.callFake(b =>
        of(b === 'other' ? ['second'] : ['first', 'second'])
      );
      s.resolvePresetTestBuilds.and.returnValue(
        of([
          androidResolution({
            input: {
              kind: 'android_build',
              targets: ['lookup-only'],
              branchLookupTargets: ['lookup'],
              defaultBranch: 'main',
              branchLocked: false,
              targetSelectable: true,
              defaultTarget: 'first',
            },
          }),
        ])
      );
    });
    const loader = TestbedHarnessEnvironment.loader(fixture);
    const branch = await loader.getHarness(MatSelectHarness);
    const target = await loader.getHarness(
      MatAutocompleteHarness.with({
        selector: '[data-testid="test-target-input"]',
      })
    );
    expect(query(el, 'test-source')).toBeNull();
    expect(spy.listBuilds).toHaveBeenCalledOnceWith('brya', 'main', ['first']);
    typeInto(fixture, el, '123');
    await branch.clickOptions({text: 'other'});
    expect(host.value()).toBe('');
    expect(await target.getValue()).toBe('');
    expect(spy.listTestTargets).toHaveBeenCalledWith('other');
    expect(host.latestState()?.issue).toBe('Target required');
    await target.selectOption({text: 'second'});
    expect(spy.listBuilds).toHaveBeenCalledWith('brya', 'other', ['second']);
    expect(host.latestState()?.issue).toBe('Build required');
    expect(query(el, 'test-build-hint')?.textContent).toContain(
      'Select or enter a build ID'
    );
    typeInto(fixture, el, '456');
    expect(query(el, 'test-build-hint')).toBeNull();
    expect(host.latestState()?.testTarget).toBe('second');
    await target.clear();
    expect(host.value()).toBe('');
    expect(host.latestState()?.isValid).toBeFalse();
    query(el, 'reset-test-source')!.click();
    fixture.detectChanges();
    expect(host.latestState()?.isValid).toBeTrue();
    expect(await branch.getValueText()).toBe('main');
    expect(await target.getValue()).toBe('first');
  });

  it('keeps the current target when listed on the new branch and waits while loading or failed', async () => {
    const otherTargets$ = new Subject<string[]>();
    const retryTargets$ = new Subject<string[]>();
    const {el, fixture, host} = setup(s => {
      s.listBranches.and.returnValue(of(['main', 'other', 'broken']));
      s.listTestTargets.and.returnValues(
        of(['first', 'second']),
        otherTargets$,
        throwError(() => new Error('unavailable')),
        retryTargets$
      );
      s.resolvePresetTestBuilds.and.returnValue(
        of([
          androidResolution({
            input: {
              kind: 'android_build',
              targets: [],
              branchLookupTargets: ['lookup'],
              defaultBranch: 'main',
              branchLocked: false,
              targetSelectable: true,
              defaultTarget: 'first',
            },
          }),
        ])
      );
    });
    const loader = TestbedHarnessEnvironment.loader(fixture);
    const branch = await loader.getHarness(MatSelectHarness);
    const target = await loader.getHarness(
      MatAutocompleteHarness.with({
        selector: '[data-testid="test-target-input"]',
      })
    );
    typeInto(fixture, el, '123');
    await branch.clickOptions({text: 'other'});
    expect(host.value()).toBe('');
    expect(host.latestState()?.isValid).toBeFalse();
    expect(host.latestState()?.issue).toBe('Loading targets');

    typeInto(fixture, el, '456');
    expect(host.latestState()?.isValid).toBeFalse();

    otherTargets$.next(['first', 'third']);
    otherTargets$.complete();
    fixture.detectChanges();
    expect(await target.getValue()).toBe('first');
    expect(host.latestState()?.isValid).toBeTrue();

    await branch.clickOptions({text: 'broken'});
    expect(host.value()).toBe('');
    expect(host.latestState()?.isValid).toBeFalse();
    expect(host.latestState()?.issue).toBe('Targets unavailable');
    typeInto(fixture, el, '789');
    expect(host.latestState()?.isValid).toBeFalse();

    query<HTMLButtonElement>(el, 'retry-test-targets-btn')!.click();
    fixture.detectChanges();
    retryTargets$.next(['only-broken']);
    retryTargets$.complete();
    fixture.detectChanges();
    expect(await target.getValue()).toBe('');
    expect(host.value()).toBe('');
    expect(host.latestState()?.issue).toBe('Target required');
    expect(host.latestState()?.isValid).toBeFalse();
  });

  for (const batch of [false, true]) {
    it(`stops waiting for targets when a refresh makes them fixed (${
      batch ? 'batch' : 'own'
    } resolution)`, async () => {
      const resolution = (targetSelectable: boolean) =>
        androidResolution({
          input: {
            kind: 'android_build',
            targets: ['fixed'],
            branchLookupTargets: ['lookup'],
            defaultBranch: 'main',
            branchLocked: false,
            targetSelectable,
            defaultTarget: 'first',
          },
        });
      const resolutions$ = new Subject<IPresetTestBuildResolution[]>();
      const {el, fixture, host} = setup(
        s => {
          s.listBranches.and.returnValue(of(['main', 'other']));
          s.listTestTargets.and.callFake(b =>
            b === 'other' ? NEVER : of(['first'])
          );
          s.resolvePresetTestBuilds.and.returnValue(resolutions$);
        },
        h => {
          if (batch) h.preResolved.set(resolution(true));
        }
      );
      const refresh = (targetSelectable: boolean) => {
        if (batch) {
          host.preResolved.set(resolution(targetSelectable));
        } else {
          resolutions$.next([resolution(targetSelectable)]);
        }
        fixture.detectChanges();
      };
      refresh(true);
      const branch = await TestbedHarnessEnvironment.loader(fixture).getHarness(
        MatSelectHarness
      );
      await branch.clickOptions({text: 'other'});
      typeInto(fixture, el, '123');
      expect(host.latestState()?.issue).toBe('Loading targets');

      refresh(false);
      expect(host.latestState()?.issue).toBe('');
      expect(host.latestState()?.isValid).toBeTrue();
      expect(host.latestState()?.choice?.branch).toBe('other');
      expect(host.value()).toBe('123');
    });
  }

  it('drops the target check together with a choice cleared by the batch owner', async () => {
    const res = androidResolution({
      input: {
        kind: 'android_build',
        targets: [],
        branchLookupTargets: ['lookup'],
        defaultBranch: 'main',
        branchLocked: false,
        targetSelectable: true,
        defaultTarget: 'first',
      },
    });
    const {fixture, host} = setup(
      s => {
        s.listBranches.and.returnValue(of(['main', 'other']));
        s.listTestTargets.and.callFake(b =>
          b === 'other'
            ? throwError(() => new Error('unavailable'))
            : of(['first'])
        );
      },
      h => h.preResolved.set(res)
    );
    const branch = await TestbedHarnessEnvironment.loader(fixture).getHarness(
      MatSelectHarness
    );
    await branch.clickOptions({text: 'other'});
    expect(host.latestState()?.issue).toBe('Targets unavailable');

    host.savedChoice.set(undefined);
    host.preResolved.set({...res});
    fixture.detectChanges();
    expect(host.latestState()?.choice).toBeUndefined();
    expect(host.latestState()?.issue).toBeUndefined();
    expect(host.latestState()?.isValid).toBeTrue();
  });

  it('drops the previous source on an incompatible OS refresh', fakeAsync(() => {
    const {el, fixture, host} = setup(s =>
      s.resolvePresetTestBuilds.and.returnValues(
        of([
          androidResolution({alternativeInputs: [driveResolution().input!]}),
        ]),
        of([androidResolution()])
      )
    );
    expect(spy.listDrive).not.toHaveBeenCalled();
    query(el, 'source-drive_archive')!.click();
    fixture.detectChanges();
    typeInto(fixture, el, 'file-id');
    host.osBuild.set('999');
    fixture.detectChanges();
    tick(TEST_BUILD_DEBOUNCE_MS);
    fixture.detectChanges();
    expect(host.value()).toBe('');
    expect(query(el, 'test-choice-cleared')).not.toBeNull();
    expect(query(el, 'test-source')).toBeNull();
  }));

  it('uses batch results for Drive and Android without resolving per row', () => {
    const {fixture, host, el} = setup(undefined, h => {
      h.presetId.set('p-sts');
      h.preResolved.set(driveResolution({warnings: ['Retry lookup']}));
    });
    expect(spy.listDrive).toHaveBeenCalledOnceWith('sts');
    query(el, 'retry-resolve-btn')!.click();
    expect(host.batchRetries).toBe(1);

    host.preResolved.set(androidResolution({presetId: 'p-sts'}));
    fixture.detectChanges();
    typeInto(fixture, el, '15300001');
    expect(query(el, 'test-build-android-field')).not.toBeNull();
    expect(query(el, 'test-build-override-cue')).toBeNull();
    expect(spy.resolvePresetTestBuilds).not.toHaveBeenCalled();
    query(el, 'test-build-reset-btn')!.click();
    expect(host.value()).toBe('');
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

  it('renders drive_archive mode, selects pinned variants and Drive options by ID while displaying filename', () => {
    const files: IDriveFile[] = [
      {id: 'id-arm64', name: 'android-sts-17-arm64.zip'},
      {id: 'id-other', name: 'android-sts-16-arm64.zip'},
    ];
    const {fixture, host, el} = setup(
      s => {
        s.resolvePresetTestBuilds.and.returnValue(of([driveResolution()]));
        s.listDrive.and.returnValue(of(files));
      },
      h => h.presetId.set('p-sts')
    );

    expect(query(el, 'test-build-drive-field')).not.toBeNull();
    expect(query(el, 'drive-suggestions-caption')?.textContent).toContain(
      '2 STS archives available in Drive.'
    );
    expect(host.latestState()?.required).toBeTrue();
    expect(host.latestState()?.isValid).toBeFalse();
    expect(query<HTMLButtonElement>(el, 'host-submit')!.disabled).toBeTrue();

    // Pinned variant quick-picks emit canonical Drive ID and show filename.
    const chips = queryAll<HTMLButtonElement>(el, 'pinned-variant-btn');
    expect(chips.length).toBe(2);
    chips[0].click();
    fixture.detectChanges();
    expect(host.value()).toBe('id-arm64');
    expect(host.latestState()?.displayName).toBe('android-sts-17-arm64.zip');
    expect(query<HTMLInputElement>(el, 'test-build-input')!.value).toBe(
      'android-sts-17-arm64.zip'
    );
    expect(chips[0].getAttribute('aria-pressed')).toBe('true');
    expect(query(el, 'test-build-override-cue')).toBeNull();
    expect(query(el, 'test-build-reset-btn')?.textContent).toContain('Clear');
    expect(host.latestState()?.isValid).toBeTrue();

    // Typing after selecting replaces with raw text (e.g. Backspace or manual ID).
    typeInto(fixture, el, 'id-other');
    expect(host.value()).toBe('id-other');

    // Selecting from autocomplete dropdown emits canonical ID and shows filename.
    const input = query<HTMLInputElement>(el, 'test-build-input')!;
    input.focus();
    input.dispatchEvent(new Event('focusin'));
    fixture.detectChanges();
    const panelId = input.getAttribute('aria-controls')!;
    const options = Array.from(
      document
        .getElementById(panelId)!
        .querySelectorAll<HTMLElement>('[data-testid="drive-file-option"]')
    );
    expect(options.length).toBe(1);
    options[0].click();
    fixture.detectChanges();
    expect(host.value()).toBe('id-other');
    expect(query(el, 'test-build-override-cue')).not.toBeNull();
    expect(input.value).toBe('android-sts-16-arm64.zip');
    expect(host.latestState()?.displayName).toBe('android-sts-16-arm64.zip');

    query(el, 'test-build-reset-btn')!.click();
    fixture.detectChanges();
    expect(host.value()).toBe('');
    expect(host.latestState()?.displayName).toBeUndefined();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });

  it('refreshes a restored Drive ID when its filename arrives without changing the submitted value', () => {
    const files = new Subject<IDriveFile[]>();
    const {fixture, host, el} = setup(
      s => s.listDrive.and.returnValue(files),
      h => {
        h.presetId.set('p-sts');
        h.preResolved.set(driveResolution());
        h.value.set('id-other');
      }
    );
    const input = query<HTMLInputElement>(el, 'test-build-input')!;
    expect(input.value).toBe('id-other');
    expect(host.latestState()?.displayName).toBeUndefined();

    files.next([{id: 'id-other', name: 'archive.zip'}]);
    files.complete();
    fixture.detectChanges();
    expect(input.value).toBe('archive.zip');
    expect(host.latestState()?.displayName).toBe('archive.zip');
    expect(host.latestState()?.value).toBe('id-other');
    expect(host.emittedValues).toEqual([]);
  });

  it('allows manual Drive ID paste and inline Retry when listDrive fails', () => {
    const {fixture, host, el} = setup(
      s => {
        s.resolvePresetTestBuilds.and.returnValue(of([driveResolution()]));
        s.listDrive.and.returnValues(
          throwError(() => new Error('drive down')),
          of([{id: 'id-1', name: 'android-sts-17-arm64.zip'}])
        );
      },
      h => h.presetId.set('p-sts')
    );

    expect(query(el, 'drive-suggestions-caption')?.textContent).toContain(
      "Couldn't load STS archives from Drive."
    );
    typeInto(fixture, el, '1aBcDeFgHiJkLmNoP');
    expect(host.value()).toBe('1aBcDeFgHiJkLmNoP');

    query<HTMLButtonElement>(el, 'retry-drive-btn')!.click();
    fixture.detectChanges();
    expect(query(el, 'drive-suggestions-caption')?.textContent).toContain(
      '1 STS archive available in Drive.'
    );
    expect(document.activeElement).toBe(query(el, 'test-build-input'));
    // User's pasted Drive ID is preserved.
    expect(host.value()).toBe('1aBcDeFgHiJkLmNoP');
  });

  it('preserves user input across loading and debounced osBuild re-resolution without blocking', fakeAsync(() => {
    const pending$ = new Subject<IPresetTestBuildResolution[]>();
    spy = jasmine.createSpyObj<PresetBuildSuggestionsService>(
      'PresetBuildSuggestionsService',
      [
        'getAndroidBuildBranch',
        'listBranches',
        'listTestTargets',
        'listBuilds',
        'resolvePresetTestBuilds',
        'listDrive',
      ]
    );
    spy.getAndroidBuildBranch.and.returnValue(of(''));
    spy.listBranches.and.returnValue(of([]));
    spy.listTestTargets.and.returnValue(of([]));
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

  it('shows warnings, respects fallbackRequired on initial error, and blocks post-resolution errors until Retry (SRC-6)', async () => {
    const {fixture, host, el} = setup(
      s => {
        s.resolvePresetTestBuilds.and.returnValues(
          throwError(() => new Error('unavailable')),
          of([
            androidResolution({
              warnings: ['Pin lookup timed out.', 'Using OS build.'],
              alternativeInputs: [driveResolution().input!],
              input: {
                kind: 'android_build',
                targets: [],
                branchLookupTargets: ['lookup'],
                defaultBranch: 'main',
                branchLocked: false,
                targetSelectable: true,
                defaultTarget: 'first',
              },
            }),
          ]),
          throwError(() => new Error('unavailable')),
          of([
            androidResolution({
              alternativeInputs: [driveResolution().input!],
              input: {
                kind: 'android_build',
                targets: [],
                branchLookupTargets: ['lookup'],
                defaultBranch: 'main',
                branchLocked: false,
                targetSelectable: true,
                defaultTarget: 'first',
              },
            }),
          ])
        );
        s.listBranches.and.returnValue(of(['main', 'other']));
        s.listTestTargets.and.returnValue(of(['first', 'second']));
      },
      h => h.fallbackRequired.set(true)
    );

    expect(query(el, 'test-build-resolve-error')).not.toBeNull();
    expect(host.latestState()?.error).toBeTrue();
    expect(host.latestState()?.required).toBeTrue();
    expect(host.latestState()?.isValid).toBeFalse();
    typeInto(fixture, el, '123');
    expect(query(el, 'test-build-override-cue')).toBeNull();
    expect(query(el, 'test-build-reset-btn')?.textContent).toContain('Clear');
    expect(host.latestState()?.isValid).toBeTrue();

    query<HTMLButtonElement>(el, 'retry-resolve-btn')!.click();
    fixture.detectChanges();
    expect(query(el, 'test-build-warnings')?.textContent).toContain(
      'Pin lookup timed out. · Using OS build.'
    );
    expect(host.latestState()?.required).toBeFalse();

    const loader = TestbedHarnessEnvironment.loader(fixture);
    const branch = await loader.getHarness(MatSelectHarness);
    const target = await loader.getHarness(
      MatAutocompleteHarness.with({
        selector: '[data-testid="test-target-input"]',
      })
    );
    await branch.clickOptions({text: 'other'});
    await target.selectOption({text: 'second'});
    typeInto(fixture, el, '15999999');

    query<HTMLButtonElement>(el, 'retry-resolve-btn')!.click();
    fixture.detectChanges();
    expect(query(el, 'test-build-resolve-error')?.textContent).toContain(
      'Retry before launching.'
    );
    expect(query(el, 'test-choice-cleared')).toBeNull();
    expect(host.value()).toBe('15999999');
    expect(host.latestState()?.choice).toEqual({
      kind: 'android_build',
      branch: 'other',
      target: 'second',
    });
    expect(host.latestState()?.isValid).toBeFalse();

    query<HTMLButtonElement>(el, 'retry-resolve-btn')!.click();
    fixture.detectChanges();
    expect(query(el, 'test-build-resolve-error')).toBeNull();
    expect(host.value()).toBe('15999999');
    expect(host.latestState()?.testTarget).toBe('second');
    expect(host.latestState()?.isValid).toBeTrue();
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
