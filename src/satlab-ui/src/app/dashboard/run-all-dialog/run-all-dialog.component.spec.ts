import {WritableSignal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MAT_DIALOG_DATA, MatDialogRef} from '@angular/material/dialog';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {provideRouter} from '@angular/router';
import {of, Subject, throwError} from 'rxjs';
import {IDut} from '../../models/dut';
import {
  IAssignmentView,
  ILaunchAssignmentPresetsResult,
  IPresetView,
} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {PresetsDashboardService} from '../../services/presets-dashboard.service';
import {
  IRunAllDialogData,
  RunAllDialogComponent,
} from './run-all-dialog.component';

function makeDut(
  hostname: string,
  status = 'READY',
  pools: string[] = ['pool-main']
): IDut {
  return {
    address: '192.168.1.2',
    name: hostname,
    hostname,
    board: 'brya',
    model: 'vell',
    pools,
    poolString: pools.join(','),
    mac: 'aa:bb:cc:dd:ee:ff',
    isMauiOnly: false,
    isConnected: true,
    hasTestImage: false,
    hasAndroidDesktopImage: true,
    status,
    isAccessible: true,
    isServoWiredCorrectly: true,
    statusHintText: '',
    ccdStatus: 'OPEN',
    testlabEnabled: '',
    dimensions: {},
    hasPermission: true,
  };
}

function makePreset(overrides: Partial<IPresetView> = {}): IPresetView {
  return {
    presetId: 'p-cts',
    presetVersion: 1,
    displayName: 'CTS Core Suite',
    description: 'CTS suite',
    signoffRequired: true,
    overridden: false,
    launchable: true,
    tab: 'SUITE',
    singleDut: false,
    testBuild: 'OPTIONAL',
    customizable: true,
    requiresOsBuild: true,
    osTarget: '',
    testBranch: '',
    testTarget: '',
    ...overrides,
  };
}

function makeAssignment(
  overrides: Partial<IAssignmentView> = {}
): IAssignmentView {
  return {
    assignmentId: 'a-1',
    displayName: 'DVT Checklist',
    state: 'ACTIVE',
    board: 'brya',
    model: 'vell',
    cycle: 1,
    osBuild: '15200215',
    presets: [
      makePreset({presetId: 'p-cts', displayName: 'CTS Core Suite'}),
      makePreset({presetId: 'p-gts', displayName: 'GTS Full Suite'}),
      makePreset({
        presetId: 'p-labqual',
        displayName: 'LabQual',
        tab: 'LABQUAL',
      }),
      makePreset({
        presetId: 'p-wifi',
        displayName: 'Wi-Fi AVL',
        tab: 'AVL',
        singleDut: true,
      }),
      makePreset({
        presetId: 'p-future',
        displayName: 'Next-Gen Telemetry',
        tab: 'UNKNOWN',
        launchable: false,
      }),
    ],
    ...overrides,
  };
}

function makeResult(
  overrides: Partial<ILaunchAssignmentPresetsResult> = {}
): ILaunchAssignmentPresetsResult {
  return {results: [], errors: [], skippedPresetIds: [], ...overrides};
}

interface IFailureParts {
  presetName: string;
  beforeCode: string;
  codeToken: string;
  afterCode: string;
}

/** Protected members of RunAllDialogComponent exercised by these tests. */
interface IRunAllTestApi {
  readonly stateLabel: string;
  readonly isChoosable: boolean;
  osBuildRequired(): boolean;
  launchButtonLabel(): string;
  dialogTitle(): string;
  runnableCountText(): string;
  chosenPresets(): readonly IPresetView[];
  allChosen(): boolean;
  someChosen(): boolean;
  isChosen(preset: IPresetView): boolean;
  toggleChosen(preset: IPresetView): void;
  toggleAllChosen(): void;
  readonly availableDuts: readonly IDut[];
  readonly dutsLoading: boolean;
  readonly dutsError: string | null;
  readonly individualSkippedPresets: ReadonlyArray<{
    preset: IPresetView;
    reason: string;
  }>;
  readonly selectedPool: WritableSignal<string>;
  readonly osBuild: WritableSignal<string>;
  readonly confirmSupplemental: WritableSignal<boolean>;
  readonly requiresSupplementalConfirm: WritableSignal<boolean>;
  readonly showExcludedDetails: WritableSignal<boolean>;
  readonly isSubmitting: WritableSignal<boolean>;
  readonly errorMessage: WritableSignal<string>;
  readonly result: WritableSignal<ILaunchAssignmentPresetsResult | null>;
  isOsBuildOverridden(): boolean;
  canSubmit(): boolean;
  poolOptionLabel(pool: string): string;
  presetDisplayName(presetId: string): string;
  formatFailureParts(rawError: string): IFailureParts;
  resultExcludedCounts(): {notIncluded: number; unsupported: number};
  safeLink(url: string): string | null;
  formatBuildLink(safeUrl: string): string;
  toggleExcludedDetails(): void;
  resetOsBuild(): void;
  submit(): void;
}

describe('RunAllDialogComponent', () => {
  let dashboardSpy: jasmine.SpyObj<PresetsDashboardService>;
  let suggestionsSpy: jasmine.SpyObj<PresetBuildSuggestionsService>;
  let dialogRefStub: {disableClose: boolean; close: jasmine.Spy};
  let fixture: ComponentFixture<RunAllDialogComponent>;
  let api: IRunAllTestApi;
  let el: HTMLElement;

  async function createDialog(
    data: IRunAllDialogData,
    options: {
      withDialogRef?: boolean;
      configureSuggestions?: (
        spy: jasmine.SpyObj<PresetBuildSuggestionsService>
      ) => void;
    } = {}
  ): Promise<ComponentFixture<RunAllDialogComponent>> {
    const withDialogRef = options.withDialogRef ?? true;
    dashboardSpy = jasmine.createSpyObj<PresetsDashboardService>(
      'PresetsDashboardService',
      ['launchAssignmentPresets']
    );
    suggestionsSpy = jasmine.createSpyObj<PresetBuildSuggestionsService>(
      'PresetBuildSuggestionsService',
      ['getAndroidBuildBranch', 'listBranches', 'listBuilds']
    );
    suggestionsSpy.getAndroidBuildBranch.and.returnValue(of(''));
    suggestionsSpy.listBranches.and.returnValue(of([]));
    suggestionsSpy.listBuilds.and.returnValue(of([]));
    options.configureSuggestions?.(suggestionsSpy);
    dialogRefStub = {
      disableClose: false,
      close: jasmine.createSpy('close'),
    };

    await TestBed.configureTestingModule({
      imports: [RunAllDialogComponent, NoopAnimationsModule],
      providers: [
        provideRouter([]),
        {provide: MAT_DIALOG_DATA, useValue: data},
        {
          provide: MatDialogRef,
          useValue: withDialogRef ? dialogRefStub : null,
        },
        {provide: PresetsDashboardService, useValue: dashboardSpy},
        {provide: PresetBuildSuggestionsService, useValue: suggestionsSpy},
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RunAllDialogComponent);
    api = fixture.componentInstance as unknown as IRunAllTestApi;
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    return fixture;
  }

  function query<T extends HTMLElement = HTMLElement>(
    testId: string
  ): T | null {
    return el.querySelector<T>(`[data-testid="${testId}"]`);
  }

  function submitBtn(): HTMLButtonElement | null {
    return query<HTMLButtonElement>('submit-run-all-btn');
  }

  function typeInto(testId: string, value: string): void {
    const input = query<HTMLInputElement>(testId);
    expect(input).withContext(testId).not.toBeNull();
    input!.value = value;
    input!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function clickSupplementalCheckbox(): void {
    query('run-all-supplemental-checkbox')
      ?.querySelector<HTMLInputElement>('input')
      ?.click();
    fixture.detectChanges();
  }

  /** Presets that are all bulk-runnable and do not provision an OS. */
  function noOsPresets(): IPresetView[] {
    return [
      makePreset({presetId: 'p-a', displayName: 'A', requiresOsBuild: false}),
      makePreset({presetId: 'p-b', displayName: 'B', requiresOsBuild: false}),
    ];
  }

  it('separates individual-skipped vs unsupported presets, maps failure presetId to displayName, formats LUCI links, and toggles disableClose', async () => {
    await createDialog({
      assignment: makeAssignment(),
      availablePools: ['pool-main'],
      availableDuts: [
        makeDut('dut-1', 'READY', ['pool-main']),
        makeDut('dut-2', 'READY', ['pool-main']),
      ],
    });

    expect(api.poolOptionLabel('pool-main')).toBe('pool-main (2/2 ready)');

    expect(query('run-all-title')?.textContent?.trim()).toBe('Run presets');
    const subtitle = query('run-all-subtitle')?.textContent ?? '';
    expect(subtitle).toContain('DVT Checklist');
    expect(subtitle).toContain('brya / vell');
    expect(subtitle).toContain('Cycle 1');
    expect(subtitle).toContain('Active');

    const runnableText = query('runnable-list')?.textContent ?? '';
    expect(runnableText).toContain('CTS Core Suite');
    expect(runnableText).toContain('GTS Full Suite');

    expect(query('excluded-summary')?.textContent).toContain(
      '2 run individually · 1 unsupported'
    );
    expect(query('skipped-list')).toBeNull();
    expect(query('unsupported-list')).toBeNull();

    query<HTMLButtonElement>('toggle-excluded-details-btn')?.click();
    fixture.detectChanges();

    const skippedText = query('skipped-list')?.textContent ?? '';
    expect(skippedText).toContain('LabQual');
    expect(skippedText).toContain(
      'LabQual requires selecting DUTs individually'
    );
    expect(skippedText).toContain('Wi-Fi AVL');
    expect(skippedText).not.toContain('Next-Gen Telemetry');

    const unsupportedText = query('unsupported-list')?.textContent ?? '';
    expect(unsupportedText).toContain('Next-Gen Telemetry');
    expect(unsupportedText).toContain(
      "Can't be launched from this dashboard. Contact your Google support team if you need to run it."
    );
    // Details headings stay neutral: these presets are not errors.
    for (const list of ['skipped-list', 'unsupported-list']) {
      const heading = query(list)?.firstElementChild as HTMLElement;
      expect(getComputedStyle(heading).color).toBe('rgb(95, 99, 104)');
    }

    expect(submitBtn()?.disabled).toBeFalse();
    expect(submitBtn()?.textContent).toContain('Launch 2 presets');
    expect(submitBtn()?.textContent).not.toContain('preset(s)');

    const pending$ = new Subject<ILaunchAssignmentPresetsResult>();
    dashboardSpy.launchAssignmentPresets.and.returnValue(
      pending$.asObservable()
    );

    submitBtn()?.focus();
    submitBtn()?.click();
    fixture.detectChanges();
    expect(dialogRefStub.disableClose).toBeTrue();
    expect(api.isSubmitting()).toBeTrue();
    expect(document.activeElement).toBe(query('run-all-title'));
    expect(api.canSubmit()).toBeFalse();
    expect(submitBtn()?.textContent).toContain('Launching...');

    pending$.next(
      makeResult({
        results: [
          {
            presetId: 'p-cts',
            buildLinks: [
              '  https://ci.chromium.org/ui/p/chromeos/builders/test_runner/test_runner/b8723419901  ',
            ],
            cliPreview: 'satlab run ...',
          },
        ],
        errors: ['p-gts: no idle DUTs matching pool pool-main'],
        skippedPresetIds: ['p-labqual', 'p-wifi', 'p-future'],
      })
    );
    pending$.complete();
    fixture.detectChanges();
    await Promise.resolve();

    expect(dialogRefStub.disableClose).toBeFalse();
    expect(api.isSubmitting()).toBeFalse();
    expect(document.activeElement).toBe(query('run-all-title'));
    expect(dashboardSpy.launchAssignmentPresets).toHaveBeenCalledOnceWith({
      assignmentId: 'a-1',
      selection: 'ALL',
      osBuild: '15200215',
      pool: 'pool-main',
      confirmSupplemental: false,
      presetIds: ['p-cts', 'p-gts'],
    });

    expect(query('run-all-summary')).not.toBeNull();
    const errorsText = query('partial-errors')?.textContent ?? '';
    expect(errorsText).toContain(
      'GTS Full Suite: no idle DUTs matching pool pool-main'
    );
    expect(errorsText).not.toContain('p-gts:');
    expect(query('partial-errors')?.querySelector('code')?.textContent).toBe(
      'pool-main'
    );
    expect(query('run-all-title')?.textContent?.trim()).toBe(
      'Launched 1 of 2 presets'
    );

    const link = query<HTMLAnchorElement>('bulk-build-link');
    const canonical =
      'https://ci.chromium.org/ui/p/chromeos/builders/test_runner/test_runner/b8723419901';
    expect(link?.getAttribute('href')).toBe(canonical);
    expect(link?.getAttribute('title')).toBe(canonical);
    expect(link?.textContent).toContain('LUCI build b8723419901');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link?.getAttribute('target')).toBe('_blank');

    const summaryText = (query('run-all-summary')?.textContent ?? '').replace(
      /\s+/g,
      ' '
    );
    expect(summaryText).toContain('1 launched');
    expect(summaryText).toContain('1 failed');
    expect(summaryText).toContain('2 not included');
    expect(summaryText).toContain('1 unsupported');
    expect(el.textContent).not.toContain('Run individually');
    expect(query('result-view-jobs-link')?.textContent).toContain('View jobs');
    expect(submitBtn()).toBeNull();
    expect(el.querySelector('.cancel-btn')?.textContent?.trim()).toBe('Close');

    // A result locks the form: further submits are ignored.
    expect(api.canSubmit()).toBeFalse();
    api.submit();
    expect(dashboardSpy.launchAssignmentPresets).toHaveBeenCalledTimes(1);
  });

  describe('runnable presets and labels', () => {
    it('cannot submit when there are 0 runnable presets', async () => {
      await createDialog({
        assignment: makeAssignment({
          presets: [
            makePreset({presetId: 'p-lq', tab: 'LABQUAL'}),
            makePreset({presetId: 'p-x', launchable: false}),
          ],
        }),
        availablePools: ['pool-main'],
      });

      expect(api.launchButtonLabel()).toBe('Launch');
      expect(api.dialogTitle()).toBe('Run presets');
      expect(query('run-all-none-chosen-hint')).not.toBeNull();
      expect(query('run-all-skip-provision-note')).toBeNull();
      expect(api.osBuildRequired()).toBeFalse();
      expect(api.canSubmit()).toBeFalse();
      expect(submitBtn()?.disabled).toBeTrue();

      api.submit();
      expect(dashboardSpy.launchAssignmentPresets).not.toHaveBeenCalled();
    });

    it('lists only unsupported presets in the excluded summary when nothing runs individually', async () => {
      await createDialog({
        assignment: makeAssignment({
          presets: [
            makePreset({presetId: 'p-a'}),
            makePreset({presetId: 'p-x', launchable: false, tab: 'TEST'}),
          ],
        }),
        availablePools: ['pool-main'],
      });

      expect(query('excluded-summary')?.textContent).toContain('1 unsupported');
      expect(query('excluded-summary')?.textContent).not.toContain(
        'run individually'
      );
      api.toggleExcludedDetails();
      fixture.detectChanges();
      expect(query('skipped-list')).toBeNull();
      expect(query('unsupported-list')?.textContent).toContain(
        "Can't be launched from this dashboard. Contact your Google support team if you need to run it."
      );
    });

    it('hides the excluded summary when every preset is runnable', async () => {
      await createDialog({
        assignment: makeAssignment({presets: [makePreset()]}),
        availablePools: ['pool-main'],
      });

      expect(query('excluded-summary')).toBeNull();
      expect(api.launchButtonLabel()).toBe('Launch 1 preset');
    });

    it('falls back to a generic skip reason when no specific bulk-skip reason applies', async () => {
      // Defensive branch: simulate a preset whose tab reads as LABQUAL for the
      // bulk-eligibility check but as SUITE afterwards, so getBulkSkipReason()
      // finds no specific reason.
      let tabReads = 0;
      const flaky = {
        ...makePreset({presetId: 'p-flaky', displayName: 'Flaky'}),
        get tab() {
          tabReads++;
          return tabReads === 1 ? 'LABQUAL' : 'SUITE';
        },
      } as unknown as IPresetView;

      await createDialog({
        assignment: makeAssignment({presets: [flaky]}),
        availablePools: ['pool-main'],
      });

      expect(api.individualSkippedPresets.length).toBe(1);
      expect(api.individualSkippedPresets[0].reason).toBe(
        'Skipped in bulk launch'
      );
    });

    it('expands and collapses excluded details with aria-expanded', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
      });

      const toggle = query<HTMLButtonElement>('toggle-excluded-details-btn')!;
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.textContent).toContain('Show details');

      toggle.click();
      fixture.detectChanges();
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(toggle.textContent).toContain('Hide details');
      expect(query('skipped-list')).not.toBeNull();

      toggle.click();
      fixture.detectChanges();
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(api.showExcludedDetails()).toBeFalse();
      expect(query('skipped-list')).toBeNull();
    });
  });

  describe('stateLabel', () => {
    const cases: ReadonlyArray<[string, string]> = [
      ['ACTIVE', 'Active'],
      ['COMPLETED', 'Completed'],
      ['UPCOMING', 'Upcoming'],
      ['PAUSED', 'PAUSED'],
      ['', 'Unknown'],
      ['toString', 'toString'],
    ];
    for (const [state, label] of cases) {
      it(`renders "${label}" for state "${state}"`, async () => {
        await createDialog({
          assignment: makeAssignment({state}),
          availablePools: ['pool-main'],
        });
        expect(api.stateLabel).toBe(label);
        expect(query('run-all-subtitle')?.textContent).toContain(label);
      });
    }
  });

  describe('OS build', () => {
    it('hides OS build, shows skip-provision note, and sends empty osBuild when no runnable preset provisions an OS', async () => {
      await createDialog({
        assignment: makeAssignment({
          presets: [
            ...noOsPresets(),
            // Excluded presets never make OS build required.
            makePreset({presetId: 'p-lq', tab: 'LABQUAL'}),
          ],
        }),
        availablePools: ['pool-main'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));

      expect(api.osBuildRequired()).toBeFalse();
      expect(api.osBuild()).toBe('');
      expect(api.isOsBuildOverridden()).toBeFalse();
      expect(query('run-all-os-build-input')).toBeNull();
      expect(query('run-all-skip-provision-note')?.textContent).toContain(
        'Skips OS provisioning'
      );
      expect(api.canSubmit()).toBeTrue();

      // Even a stray value is not sent when no preset provisions an OS.
      api.osBuild.set('999');
      expect(api.isOsBuildOverridden()).toBeFalse();
      submitBtn()?.click();

      expect(dashboardSpy.launchAssignmentPresets).toHaveBeenCalledOnceWith({
        assignmentId: 'a-1',
        selection: 'ALL',
        osBuild: '',
        pool: 'pool-main',
        confirmSupplemental: false,
        presetIds: ['p-a', 'p-b'],
      });
    });

    it('requires OS build when any runnable preset provisions an OS', async () => {
      await createDialog({
        assignment: makeAssignment({
          presets: [...noOsPresets(), makePreset({presetId: 'p-os'})],
        }),
        availablePools: ['pool-main'],
      });

      expect(api.osBuildRequired()).toBeTrue();
      expect(query('run-all-skip-provision-note')).toBeNull();
      expect(query('run-all-os-build-input')).not.toBeNull();
      expect(api.canSubmit()).toBeTrue();

      typeInto('run-all-os-build-input', '   ');
      expect(api.canSubmit()).toBeFalse();
      expect(submitBtn()?.disabled).toBeTrue();
    });

    it('shows required hint and blocks submit when the cycle has no OS build', async () => {
      await createDialog({
        assignment: makeAssignment({osBuild: '', presets: [makePreset()]}),
        availablePools: ['pool-main'],
      });

      expect(api.osBuild()).toBe('');
      expect(el.textContent).toContain(
        'Required. Enter the Android Desktop OS build ID.'
      );
      expect(api.canSubmit()).toBeFalse();

      typeInto('run-all-os-build-input', '15200999');
      expect(api.canSubmit()).toBeTrue();
      expect(api.isOsBuildOverridden()).toBeFalse();
    });

    it('tolerates a missing cycle OS build on init and reset', async () => {
      await createDialog({
        assignment: makeAssignment({
          osBuild: undefined as unknown as string,
          presets: [makePreset()],
        }),
        availablePools: ['pool-main'],
      });

      expect(api.osBuild()).toBe('');
      api.osBuild.set('123');
      api.resetOsBuild();
      expect(api.osBuild()).toBe('');
    });

    it('prefills a trimmed padded cycle build with no override cue and sends it trimmed', async () => {
      await createDialog({
        assignment: makeAssignment({osBuild: ' 123 ', presets: [makePreset()]}),
        availablePools: ['pool-main'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));
      await fixture.whenStable();

      expect(api.osBuild()).toBe('123');
      expect(query<HTMLInputElement>('run-all-os-build-input')?.value).toBe(
        '123'
      );
      expect(api.isOsBuildOverridden()).toBeFalse();
      expect(query('run-all-os-build-override-cue')).toBeNull();
      expect(el.textContent).toContain(
        'Pre-filled from cycle 1. Edit to override.'
      );
      expect(el.textContent).not.toContain('(15200215)');

      submitBtn()?.click();
      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0].osBuild
      ).toBe('123');
    });

    it('sends an explicit trimmed OS build even when it equals the cycle build', async () => {
      await createDialog({
        assignment: makeAssignment({presets: [makePreset()]}),
        availablePools: ['pool-main'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));

      typeInto('run-all-os-build-input', '  15200215  ');
      expect(api.isOsBuildOverridden()).toBeFalse();
      expect(query('run-all-os-build-override-cue')).toBeNull();

      submitBtn()?.click();
      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0].osBuild
      ).toBe('15200215');
    });

    it('uses singular Launch 1 preset label and shows OS build override cue with Reset', async () => {
      await createDialog({
        assignment: makeAssignment({
          presets: [makePreset({presetId: 'p-cts', displayName: 'CTS'})],
        }),
        availablePools: ['pool-main'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));

      expect(submitBtn()?.textContent).toContain('Launch 1 preset');
      expect(query('run-all-os-build-override-cue')).toBeNull();

      typeInto('run-all-os-build-input', ' 15200999 ');
      expect(api.isOsBuildOverridden()).toBeTrue();
      expect(query('run-all-os-build-override-cue')?.textContent).toContain(
        'Overrides cycle build 15200215'
      );

      const resetBtn = query<HTMLButtonElement>('run-all-os-build-reset-btn')!;
      resetBtn.focus();
      resetBtn.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(query('run-all-os-build-override-cue')).toBeNull();
      const osInput = query<HTMLInputElement>('run-all-os-build-input');
      expect(osInput?.value).toBe('15200215');
      expect(document.activeElement).toBe(osInput);

      typeInto('run-all-os-build-input', ' 15200999 ');
      submitBtn()?.click();
      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0].osBuild
      ).toBe('15200999');
    });
  });

  describe('pool selection', () => {
    it('auto-selects the only available pool', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-only'],
      });

      expect(api.selectedPool()).toBe('pool-only');
      expect(query('run-all-pool-select')).not.toBeNull();
      expect(query('run-all-pool-input')).toBeNull();
      expect(api.canSubmit()).toBeTrue();
    });

    it('does not auto-select when several pools are available', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-a', 'pool-b'],
        availableDuts: [makeDut('dut-1', 'READY', ['pool-a'])],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));

      expect(api.selectedPool()).toBe('');
      expect(api.canSubmit()).toBeFalse();
      expect(api.poolOptionLabel('pool-a')).toBe('pool-a (1/1 ready)');
      expect(api.poolOptionLabel('pool-b')).toBe('pool-b');

      api.selectedPool.set(' pool-b ');
      fixture.detectChanges();
      expect(api.canSubmit()).toBeTrue();
      submitBtn()?.click();
      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0].pool
      ).toBe('pool-b');
    });

    it('uses a manual pool input when no pools are available and sends the trimmed typed pool', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: [],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));

      expect(api.availableDuts).toEqual([]);
      expect(query('run-all-pool-select')).toBeNull();
      expect(query('run-all-pool-input')).not.toBeNull();
      expect(el.textContent).toContain(
        'No enrolled pools detected for brya / vell'
      );
      expect(query('run-all-duts-error')).toBeNull();
      expect(query('run-all-duts-loading')).toBeNull();
      expect(api.canSubmit()).toBeFalse();

      typeInto('run-all-pool-input', '  manual-pool  ');
      expect(api.canSubmit()).toBeTrue();
      submitBtn()?.click();
      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0].pool
      ).toBe('manual-pool');
    });

    it('shows the DUT fetch error and manual pool hint when dutsError is set', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: [],
        dutsError: 'Failed to load DUTs.',
        dutsLoading: true,
      });

      expect(api.dutsError).toBe('Failed to load DUTs.');
      expect(query('run-all-duts-error')?.textContent).toContain(
        'Failed to load DUTs. Enter the pool manually.'
      );
      expect(query('run-all-duts-loading')).toBeNull();
      expect(el.textContent).toContain(
        'Pool list unavailable. Enter the pool name.'
      );
    });

    it('says the list may be outdated when dutsError is set alongside cached pools', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
        dutsError: 'Failed to refresh DUTs.',
      });

      expect(query('run-all-duts-error')?.textContent).toContain(
        'Failed to refresh DUTs. List may be outdated.'
      );
      expect(query('run-all-duts-error')?.textContent).not.toContain(
        'Enter the pool manually.'
      );
    });

    it('normalizes an empty dutsError to null', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
        dutsError: '',
      });

      expect(api.dutsError).toBeNull();
      expect(api.dutsLoading).toBeFalse();
      expect(query('run-all-duts-error')).toBeNull();
    });

    it('shows the loading note when DUTs are loading and no pools are known', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: [],
        dutsLoading: true,
      });

      expect(api.dutsLoading).toBeTrue();
      expect(query('run-all-duts-loading')?.textContent).toContain(
        'Enrolled DUTs were still loading'
      );
      expect(el.textContent).toContain(
        'Pool list unavailable. Enter the pool name.'
      );
    });

    it('hides the loading note when pools are already known', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
        dutsLoading: true,
      });

      expect(query('run-all-duts-loading')).toBeNull();
    });
  });

  describe('supplemental confirmation', () => {
    it('requires supplemental confirmation checkbox when assignment is COMPLETED', async () => {
      await createDialog({
        assignment: makeAssignment({state: 'COMPLETED'}),
        availablePools: ['pool-main'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));

      expect(query('run-all-supplemental-box')).not.toBeNull();
      expect(submitBtn()?.disabled).toBeTrue();
      expect(api.canSubmit()).toBeFalse();

      clickSupplementalCheckbox();

      expect(api.confirmSupplemental()).toBeTrue();
      expect(submitBtn()?.disabled).toBeFalse();
      const pending$ = new Subject<ILaunchAssignmentPresetsResult>();
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        pending$.asObservable()
      );
      submitBtn()?.click();
      fixture.detectChanges();
      expect(
        query('run-all-supplemental-checkbox')!.querySelector<HTMLInputElement>(
          'input'
        )!.disabled
      ).toBeTrue();

      pending$.next(makeResult());
      pending$.complete();
      fixture.detectChanges();
      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0]
          .confirmSupplemental
      ).toBeTrue();
    });

    it('never sends confirmSupplemental for ACTIVE assignments', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));

      expect(query('run-all-supplemental-box')).toBeNull();
      api.confirmSupplemental.set(true);
      api.submit();
      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0]
          .confirmSupplemental
      ).toBeFalse();
    });

    it('recovers when an ACTIVE checklist is completed while the dialog is open', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        throwError(() => ({
          message:
            'rpc error: supplemental confirmation required for completed assignment',
        }))
      );

      submitBtn()?.focus();
      submitBtn()?.click();
      fixture.detectChanges();
      await Promise.resolve();

      expect(document.activeElement).toBe(query('run-all-title'));
      expect(dialogRefStub.disableClose).toBeFalse();
      expect(api.requiresSupplementalConfirm()).toBeTrue();
      expect(api.confirmSupplemental()).toBeFalse();
      expect(query('run-all-supplemental-box')).not.toBeNull();
      expect(query('run-all-error')?.textContent).toContain(
        'This checklist was completed while this dialog was open.'
      );
      expect(api.canSubmit()).toBeFalse();
      expect(submitBtn()?.disabled).toBeTrue();

      clickSupplementalCheckbox();
      expect(api.canSubmit()).toBeTrue();

      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));
      submitBtn()?.click();
      fixture.detectChanges();

      expect(dashboardSpy.launchAssignmentPresets).toHaveBeenCalledTimes(2);
      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0]
      ).toEqual({
        assignmentId: 'a-1',
        selection: 'ALL',
        osBuild: '15200215',
        pool: 'pool-main',
        confirmSupplemental: true,
        presetIds: ['p-cts', 'p-gts'],
      });
      expect(query('run-all-error')).toBeNull();
      expect(query('run-all-summary')).not.toBeNull();
    });

    it('shows the raw supplemental error when confirmation was already required', async () => {
      await createDialog({
        assignment: makeAssignment({state: 'COMPLETED'}),
        availablePools: ['pool-main'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        throwError(() => ({
          message: '  Supplemental confirmation required (stale)  ',
        }))
      );
      clickSupplementalCheckbox();

      submitBtn()?.click();
      fixture.detectChanges();

      expect(api.confirmSupplemental()).toBeTrue();
      expect(api.errorMessage()).toBe(
        'Supplemental confirmation required (stale)'
      );
    });
  });

  describe('errors and disableClose', () => {
    async function submitWithError(err: unknown): Promise<void> {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        throwError(() => err)
      );
      submitBtn()?.focus();
      submitBtn()?.click();
      fixture.detectChanges();
      await Promise.resolve();
      expect(document.activeElement).toBe(query('run-all-title'));
    }

    it('displays inline error and re-enables dialog close when RPC fails', async () => {
      await submitWithError(new Error('Backend RPC unavailable'));

      expect(dialogRefStub.disableClose).toBeFalse();
      expect(api.isSubmitting()).toBeFalse();
      expect(query('run-all-error')?.textContent).toContain(
        'Backend RPC unavailable'
      );
      // The form stays available for a retry.
      expect(api.canSubmit()).toBeTrue();
    });

    it('maps DEADLINE_EXCEEDED (code 4) to the launch timeout message', async () => {
      await submitWithError({code: 4, message: 'deadline'});
      expect(api.errorMessage()).toBe(
        'Request timed out. Jobs may still be launching \u2014 check View jobs.'
      );
    });

    it('maps UNIMPLEMENTED (code 12) to the update-required message', async () => {
      await submitWithError({code: 12});
      expect(api.errorMessage()).toContain('Satlab RPC server update required');
    });

    it('falls back to a generic message when the error has no message', async () => {
      await submitWithError({});
      expect(query('run-all-error')?.textContent).toContain(
        'Failed to launch assignment presets.'
      );
    });

    it('holds disableClose while submitting and releases it after an async error', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
      });
      const pending$ = new Subject<ILaunchAssignmentPresetsResult>();
      dashboardSpy.launchAssignmentPresets.and.returnValue(pending$);
      api.errorMessage.set('previous error');

      api.submit();
      fixture.detectChanges();
      expect(dialogRefStub.disableClose).toBeTrue();
      expect(api.errorMessage()).toBe('');
      expect(
        el.querySelector<HTMLButtonElement>('.cancel-btn')?.disabled
      ).toBeTrue();

      pending$.error(new Error('boom'));
      fixture.detectChanges();
      expect(dialogRefStub.disableClose).toBeFalse();
      expect(api.isSubmitting()).toBeFalse();
      expect(api.errorMessage()).toBe('boom');
    });

    it('works without a MatDialogRef (null) on success and error', async () => {
      await createDialog(
        {assignment: makeAssignment(), availablePools: ['pool-main']},
        {withDialogRef: false}
      );
      const pending$ = new Subject<ILaunchAssignmentPresetsResult>();
      dashboardSpy.launchAssignmentPresets.and.returnValue(pending$);

      expect(() => api.submit()).not.toThrow();
      expect(api.isSubmitting()).toBeTrue();
      pending$.error(new Error('nope'));
      expect(api.errorMessage()).toBe('nope');

      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));
      expect(() => api.submit()).not.toThrow();
      expect(api.result()).toEqual(makeResult());
      expect(dialogRefStub.disableClose).toBeFalse();
    });

    it('skips queued focus when destroyed before microtask runs', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
      });
      const pending$ = new Subject<ILaunchAssignmentPresetsResult>();
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        pending$.asObservable()
      );
      submitBtn()?.focus();
      submitBtn()?.click();
      fixture.detectChanges();

      pending$.error(new Error('late'));
      fixture.destroy();
      await Promise.resolve();
      expect(pending$.observed).toBeFalse();
    });
  });

  describe('result rendering', () => {
    async function renderResult(
      res: ILaunchAssignmentPresetsResult,
      assignment = makeAssignment()
    ): Promise<void> {
      await createDialog({assignment, availablePools: ['pool-main']});
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(res));
      submitBtn()?.click();
      fixture.detectChanges();
    }

    it('counts pre-flight exclusions once and adds server-skipped presets they miss', async () => {
      const res = makeResult({
        skippedPresetIds: ['p-labqual', 'p-future', 'p-ghost', 'p-gts'],
      });
      await renderResult(res);

      // p-labqual and p-future are already in the pre-flight lists; unknown
      // p-ghost and runnable p-gts (skipped by a newer server checklist) add
      // to "not included".
      expect(api.resultExcludedCounts()).toEqual({
        notIncluded: 4,
        unsupported: 1,
      });
      expect(api.presetDisplayName('p-ghost')).toBe('p-ghost');
      expect(api.presetDisplayName('p-cts')).toBe('CTS Core Suite');

      const summaryText = (query('run-all-summary')?.textContent ?? '').replace(
        /\s+/g,
        ' '
      );
      expect(summaryText).toContain('4 not included');
      expect(summaryText).toContain('1 unsupported');
      expect(api.dialogTitle()).toBe('0 presets launched');
      expect(query('partial-errors')).toBeNull();
      expect(query('launched-preset-item')).toBeNull();
    });

    it('keeps excluded counts accurate when a subset is launched', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
        selectedPresetIds: ['p-cts'],
      });
      expect(api.resultExcludedCounts()).toEqual({
        notIncluded: 2,
        unsupported: 1,
      });
      // The server ignores unselected presets, so it reports nothing skipped.
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        of(
          makeResult({
            results: [{presetId: 'p-cts', buildLinks: [], cliPreview: ''}],
          })
        )
      );
      submitBtn()?.click();
      fixture.detectChanges();

      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0]
          .presetIds
      ).toEqual(['p-cts']);
      const summaryText = (query('run-all-summary')?.textContent ?? '').replace(
        /\s+/g,
        ' '
      );
      expect(summaryText).toContain('1 launched');
      expect(summaryText).toContain('0 failed');
      expect(summaryText).toContain('2 not included');
      expect(summaryText).toContain('1 unsupported');
      expect(api.dialogTitle()).toBe('1 preset launched');
    });

    it('uses singular preset in the result title when 0 of 1 attempted preset launched', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
        selectedPresetIds: ['p-cts'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        of(makeResult({errors: ['p-cts: pool empty']}))
      );
      submitBtn()?.click();
      fixture.detectChanges();

      expect(query('run-all-title')?.textContent?.trim()).toBe(
        'Launched 0 of 1 preset'
      );
    });

    it('counts an unknown server-skipped preset as not included', async () => {
      await renderResult(
        makeResult({skippedPresetIds: ['p-retired']}),
        makeAssignment({
          presets: [
            makePreset({presetId: 'p-cts', displayName: 'CTS Core Suite'}),
            makePreset({presetId: 'p-gts', displayName: 'GTS Full Suite'}),
          ],
        })
      );
      expect(api.resultExcludedCounts()).toEqual({
        notIncluded: 1,
        unsupported: 0,
      });
      expect(query('run-all-summary')?.textContent).toContain('not included');
      expect(query('run-all-summary')?.textContent).not.toContain(
        'unsupported'
      );
    });

    it('hides skipped sections when nothing was skipped', async () => {
      await renderResult(
        makeResult({
          results: [{presetId: 'p-cts', buildLinks: [], cliPreview: ''}],
        }),
        makeAssignment({
          presets: [
            makePreset({presetId: 'p-cts', displayName: 'CTS Core Suite'}),
            makePreset({presetId: 'p-gts', displayName: 'GTS Full Suite'}),
          ],
        })
      );

      expect(query('run-all-summary')?.textContent).not.toContain(
        'not included'
      );
      expect(query('run-all-summary')?.textContent).not.toContain(
        'unsupported'
      );
      expect(query('run-all-title')?.textContent?.trim()).toBe(
        '1 preset launched'
      );
      expect(query('launched-preset-item')?.textContent).toContain(
        'CTS Core Suite'
      );
    });

    it('renders safe build links as labeled anchors and blocks unsafe links', async () => {
      await renderResult(
        makeResult({
          results: [
            {
              presetId: 'p-cts',
              buildLinks: [
                'https://example.com/builds/42',
                'http://insecure.example.com/b/1',
                'javascript:alert(1)',
              ],
              cliPreview: '',
            },
          ],
        })
      );

      const links = el.querySelectorAll<HTMLAnchorElement>(
        '[data-testid="bulk-build-link"]'
      );
      expect(links.length).toBe(1);
      expect(links[0].getAttribute('href')).toBe(
        'https://example.com/builds/42'
      );
      expect(links[0].textContent).toContain('example.com/builds/42');
      const blocked = Array.from(el.querySelectorAll('.unsafe-link-text')).map(
        e => e.textContent?.trim()
      );
      expect(blocked).toEqual([
        'Blocked non-HTTPS link: http://insecure.example.com/b/1',
        'Blocked non-HTTPS link: javascript:alert(1)',
      ]);
      expect(api.safeLink('http://x.test')).toBeNull();
      expect(api.formatBuildLink('https://ci.chromium.org/b/123')).toBe(
        'LUCI build b123'
      );
    });

    it('highlights pool tokens in rendered failures', async () => {
      await renderResult(
        makeResult({
          errors: [
            'p-cts: pool "my-pool" busy',
            'pool is required',
            'unknown-preset: in pool lab-7',
          ],
        })
      );

      const rows = Array.from(
        query('partial-errors')?.querySelectorAll('.leading-snug') ?? []
      );
      expect(rows.length).toBe(3);
      expect(rows[0].querySelector('.font-medium')?.textContent).toBe(
        'CTS Core Suite:'
      );
      expect(rows[0].querySelector('code')?.textContent).toBe('my-pool');
      expect(rows[1].querySelector('code')).toBeNull();
      expect(rows[1].querySelector('.font-medium')).toBeNull();
      expect(rows[1].textContent).toContain('pool is required');
      expect(rows[2].querySelector('.font-medium')).toBeNull();
      expect(rows[2].querySelector('code')?.textContent).toBe('lab-7');
    });
  });

  describe('formatFailureParts', () => {
    beforeEach(async () => {
      await createDialog({
        assignment: makeAssignment({
          presets: [
            makePreset({presetId: 'preset-a', displayName: 'Preset A'}),
          ],
        }),
        availablePools: ['pool-main'],
      });
    });

    it('does not highlight prose "pool is required"', () => {
      expect(api.formatFailureParts('pool is required')).toEqual({
        presetName: '',
        beforeCode: 'pool is required',
        codeToken: '',
        afterCode: '',
      });
    });

    it('does not highlight "POOL preset does not accept ..."', () => {
      const raw = 'POOL preset does not accept DUT hostnames';
      expect(api.formatFailureParts(raw)).toEqual({
        presetName: '',
        beforeCode: raw,
        codeToken: '',
        afterCode: '',
      });
    });

    it('maps known preset prefix and highlights a quoted pool', () => {
      expect(api.formatFailureParts('preset-a: pool "my-pool" busy')).toEqual({
        presetName: 'Preset A',
        beforeCode: 'pool ',
        codeToken: 'my-pool',
        afterCode: ' busy',
      });
    });

    it("highlights a single-quoted pool after 'pool:'", () => {
      expect(api.formatFailureParts("bad pool: 'q-pool' here")).toEqual({
        presetName: '',
        beforeCode: 'bad pool: ',
        codeToken: 'q-pool',
        afterCode: ' here',
      });
    });

    it('highlights pool=foo', () => {
      expect(api.formatFailureParts('no DUTs for pool=foo now')).toEqual({
        presetName: '',
        beforeCode: 'no DUTs for pool=',
        codeToken: 'foo',
        afterCode: ' now',
      });
    });

    it('highlights pool: bar for a known preset', () => {
      expect(api.formatFailureParts('preset-a: pool: bar')).toEqual({
        presetName: 'Preset A',
        beforeCode: 'pool: ',
        codeToken: 'bar',
        afterCode: '',
      });
    });

    it('highlights "in pool baz-1"', () => {
      expect(api.formatFailureParts('no idle DUTs in pool baz-1.')).toEqual({
        presetName: '',
        beforeCode: 'no idle DUTs in pool ',
        codeToken: 'baz-1',
        afterCode: '.',
      });
    });

    it('highlights "matching pool partner-dvt-pool"', () => {
      expect(
        api.formatFailureParts('no idle DUTs matching pool partner-dvt-pool')
      ).toEqual({
        presetName: '',
        beforeCode: 'no idle DUTs matching pool ',
        codeToken: 'partner-dvt-pool',
        afterCode: '',
      });
    });

    it('highlights a bare "pool name" but never English stopwords', () => {
      expect(api.formatFailureParts('pool lab-9 has no DUTs')).toEqual({
        presetName: '',
        beforeCode: 'pool ',
        codeToken: 'lab-9',
        afterCode: ' has no DUTs',
      });
      expect(api.formatFailureParts('pool not specified').codeToken).toBe('');
      expect(api.formatFailureParts('POOL preset needs a pool').codeToken).toBe(
        ''
      );
    });

    it('does not highlight stopwords after "in pool" or "pool:"', () => {
      expect(
        api.formatFailureParts('the DUT in pool is offline').codeToken
      ).toBe('');
      expect(api.formatFailureParts('pool: required').codeToken).toBe('');
      expect(api.formatFailureParts('pool=EMPTY').codeToken).toBe('');
    });

    it('keeps an unknown prefix as part of the detail', () => {
      expect(api.formatFailureParts('other-preset: failed hard')).toEqual({
        presetName: '',
        beforeCode: 'other-preset: failed hard',
        codeToken: '',
        afterCode: '',
      });
    });

    it('handles errors without a colon or with a leading colon', () => {
      expect(api.formatFailureParts('launch failed')).toEqual({
        presetName: '',
        beforeCode: 'launch failed',
        codeToken: '',
        afterCode: '',
      });
      expect(api.formatFailureParts(':preset-a').presetName).toBe('');
    });
  });

  describe('preset selection', () => {
    /** Three runnable presets; only p-os provisions an OS. */
    function choosablePresets(): IPresetView[] {
      return [
        ...noOsPresets(),
        makePreset({presetId: 'p-os', displayName: 'OS Suite'}),
        makePreset({presetId: 'p-lq', displayName: 'LabQual', tab: 'LABQUAL'}),
      ];
    }

    async function createChoosable(
      selectedPresetIds?: readonly string[],
      state = 'ACTIVE'
    ): Promise<void> {
      await createDialog({
        assignment: makeAssignment({state, presets: choosablePresets()}),
        availablePools: ['pool-main'],
        ...(selectedPresetIds ? {selectedPresetIds} : {}),
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));
    }

    function presetCheckboxes(): HTMLInputElement[] {
      return Array.from(
        el.querySelectorAll<HTMLInputElement>(
          '[data-testid="runnable-preset-checkbox"] input[type="checkbox"]'
        )
      );
    }

    function clickPreset(index: number): void {
      presetCheckboxes()[index].click();
      fixture.detectChanges();
    }

    function masterBox(): HTMLInputElement | null {
      return el.querySelector<HTMLInputElement>(
        '[data-testid="toggle-all-presets-checkbox"] input[type="checkbox"]'
      );
    }

    function clickMaster(): void {
      masterBox()?.click();
      fixture.detectChanges();
    }

    function lastLaunchParams() {
      return dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0];
    }

    it('checks every runnable preset by default and names all of them in the launch', async () => {
      await createChoosable();

      expect(api.isChoosable).toBeTrue();
      expect(presetCheckboxes().map(input => input.checked)).toEqual([
        true,
        true,
        true,
      ]);
      // The whole label is part of the checkbox, so clicking it toggles.
      expect(
        el.querySelectorAll('[data-testid="runnable-preset-checkbox"]')[2]
          .textContent
      ).toContain('OS Suite');
      expect(query('runnable-heading')?.textContent).toContain(
        'Presets to launch'
      );
      expect(query('runnable-heading')?.textContent).toContain('(3 of 3)');
      expect(masterBox()?.checked).toBeTrue();
      expect(masterBox()?.indeterminate).toBeFalse();
      expect(query('run-all-concurrency-hint')).toBeNull();
      expect(query('run-all-title')?.textContent?.trim()).toBe('Run presets');
      expect(submitBtn()?.textContent).toContain('Launch 3 presets');
      expect(api.osBuildRequired()).toBeTrue();

      submitBtn()?.click();
      // Every checked preset is still sent explicitly, so a newer server-side
      // checklist cannot launch a different set than the one confirmed here.
      expect(dashboardSpy.launchAssignmentPresets).toHaveBeenCalledOnceWith({
        assignmentId: 'a-1',
        selection: 'ALL',
        osBuild: '15200215',
        pool: 'pool-main',
        confirmSupplemental: false,
        presetIds: ['p-a', 'p-b', 'p-os'],
      });
    });

    it('pre-selects the checklist selection and sends it as an explicit presetIds subset', async () => {
      await createChoosable(['p-os', 'p-a']);

      expect(presetCheckboxes().map(input => input.checked)).toEqual([
        true,
        false,
        true,
      ]);
      // Unchecked is not disabled: labels are never dimmed.
      expect(
        Array.from(el.querySelectorAll('[data-testid="runnable-label"]')).some(
          label => label.classList.contains('opacity-60')
        )
      ).toBeFalse();
      expect(query('runnable-heading')?.textContent).toContain('(2 of 3)');
      expect(masterBox()?.checked).toBeFalse();
      expect(masterBox()?.indeterminate).toBeTrue();
      expect(api.someChosen()).toBeTrue();
      expect(api.dialogTitle()).toBe('Run presets');
      expect(submitBtn()?.textContent).toContain('Launch 2 presets');

      submitBtn()?.click();
      expect(lastLaunchParams()).toEqual({
        assignmentId: 'a-1',
        selection: 'ALL',
        osBuild: '15200215',
        pool: 'pool-main',
        confirmSupplemental: false,
        presetIds: ['p-a', 'p-os'],
      });
    });

    it('ignores unknown and non-runnable pre-selected IDs, falling back to all', async () => {
      await createChoosable(['p-lq', 'p-gone']);

      expect(api.chosenPresets().length).toBe(3);
      expect(api.allChosen()).toBeTrue();
    });

    it('treats an empty pre-selection as all runnable presets', async () => {
      await createChoosable([]);

      expect(api.chosenPresets().map(p => p.presetId)).toEqual([
        'p-a',
        'p-b',
        'p-os',
      ]);
    });

    it('keeps only runnable IDs from a mixed pre-selection', async () => {
      await createChoosable(['p-lq', 'p-b']);

      expect(api.chosenPresets().map(p => p.presetId)).toEqual(['p-b']);
      expect(query('run-all-title')?.textContent?.trim()).toBe('Run presets');
      expect(submitBtn()?.textContent).toContain('Launch 1 preset');
    });

    it('toggles presets in the dialog and updates title, count, and label', async () => {
      await createChoosable();

      clickPreset(0);
      expect(api.isChosen(choosablePresets()[0])).toBeFalse();
      expect(api.dialogTitle()).toBe('Run presets');
      expect(api.runnableCountText()).toBe('2 of 3');
      expect(submitBtn()?.textContent).toContain('Launch 2 presets');

      clickPreset(0);
      expect(api.dialogTitle()).toBe('Run presets');
      expect(submitBtn()?.textContent).toContain('Launch 3 presets');
    });

    it('derives OS build from only the chosen presets', async () => {
      await createChoosable();
      expect(query('run-all-os-build-input')).not.toBeNull();

      clickPreset(2);
      expect(api.osBuildRequired()).toBeFalse();
      expect(query('run-all-os-build-input')).toBeNull();
      expect(query('run-all-skip-provision-note')).not.toBeNull();
      // A blank OS build no longer blocks a launch without OS presets.
      api.osBuild.set('');
      fixture.detectChanges();
      expect(api.canSubmit()).toBeTrue();

      submitBtn()?.click();
      expect(lastLaunchParams()).toEqual(
        jasmine.objectContaining({osBuild: '', presetIds: ['p-a', 'p-b']})
      );
    });

    it('keeps the prefilled OS build when an OS preset is re-chosen', async () => {
      await createChoosable(['p-a']);
      expect(api.osBuildRequired()).toBeFalse();
      expect(api.osBuild()).toBe('15200215');

      clickPreset(2);
      expect(api.osBuildRequired()).toBeTrue();
      expect(api.canSubmit()).toBeTrue();
    });

    it('disables Launch with a quiet hint when every preset is unchecked', async () => {
      await createChoosable(['p-a']);
      expect(query('run-all-none-chosen-hint')).toBeNull();

      clickPreset(0);
      expect(api.chosenPresets().length).toBe(0);
      expect(api.canSubmit()).toBeFalse();
      expect(submitBtn()?.disabled).toBeTrue();
      expect(submitBtn()?.textContent).toContain('Launch');
      expect(masterBox()?.checked).toBeFalse();
      expect(masterBox()?.indeterminate).toBeFalse();
      expect(query('run-all-none-chosen-hint')?.textContent).toContain(
        'Select at least 1 preset to launch.'
      );
      expect(query('run-all-skip-provision-note')).toBeNull();

      api.submit();
      expect(dashboardSpy.launchAssignmentPresets).not.toHaveBeenCalled();
    });

    it('master checkbox selects all from a partial selection, then clears all', async () => {
      await createChoosable(['p-b']);

      clickMaster();
      expect(api.allChosen()).toBeTrue();
      expect(masterBox()?.checked).toBeTrue();

      clickMaster();
      expect(api.chosenPresets().length).toBe(0);
      expect(masterBox()?.checked).toBeFalse();
      expect(submitBtn()?.disabled).toBeTrue();

      api.toggleAllChosen();
      fixture.detectChanges();
      submitBtn()?.click();
      expect(lastLaunchParams().presetIds).toEqual(['p-a', 'p-b', 'p-os']);
    });

    it('locks preset choices while submitting', async () => {
      await createChoosable(['p-a', 'p-b']);
      const pending$ = new Subject<ILaunchAssignmentPresetsResult>();
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        pending$.asObservable()
      );

      submitBtn()?.click();
      fixture.detectChanges();

      expect(presetCheckboxes().every(input => input.disabled)).toBeTrue();
      expect(masterBox()?.disabled).toBeTrue();
    });

    it('sends the chosen subset with supplemental confirmation on COMPLETED checklists', async () => {
      await createChoosable(['p-b'], 'COMPLETED');
      clickSupplementalCheckbox();

      submitBtn()?.click();
      expect(lastLaunchParams()).toEqual(
        jasmine.objectContaining({
          confirmSupplemental: true,
          presetIds: ['p-b'],
          osBuild: '',
        })
      );
    });

    it('shows a plain icon list without checkboxes or toggle for one runnable preset', async () => {
      await createDialog({
        assignment: makeAssignment({presets: [makePreset()]}),
        availablePools: ['pool-main'],
        selectedPresetIds: ['p-cts'],
      });

      expect(api.isChoosable).toBeFalse();
      expect(presetCheckboxes().length).toBe(0);
      expect(masterBox()).toBeNull();
      expect(query('runnable-heading')?.textContent).toContain('(1)');
      expect(query('runnable-label')?.textContent).toContain('CTS Core Suite');
      expect(api.dialogTitle()).toBe('Run presets');
    });

    it('enables preset selection checkboxes when there are exactly two runnable presets', async () => {
      await createDialog({
        assignment: makeAssignment({presets: noOsPresets()}),
        availablePools: ['pool-main'],
      });

      expect(api.isChoosable).toBeTrue();
      expect(presetCheckboxes().length).toBe(2);
      expect(masterBox()).not.toBeNull();
      expect(query('runnable-heading')?.textContent).toContain('(2 of 2)');
    });

    it('notes the 4-at-a-time limit only when more than 4 presets are chosen', async () => {
      const presets = Array.from({length: 5}, (_, i) =>
        makePreset({presetId: `p-${i}`, displayName: `Suite ${i}`})
      );
      await createDialog({
        assignment: makeAssignment({presets}),
        availablePools: ['pool-main'],
      });

      expect(query('run-all-concurrency-hint')?.textContent?.trim()).toBe(
        'Runs up to 4 at a time'
      );
      clickPreset(0);
      expect(query('run-all-concurrency-hint')).toBeNull();
    });
  });

  describe('OS build suggestions reactivity', () => {
    it('reacts to unique sorted osTargets via distinctUntilChanged + switchMap and preserves Reset focus', async () => {
      const initialBuilds$ = new Subject<string[]>();
      const narrowedBuilds$ = new Subject<string[]>();
      let listBuildsCalls = 0;

      await createDialog(
        {
          assignment: makeAssignment({
            presets: [
              makePreset({
                presetId: 'p-1',
                displayName: 'CTS A',
                osTarget: 'brya-b-userdebug',
              }),
              makePreset({
                presetId: 'p-2',
                displayName: 'CTS B',
                osTarget: 'brya-a-userdebug',
              }),
              makePreset({
                presetId: 'p-3',
                displayName: 'CTS B2',
                osTarget: 'brya-a-userdebug',
              }),
            ],
          }),
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: spy => {
            spy.getAndroidBuildBranch.and.returnValue(
              of('arsp-27Q1-desktop-release')
            );
            spy.listBuilds.and.callFake(() => {
              listBuildsCalls++;
              return listBuildsCalls === 1
                ? initialBuilds$.asObservable()
                : narrowedBuilds$.asObservable();
            });
          },
        }
      );

      // Initial call gets deduplicated sorted targets and empty target hint.
      expect(suggestionsSpy.getAndroidBuildBranch).toHaveBeenCalledWith(
        '15200215',
        ''
      );
      expect(suggestionsSpy.listBuilds).toHaveBeenCalledWith(
        'brya',
        'arsp-27Q1-desktop-release',
        ['brya-a-userdebug', 'brya-b-userdebug']
      );
      // Launch stays non-blocking while builds load.
      expect(submitBtn()?.disabled).toBeFalse();

      // Unchecking p-3 leaves unique targets unchanged -> distinctUntilChanged skips RPC.
      const boxes = Array.from(
        el.querySelectorAll<HTMLElement>(
          '[data-testid="runnable-preset-checkbox"] input'
        )
      ) as HTMLInputElement[];
      boxes[2].click();
      fixture.detectChanges();
      expect(suggestionsSpy.listBuilds).toHaveBeenCalledTimes(1);

      // Unchecking p-1 narrows unique targets to ['brya-a-userdebug']:
      // cancels stale listBuilds and reuses the already-resolved cycle branch without re-calling getAndroidBuildBranch.
      boxes[0].click();
      fixture.detectChanges();
      expect(initialBuilds$.observed).toBeFalse();
      expect(suggestionsSpy.getAndroidBuildBranch).toHaveBeenCalledTimes(1);
      expect(suggestionsSpy.listBuilds).toHaveBeenCalledWith(
        'brya',
        'arsp-27Q1-desktop-release',
        ['brya-a-userdebug']
      );

      // Emit narrowed builds and verify Enter with open panel & no active option does not submit.
      narrowedBuilds$.next(['15200230', '15200215']);
      narrowedBuilds$.complete();
      fixture.detectChanges();

      const osInput = query('run-all-os-build-input') as HTMLInputElement;
      osInput.focus();
      osInput.dispatchEvent(new Event('focusin'));
      fixture.detectChanges();
      const enterEvt = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      });
      osInput.dispatchEvent(enterEvt);
      fixture.detectChanges();
      expect(enterEvt.defaultPrevented).toBeTrue();
      expect(dashboardSpy.launchAssignmentPresets).not.toHaveBeenCalled();

      // Reopen panel, pick an option, then verify Reset focus.
      osInput.focus();
      osInput.dispatchEvent(new Event('focusin'));
      fixture.detectChanges();
      const panelId = osInput.getAttribute('aria-controls');
      const panel = panelId ? document.getElementById(panelId) : null;
      const opts = Array.from(
        (panel ?? document).querySelectorAll<HTMLElement>(
          '[data-testid="build-suggestion-option"]'
        )
      );
      expect(opts.length).toBe(2);
      opts[0].click();
      fixture.detectChanges();
      expect(api.osBuild()).toBe('15200230');

      const resetBtn = query('run-all-os-build-reset-btn') as HTMLButtonElement;
      resetBtn.focus();
      resetBtn.click();
      fixture.detectChanges();
      expect(api.osBuild()).toBe('15200215');
      expect(document.activeElement).toBe(osInput);
    });
  });
});
