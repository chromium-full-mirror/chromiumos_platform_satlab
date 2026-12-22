import {TestbedHarnessEnvironment} from '@angular/cdk/testing/testbed';
import {MatAutocompleteHarness} from '@angular/material/autocomplete/testing';
import {MatSelectHarness} from '@angular/material/select/testing';
import {WritableSignal} from '@angular/core';
import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import {MAT_DIALOG_DATA, MatDialogRef} from '@angular/material/dialog';
import {By} from '@angular/platform-browser';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {provideRouter} from '@angular/router';
import {NEVER, Observable, of, Subject, throwError} from 'rxjs';
import {IDut} from '../../models/dut';
import {
  IAssignmentView,
  ILaunchAssignmentPresetsResult,
  IPresetTestBuildResolution,
  IPresetView,
} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {PresetsDashboardService} from '../../services/presets-dashboard.service';
import {SchedukeBuildLinkService} from '../../services/scheduke-build-link.service';
import {BuildAutocompleteFieldComponent} from '../build-autocomplete-field/build-autocomplete-field.component';
import {TEST_BUILD_DEBOUNCE_MS} from '../test-build-field/test-build-helpers';
import {ITechnicalDetailRow} from '../technical-details/technical-details-helpers';
import {createHermeticBuildLinkResolver} from '../testing/hermetic-build-link-resolver';
import {
  IRunAllDialogData,
  RunAllDialogComponent,
} from './run-all-dialog.component';
import {IExcludedCounts, IFailureDisplayParts} from './run-all-helpers';

const CANT_LAUNCH_REASON =
  "Can't be launched from this dashboard. Contact your Google support " +
  'team if you need to run it.';
const SANITIZED_CALL_FAILURE =
  "Couldn't launch these presets. See Technical details.";
const TIMEOUT_MESSAGE =
  'Request timed out. Jobs may still be starting \u2014 check View Jobs ' +
  'before relaunching.';
const UPDATE_REQUIRED_MESSAGE =
  "Satlab update required: this Satlab version doesn't support validation " +
  'checklists yet. Update Satlab and try again.';
const SANITIZED_PRESET_FAILURE =
  "Couldn't launch this preset. See Technical details.";
const UNSAFE_LINK_TEXT = 'Job link unavailable \u2014 check View Jobs';
const POOL_NOT_READY_WARNING =
  'No DUTs in this pool are ready. The run may wait or fail \u2014 check ' +
  'Manage DUTs.';
const DUTS_LOADING_NOTE =
  'The pool list was still loading when this dialog opened. Reopen it to ' +
  'pick from the list, or enter the pool name manually.';
const SKIP_PROVISION_NOTE =
  'Uses the OS already on the DUTs (no OS build is installed).';
const CHECKLIST_ROW: readonly [string, string] = [
  'Checklist',
  'DVT Checklist \u00b7 brya / vell \u00b7 Cycle 1 \u00b7 ID a-1',
];
const CTS_PRESET_ROW: readonly [string, string] = [
  'Preset',
  'CTS Core Suite \u00b7 v1 \u00b7 Suite \u00b7 ID p-cts',
];
const GTS_PRESET_ROW: readonly [string, string] = [
  'Preset',
  'GTS Full Suite \u00b7 v1 \u00b7 Suite \u00b7 ID p-gts',
];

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
    firmwareVersion: '',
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

/** Protected members of RunAllDialogComponent exercised by these tests. */
interface IRunAllTestApi {
  isChoosable(): boolean;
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
  readonly dutsErrorWarning: string;
  readonly dutsListUnavailable: boolean;
  readonly osBuildHint: string;
  readinessWarning(): string;
  technicalRows(): readonly ITechnicalDetailRow[];
  individualSkippedPresets(): ReadonlyArray<{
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
  formatFailureParts(rawError: string): IFailureDisplayParts;
  resultExcludedCounts(): IExcludedCounts;
  toggleExcludedDetails(): void;
  resetOsBuild(): void;
  submit(): void;
  retryResolveTestBuilds(): void;
}

describe('RunAllDialogComponent', () => {
  let dashboardSpy: jasmine.SpyObj<PresetsDashboardService>;
  let suggestionsSpy: jasmine.SpyObj<PresetBuildSuggestionsService>;
  let dialogRefStub: {disableClose: boolean; close: jasmine.Spy};
  let buildLinkResolver: Pick<SchedukeBuildLinkService, 'resolve$'>;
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
      [
        'getAndroidBuildBranch',
        'listBranches',
        'listTestTargets',
        'listBuilds',
        'resolvePresetTestBuilds',
        'listDrive',
      ]
    );
    suggestionsSpy.getAndroidBuildBranch.and.returnValue(of(''));
    suggestionsSpy.listBranches.and.returnValue(of([]));
    suggestionsSpy.listBuilds.and.returnValue(of([]));
    suggestionsSpy.resolvePresetTestBuilds.and.returnValue(of([]));
    suggestionsSpy.listDrive.and.returnValue(of([]));
    options.configureSuggestions?.(suggestionsSpy);
    dialogRefStub = {
      disableClose: false,
      close: jasmine.createSpy('close'),
    };
    buildLinkResolver = createHermeticBuildLinkResolver();
    spyOn(buildLinkResolver, 'resolve$').and.callThrough();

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
        {provide: SchedukeBuildLinkService, useValue: buildLinkResolver},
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

  /** Text of `node` as a partner reads it: no icon names, single spaces. */
  function visibleText(node: Element | null | undefined): string {
    const clone = node?.cloneNode(true) as Element | undefined;
    clone?.querySelectorAll('mat-icon').forEach(icon => icon.remove());
    return (clone?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function text(testId: string): string {
    return visibleText(query(testId));
  }

  /**
   * Texts of the subtitle's parts in order. The parts are spaced by CSS, so
   * together they read `<checklist> \u00b7 <device>`.
   */
  function subtitleParts(): string[] {
    return Array.from(query('run-all-subtitle')?.children ?? []).map(part =>
      visibleText(part)
    );
  }

  function dialogContent(): HTMLElement {
    return el.querySelector<HTMLElement>('mat-dialog-content')!;
  }

  /** The body above Technical details. */
  function dialogMain(): HTMLElement {
    return el.querySelector<HTMLElement>('mat-dialog-content > .dialog-main')!;
  }

  /**
   * Direct children of the dialog body, by role. The contract is exactly
   * `['dialog-main', 'app-technical-details']`.
   */
  function dialogBodyLayout(): string[] {
    return Array.from(dialogContent().children).map(child =>
      child.classList.contains('dialog-main')
        ? 'dialog-main'
        : child.tagName.toLowerCase()
    );
  }

  /** True when the element with `testId` is rendered inside `.dialog-main`. */
  function isInDialogMain(testId: string): boolean {
    const node = query(testId);
    return node !== null && node.closest('.dialog-main') !== null;
  }

  /**
   * The form's "Not included" line without the details toggle. Its label and
   * counts are spaced by CSS, so the parts are joined with a space here.
   */
  function excludedLine(): string {
    const line = query('excluded-summary')?.querySelector(
      '.excluded-summary-text'
    );
    return Array.from(line?.children ?? [])
      .filter(part => part.tagName !== 'MAT-ICON')
      .map(part => visibleText(part))
      .join(' ');
  }

  /** Heading of one group of the excluded-presets details. */
  function excludedHeading(listTestId: string): string {
    return visibleText(query(listTestId)?.firstElementChild);
  }

  /** The OS build field child component, for spying on its public API. */
  function osBuildFieldComponent(): BuildAutocompleteFieldComponent {
    return fixture.debugElement.query(
      By.directive(BuildAutocompleteFieldComponent)
    ).componentInstance as BuildAutocompleteFieldComponent;
  }

  /** Build IDs currently offered in the autocomplete overlay. */
  function shownBuildSuggestions(): string[] {
    return Array.from(
      document.querySelectorAll(
        '[data-testid="build-suggestion-option"] .build-option-id'
      )
    ).map(option => visibleText(option));
  }

  function submitBtn(): HTMLButtonElement | null {
    return query<HTMLButtonElement>('submit-run-all-btn');
  }

  /** Hint under the Pool field, in both its select and manual-input form. */
  function poolHintText(): string {
    const field = (
      query('run-all-pool-select') ?? query('run-all-pool-input')
    )?.closest('mat-form-field');
    return visibleText(field?.querySelector('mat-hint'));
  }

  /** Hint (or override cue) under the OS build field. */
  function osBuildHintText(): string {
    return visibleText(
      query('run-all-os-build-field')?.querySelector('mat-hint')
    );
  }

  function detailsToggle(): HTMLButtonElement | null {
    return query<HTMLButtonElement>('technical-details-toggle');
  }

  function expandTechnicalDetails(): void {
    expect(detailsToggle()).withContext('details toggle').not.toBeNull();
    detailsToggle()!.click();
    fixture.detectChanges();
  }

  /** Rendered Technical details rows as `[label, value]` pairs, in order. */
  function detailRows(): Array<[string, string]> {
    return Array.from(
      el.querySelectorAll('[data-testid="technical-details-row"]')
    ).map(row => [
      row.querySelector('dt')?.textContent ?? '',
      row.querySelector('dd')?.textContent ?? '',
    ]);
  }

  /** Reasons listed under one group of the excluded-presets details. */
  function excludedReasons(listTestId: string): string[] {
    return Array.from(
      query(listTestId)?.querySelectorAll('li .section-hint') ?? []
    ).map(reason => visibleText(reason));
  }

  /** Normalized text of every line of the Launch failures box. */
  function failureLines(): string[] {
    return Array.from(
      query('partial-errors')?.querySelectorAll('.leading-snug') ?? []
    ).map(line => visibleText(line));
  }

  /** Submits the form with `res` as the server's answer and renders it. */
  function launchWith(res: ILaunchAssignmentPresetsResult): void {
    dashboardSpy.launchAssignmentPresets.and.returnValue(of(res));
    submitBtn()?.click();
    fixture.detectChanges();
  }

  function typeInto(testId: string, value: string): void {
    const input = query<HTMLInputElement>(testId);
    expect(input).withContext(testId).not.toBeNull();
    input!.value = value;
    input!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  /** Clicks the checkbox of the runnable preset at `index`. */
  function clickRunnablePreset(index: number): void {
    el.querySelectorAll<HTMLInputElement>(
      '[data-testid="runnable-preset-checkbox"] input[type="checkbox"]'
    )[index].click();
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

  it('separates individual-skipped vs unsupported presets, maps failure presetId to displayName, formats job links, and toggles disableClose', async () => {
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
    expect(subtitleParts()).toEqual(['DVT Checklist', '\u00b7', 'brya / vell']);

    const runnableText = query('runnable-list')?.textContent ?? '';
    expect(runnableText).toContain('CTS Core Suite');
    expect(runnableText).toContain('GTS Full Suite');

    expect(excludedLine()).toBe(
      "Not included: 2 to run individually \u00b7 1 can't be launched here"
    );
    expect(query('skipped-list')).toBeNull();
    expect(query('unsupported-list')).toBeNull();

    query<HTMLButtonElement>('toggle-excluded-details-btn')?.click();
    fixture.detectChanges();

    const skippedText = query('skipped-list')?.textContent ?? '';
    expect(skippedText).toContain('LabQual');
    expect(skippedText).toContain('LabQual needs DUTs selected individually');
    expect(skippedText).toContain('Wi-Fi AVL');
    expect(skippedText).toContain('Runs on a single selected DUT');
    expect(skippedText).not.toContain('Next-Gen Telemetry');

    const unsupportedText = query('unsupported-list')?.textContent ?? '';
    expect(unsupportedText).toContain('Next-Gen Telemetry');
    expect(unsupportedText).toContain(CANT_LAUNCH_REASON);
    expect(excludedReasons('skipped-list')).toEqual([
      'LabQual needs DUTs selected individually',
      'Runs on a single selected DUT',
    ]);
    expect(excludedReasons('unsupported-list')).toEqual([CANT_LAUNCH_REASON]);
    expect(excludedHeading('skipped-list')).toBe('Run individually (2)');
    expect(excludedHeading('unsupported-list')).toBe(
      "Can't be launched here (1)"
    );
    // The old wording is gone from the whole form, details included.
    expect(el.textContent).not.toMatch(/unsupported/i);
    expect(el.textContent).not.toContain('not included');
    expect(el.textContent).not.toMatch(/\d run individually/);
    // Details headings stay neutral: these presets are not errors.
    for (const list of ['skipped-list', 'unsupported-list']) {
      const heading = query(list)?.firstElementChild as HTMLElement;
      expect(getComputedStyle(heading).color).toBe('rgb(95, 99, 104)');
    }

    expect(submitBtn()?.disabled).toBeFalse();
    expect(submitBtn()?.textContent).toContain('Launch 2 presets');
    expect(submitBtn()?.textContent).not.toContain('preset(s)');
    expect(el.querySelector('.cancel-btn')?.textContent?.trim()).toBe('Cancel');
    expect(query('result-view-jobs-link')).toBeNull();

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
            resolvedTestBuild: '',
            resolvedTestBuildName: '',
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
    expect(visibleText(query('partial-errors')?.firstElementChild)).toBe(
      'Launch failures'
    );
    expect(visibleText(query('launched-list')?.previousElementSibling)).toBe(
      'Launched presets'
    );
    expect(failureLines()).toEqual([
      'GTS Full Suite: No idle DUTs matching pool pool-main.',
    ]);
    expect(errorsText).toContain(
      'GTS Full Suite: No idle DUTs matching pool pool-main.'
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
    expect(visibleText(link)).toBe('Job b8723419901');
    expect(buildLinkResolver.resolve$).toHaveBeenCalledOnceWith(canonical);
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link?.getAttribute('target')).toBe('_blank');

    expect(text('run-all-summary')).toBe(
      "1 launched 1 failed 2 to run individually 1 can't be launched here"
    );
    expect(text('run-all-failed-count')).toBe('1 failed');
    expect(text('run-all-count-toRunIndividually')).toBe(
      '2 to run individually'
    );
    expect(text('run-all-count-cantBeLaunched')).toBe(
      "1 can't be launched here"
    );
    expect(query('run-all-count-notSelected')).toBeNull();
    expect(el.textContent).not.toContain('Run individually');
    expect(el.textContent).not.toMatch(/unsupported/i);
    expect(el.textContent).not.toMatch(/not included/i);
    expect(el.textContent).not.toContain('not selected');
    expect(text('result-view-jobs-link')).toBe('View Jobs');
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

      expect(excludedLine()).toBe("Not included: 1 can't be launched here");
      expect(query('excluded-summary')?.textContent).not.toContain(
        'run individually'
      );
      api.toggleExcludedDetails();
      fixture.detectChanges();
      expect(query('skipped-list')).toBeNull();
      expect(excludedHeading('unsupported-list')).toBe(
        "Can't be launched here (1)"
      );
      expect(excludedReasons('unsupported-list')).toEqual([CANT_LAUNCH_REASON]);
      expect(el.textContent).not.toMatch(/unsupported/i);
    });

    it('lists only presets to run individually in the excluded summary when every other preset can be launched', async () => {
      await createDialog({
        assignment: makeAssignment({
          presets: [
            makePreset({presetId: 'p-a'}),
            makePreset({presetId: 'p-lq', displayName: 'LQ', tab: 'LABQUAL'}),
            makePreset({
              presetId: 'p-one',
              displayName: 'One',
              singleDut: true,
            }),
            makePreset({
              presetId: 'p-tb',
              displayName: 'TB',
              testBuild: 'REQUIRED',
            }),
          ],
        }),
        availablePools: ['pool-main'],
      });

      expect(excludedLine()).toBe('Not included: 3 to run individually');
      expect(query('excluded-summary')?.textContent).not.toContain(
        "can't be launched"
      );
      api.toggleExcludedDetails();
      fixture.detectChanges();
      expect(query('unsupported-list')).toBeNull();
      expect(excludedHeading('skipped-list')).toBe('Run individually (3)');
      expect(excludedReasons('skipped-list')).toEqual([
        'LabQual needs DUTs selected individually',
        'Runs on a single selected DUT',
        'Requires a test build ID',
      ]);
    });

    it('explains unsupported presets of a checklist in an unknown state without naming the state', async () => {
      await createDialog({
        assignment: makeAssignment({
          state: 'PAUSED',
          presets: [
            makePreset({presetId: 'p-a'}),
            makePreset({presetId: 'p-x', displayName: 'X', launchable: false}),
          ],
        }),
        availablePools: ['pool-main'],
      });

      api.toggleExcludedDetails();
      fixture.detectChanges();
      expect(excludedReasons('unsupported-list')).toEqual([
        "This checklist can't be launched right now.",
      ]);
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

      expect(api.individualSkippedPresets().length).toBe(1);
      expect(api.individualSkippedPresets()[0].reason).toBe(
        'Must be run individually'
      );
      api.toggleExcludedDetails();
      fixture.detectChanges();
      expect(excludedReasons('skipped-list')).toEqual([
        'Must be run individually',
      ]);
      expect(el.textContent).not.toContain('Skipped in bulk launch');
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

  describe('subtitle', () => {
    const cases: ReadonlyArray<[string, string]> = [
      ['ACTIVE', 'Active'],
      ['COMPLETED', 'Completed'],
      ['PAUSED', 'PAUSED'],
      ['', 'Unknown'],
    ];
    for (const [state, hiddenLabel] of cases) {
      it(`shows only the checklist and device for state "${state}"`, async () => {
        await createDialog({
          assignment: makeAssignment({state, cycle: 7}),
          availablePools: ['pool-main'],
        });

        expect(subtitleParts()).toEqual([
          'DVT Checklist',
          '\u00b7',
          'brya / vell',
        ]);
        expect(subtitleParts().join(' ')).toBe(
          'DVT Checklist \u00b7 brya / vell'
        );
        expect(text('run-all-subtitle')).not.toContain('Cycle');
        expect(text('run-all-subtitle')).not.toContain('7');
        expect(el.textContent).not.toContain('Cycle');
        expect(el.textContent).not.toContain(hiddenLabel);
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
      expect(text('run-all-skip-provision-note')).toBe(SKIP_PROVISION_NOTE);
      // Same quiet note box as the single-preset dialog.
      expect(query('run-all-skip-provision-note')?.className).toBe('notes-box');
      expect(query('run-all-os-build-field')).toBeNull();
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
      expect(api.osBuildHint).toBe(
        'Required. Enter the Android Desktop OS build ID.'
      );
      expect(osBuildHintText()).toBe(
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

    it('resets the OS build without a rendered OS build field', async () => {
      await createDialog({
        assignment: makeAssignment({presets: noOsPresets()}),
        availablePools: ['pool-main'],
      });

      expect(query('run-all-os-build-field')).toBeNull();
      api.osBuild.set('999');
      expect(() => api.resetOsBuild()).not.toThrow();
      expect(api.osBuild()).toBe('15200215');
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
      expect(osBuildHintText()).toBe(
        'Assigned build 123. Edit to use a different build.'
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
      expect(api.osBuildHint).toBe(
        'Assigned build 15200215. Edit to use a different build.'
      );
      expect(osBuildHintText()).toBe(
        'Assigned build 15200215. Edit to use a different build.'
      );

      typeInto('run-all-os-build-input', ' 15200999 ');
      expect(api.isOsBuildOverridden()).toBeTrue();
      expect(query('run-all-os-build-override-cue')?.textContent).toContain(
        'Overrides assigned build 15200215'
      );
      expect(osBuildHintText()).toBe('Overrides assigned build 15200215 Reset');

      const field = osBuildFieldComponent();
      const quietFocus = spyOn(field, 'focusInputQuietly').and.callThrough();
      const resetBtn = query<HTMLButtonElement>('run-all-os-build-reset-btn')!;
      resetBtn.focus();
      resetBtn.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(quietFocus).toHaveBeenCalledOnceWith();
      expect(query('run-all-os-build-override-cue')).toBeNull();
      expect(osBuildHintText()).toBe(
        'Assigned build 15200215. Edit to use a different build.'
      );
      const osInput = query<HTMLInputElement>('run-all-os-build-input');
      expect(osInput?.value).toBe('15200215');
      expect(document.activeElement).toBe(osInput);

      typeInto('run-all-os-build-input', ' 15200999 ');
      submitBtn()?.click();
      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0].osBuild
      ).toBe('15200999');
    });

    it('closes the suggestions on Reset, keeps focus in the OS build input, and reopens them on input', async () => {
      await createDialog(
        {
          assignment: makeAssignment({
            presets: [makePreset({osTarget: 'brya-a-userdebug'})],
          }),
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: spy => {
            spy.getAndroidBuildBranch.and.returnValue(of('release-branch'));
            spy.listBuilds.and.returnValue(of(['15200230', '15200215']));
          },
        }
      );
      const osInput = query<HTMLInputElement>('run-all-os-build-input')!;
      const quietFocus = spyOn(
        osBuildFieldComponent(),
        'focusInputQuietly'
      ).and.callThrough();

      // Typing an override opens the suggestions, as it does for a partner.
      osInput.focus();
      typeInto('run-all-os-build-input', '1520023');
      expect(shownBuildSuggestions()).toEqual(['15200230']);
      expect(api.isOsBuildOverridden()).toBeTrue();

      query<HTMLButtonElement>('run-all-os-build-reset-btn')!.click();
      fixture.detectChanges();
      await fixture.whenStable();

      // Reset: assigned build restored, focus in the input, list closed so it
      // cannot cover the Launch button.
      expect(quietFocus).toHaveBeenCalledOnceWith();
      expect(api.osBuild()).toBe('15200215');
      expect(osInput.value).toBe('15200215');
      expect(document.activeElement).toBe(osInput);
      expect(shownBuildSuggestions()).toEqual([]);

      // The list is only closed, not disabled: typing opens it again.
      typeInto('run-all-os-build-input', '152002');
      expect(shownBuildSuggestions()).toEqual(['15200230', '15200215']);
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
      expect(poolHintText()).toBe('Target pool with brya / vell DUTs');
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
      expect(poolHintText()).toBe(
        'No pools found for brya / vell. Enter a pool name or check Manage ' +
          'DUTs.'
      );
      expect(api.dutsListUnavailable).toBeFalse();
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
        dutsError: "Couldn't load DUTs right now.",
        dutsLoading: true,
      });

      expect(api.dutsErrorWarning).toBe(
        "Couldn't load DUTs right now. Enter the pool manually."
      );
      expect(text('run-all-duts-error')).toBe(
        "Couldn't load DUTs right now. Enter the pool manually."
      );
      expect(query('run-all-duts-error')?.getAttribute('role')).toBe('alert');
      expect(query('run-all-duts-loading')).toBeNull();
      expect(api.dutsListUnavailable).toBeTrue();
      expect(poolHintText()).toBe(
        'Pool list unavailable. Enter the pool name.'
      );
    });

    it('calls the pool list unavailable for a DUT error that is no longer loading', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: [],
        dutsError: "Couldn't load DUTs right now (request timed out).",
      });

      expect(text('run-all-duts-error')).toBe(
        "Couldn't load DUTs right now (request timed out). Enter the pool " +
          'manually.'
      );
      expect(api.dutsLoading).toBeFalse();
      expect(api.dutsListUnavailable).toBeTrue();
      expect(query('run-all-pool-select')).toBeNull();
      expect(poolHintText()).toBe(
        'Pool list unavailable. Enter the pool name.'
      );
    });

    it('says the list may be outdated when dutsError is set alongside cached pools', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
        dutsError: "Couldn't load DUTs right now.",
      });

      expect(text('run-all-duts-error')).toBe(
        "Couldn't load DUTs right now. List may be outdated."
      );
      expect(query('run-all-duts-error')?.getAttribute('role')).toBe('alert');
      expect(query('run-all-duts-error')?.textContent).not.toContain(
        'Enter the pool manually.'
      );
      // The cached pools stay selectable and launchable.
      expect(query('run-all-pool-select')).not.toBeNull();
      expect(poolHintText()).toBe('Target pool with brya / vell DUTs');
      expect(api.canSubmit()).toBeTrue();
    });

    it('shows no DUT warning for an empty dutsError', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
        dutsError: '',
      });

      expect(api.dutsErrorWarning).toBe('');
      expect(api.dutsListUnavailable).toBeFalse();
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
      expect(text('run-all-duts-loading')).toBe(DUTS_LOADING_NOTE);
      // Same quiet note box as the single-preset dialog.
      expect(query('run-all-duts-loading')?.className).toBe('notes-box');
      expect(el.textContent).not.toContain('The DUT list was still loading');
      expect(query('run-all-duts-error')).toBeNull();
      expect(poolHintText()).toBe(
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
      expect(text('run-all-supplemental-checkbox')).toBe(
        'This checklist is complete. Confirm launching extra runs (existing ' +
          "results won't be replaced)."
      );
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
      expect(text('run-all-error')).toBe(
        'This checklist was completed while this dialog was open. Confirm ' +
          'extra runs below to launch anyway.'
      );
      expect(query('run-all-error')?.getAttribute('role')).toBe('alert');
      // The prompt is not a failure: the server's wording is not kept at all.
      expect(api.technicalRows().map(row => row.label)).not.toContain('Error');
      expect(text('run-all-supplemental-checkbox')).toBe(
        'This checklist is complete. Confirm launching extra runs (existing ' +
          "results won't be replaced)."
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

    it('treats a confirmation error after the user already confirmed as an ordinary failure with the raw text in Technical details only', async () => {
      const raw = 'Supplemental confirmation required (stale)';
      await createDialog({
        assignment: makeAssignment({state: 'COMPLETED'}),
        availablePools: ['pool-main'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        throwError(() => ({message: `  ${raw}  `}))
      );
      clickSupplementalCheckbox();

      submitBtn()?.click();
      fixture.detectChanges();

      // No second prompt: the confirmation the user gave stays in place.
      expect(api.confirmSupplemental()).toBeTrue();
      expect(api.requiresSupplementalConfirm()).toBeTrue();
      expect(api.canSubmit()).toBeTrue();
      expect(api.errorMessage()).toBe(SANITIZED_CALL_FAILURE);
      expect(text('run-all-error')).toBe(SANITIZED_CALL_FAILURE);
      expect(query('run-all-error')?.getAttribute('role')).toBe('alert');
      // The server's wording never reaches the dialog body.
      expect(detailsToggle()?.getAttribute('aria-expanded')).toBe('false');
      expect(el.textContent).not.toMatch(/supplemental/i);
      expect(api.technicalRows()).toContain({
        label: 'Error',
        value: raw,
        mono: true,
      });

      expandTechnicalDetails();
      expect(detailRows()).toEqual([
        [...CHECKLIST_ROW],
        [...CTS_PRESET_ROW],
        [...GTS_PRESET_ROW],
        ['Error', raw],
      ]);
      expect(dialogMain().textContent).not.toMatch(/supplemental/i);
    });

    it('treats a repeated confirmation error as an ordinary failure once the prompted user has confirmed', async () => {
      const raw =
        'rpc error: supplemental confirmation required for completed assignment';
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        throwError(() => ({message: raw}))
      );

      submitBtn()?.click();
      fixture.detectChanges();
      expect(text('run-all-error')).toBe(
        'This checklist was completed while this dialog was open. Confirm ' +
          'extra runs below to launch anyway.'
      );
      clickSupplementalCheckbox();
      submitBtn()?.click();
      fixture.detectChanges();

      expect(dashboardSpy.launchAssignmentPresets).toHaveBeenCalledTimes(2);
      expect(api.confirmSupplemental()).toBeTrue();
      expect(text('run-all-error')).toBe(SANITIZED_CALL_FAILURE);
      expect(el.textContent).not.toMatch(/supplemental/i);
      expect(api.technicalRows()).toContain({
        label: 'Error',
        value: raw,
        mono: true,
      });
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
        'Backend RPC unavailable.'
      );
      expect(text('run-all-error')).toBe('Backend RPC unavailable.');
      expect(isInDialogMain('run-all-error')).toBeTrue();
      expect(dialogBodyLayout()).toEqual([
        'dialog-main',
        'app-technical-details',
      ]);
      expect(query('run-all-error')?.getAttribute('role')).toBe('alert');
      // The form stays available for a retry.
      expect(api.canSubmit()).toBeTrue();
    });

    it('maps DEADLINE_EXCEEDED (code 4) to the launch timeout message', async () => {
      await submitWithError({code: 4, message: 'deadline'});
      expect(api.errorMessage()).toBe(
        'Request timed out. Jobs may still be starting \u2014 check View ' +
          'Jobs before relaunching.'
      );
      expect(text('run-all-error')).toBe(api.errorMessage());
    });

    it('maps UNIMPLEMENTED (code 12) to the update-required message', async () => {
      await submitWithError({code: 12});
      expect(api.errorMessage()).toBe(
        "Satlab update required: this Satlab version doesn't support " +
          'validation checklists yet. Update Satlab and try again.'
      );
      expect(text('run-all-error')).toBe(api.errorMessage());
    });

    it('maps a status given only by name in the rpc prefix: timeout, update required, opaque Canceled', async () => {
      const deadline =
        'rpc error: code = DeadlineExceeded desc = context deadline exceeded';
      await submitWithError({message: deadline});
      expect(text('run-all-error')).toBe(TIMEOUT_MESSAGE);
      expect(api.technicalRows()).toContain({
        label: 'Error',
        value: deadline,
        mono: true,
      });

      dashboardSpy.launchAssignmentPresets.and.returnValue(
        throwError(() => ({
          message: 'rpc error: code = Unimplemented desc = unknown method',
        }))
      );
      submitBtn()?.click();
      fixture.detectChanges();
      expect(text('run-all-error')).toBe(UPDATE_REQUIRED_MESSAGE);

      const canceled = 'rpc error: code = Canceled desc = context canceled';
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        throwError(() => ({message: canceled}))
      );
      submitBtn()?.click();
      fixture.detectChanges();
      expect(text('run-all-error')).toBe(SANITIZED_CALL_FAILURE);
      expect(el.textContent).not.toContain('context canceled');
      expect(api.technicalRows()).toContain({
        label: 'Error',
        value: canceled,
        mono: true,
      });
    });

    it('shows a readable server message as a sentence', async () => {
      await submitWithError({message: 'pool lab-9 has no DUTs'});

      expect(text('run-all-error')).toBe('Pool lab-9 has no DUTs.');
      expect(api.technicalRows()).toContain({
        label: 'Error',
        value: 'pool lab-9 has no DUTs',
        mono: true,
      });
    });

    it('falls back to a generic message when the error has no message', async () => {
      await submitWithError({});
      expect(text('run-all-error')).toBe("Couldn't launch these presets.");
      // Nothing raw to show: the summary does not point at Technical details.
      expect(api.technicalRows().map(row => row.label)).not.toContain('Error');
    });

    it('shows a friendly summary for a raw RPC failure and keeps the raw message as the Error row only', async () => {
      const raw =
        'rpc error: code = Internal desc = failed to read ' +
        'gs://chromeos-presets/brya/checklist.json: 403';
      await submitWithError({code: 13, message: `  ${raw}  `});

      expect(text('run-all-error')).toBe(SANITIZED_CALL_FAILURE);
      expect(query('run-all-error')?.getAttribute('role')).toBe('alert');
      expect(el.textContent).not.toContain('rpc error');
      expect(el.textContent).not.toContain('gs://');
      // A failure never expands Technical details by itself.
      expect(detailsToggle()?.getAttribute('aria-expanded')).toBe('false');
      expect(dialogContent().lastElementChild?.tagName).toBe(
        'APP-TECHNICAL-DETAILS'
      );

      expandTechnicalDetails();
      expect(detailRows()).toEqual([
        [...CHECKLIST_ROW],
        [...CTS_PRESET_ROW],
        [...GTS_PRESET_ROW],
        ['Error', raw],
      ]);
      expect(el.textContent?.split(raw).length).toBe(2);
      // The raw text lives in the panel only, never in the body above it.
      expect(dialogMain().textContent).not.toContain('rpc error');
      expect(text('run-all-error')).toBe(SANITIZED_CALL_FAILURE);
    });

    it('drops the previous error and its Error row when relaunching', async () => {
      await submitWithError(new Error('first attempt failed'));
      expect(api.technicalRows()).toContain({
        label: 'Error',
        value: 'first attempt failed',
        mono: true,
      });

      const pending$ = new Subject<ILaunchAssignmentPresetsResult>();
      dashboardSpy.launchAssignmentPresets.and.returnValue(pending$);
      submitBtn()?.click();
      fixture.detectChanges();

      expect(query('run-all-error')).toBeNull();
      expect(api.technicalRows().map(row => row.label)).toEqual([
        'Checklist',
        'Preset',
        'Preset',
      ]);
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
      expect(api.errorMessage()).toBe('Boom.');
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
      expect(api.errorMessage()).toBe('Nope.');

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
      launchWith(res);
    }

    it('counts pre-flight exclusions once and adds server-skipped presets they miss', async () => {
      const res = makeResult({
        skippedPresetIds: ['p-labqual', 'p-future', 'p-ghost', 'p-gts'],
      });
      await renderResult(res);

      // p-labqual and p-future are already in the pre-flight lists; unknown
      // p-ghost and runnable p-gts (skipped by a newer server checklist) are
      // still to run individually.
      expect(api.resultExcludedCounts()).toEqual({
        toRunIndividually: 4,
        cantBeLaunched: 1,
        notSelected: 0,
      });
      expect(api.presetDisplayName('p-ghost')).toBe('p-ghost');
      expect(api.presetDisplayName('p-cts')).toBe('CTS Core Suite');

      expect(text('run-all-summary')).toBe(
        "0 launched 4 to run individually 1 can't be launched here"
      );
      expect(text('run-all-count-toRunIndividually')).toBe(
        '4 to run individually'
      );
      expect(text('run-all-count-cantBeLaunched')).toBe(
        "1 can't be launched here"
      );
      expect(query('run-all-count-notSelected')).toBeNull();
      expect(query('run-all-failed-count')).toBeNull();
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
      // Before the launch the counts already tell the unselected preset
      // (p-gts) apart from the ones that never run in bulk.
      expect(api.resultExcludedCounts()).toEqual({
        toRunIndividually: 2,
        cantBeLaunched: 1,
        notSelected: 1,
      });
      // The server ignores unselected presets, so it reports nothing skipped.
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        of(
          makeResult({
            results: [
              {
                presetId: 'p-cts',
                buildLinks: [],
                cliPreview: '',
                resolvedTestBuild: '',
                resolvedTestBuildName: '',
              },
            ],
          })
        )
      );
      submitBtn()?.click();
      fixture.detectChanges();

      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0]
          .presetIds
      ).toEqual(['p-cts']);
      expect(text('run-all-summary')).toBe(
        "1 launched 2 to run individually 1 can't be launched here 1 not " +
          'selected'
      );
      expect(text('run-all-count-notSelected')).toBe('1 not selected');
      expect(query('run-all-failed-count')).toBeNull();
      expect(api.dialogTitle()).toBe('1 preset launched');
    });

    it('counts a runnable preset the user unchecked as not selected, also when the server lists it as skipped', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
      });
      // The user unchecks GTS Full Suite in the dialog.
      clickRunnablePreset(1);

      launchWith(
        makeResult({
          results: [
            {
              presetId: 'p-cts',
              buildLinks: [],
              cliPreview: '',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
            },
          ],
          skippedPresetIds: ['p-labqual', 'p-wifi', 'p-future', 'p-gts'],
        })
      );

      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0]
          .presetIds
      ).toEqual(['p-cts']);
      expect(api.resultExcludedCounts()).toEqual({
        toRunIndividually: 2,
        cantBeLaunched: 1,
        notSelected: 1,
      });
      expect(text('run-all-summary')).toBe(
        "1 launched 2 to run individually 1 can't be launched here 1 not " +
          'selected'
      );
      expect(text('run-all-count-toRunIndividually')).toBe(
        '2 to run individually'
      );
      expect(text('run-all-count-cantBeLaunched')).toBe(
        "1 can't be launched here"
      );
      expect(text('run-all-count-notSelected')).toBe('1 not selected');
      expect(query('run-all-failed-count')).toBeNull();
    });

    it('counts a server-skipped preset the dialog expected to run as to run individually', async () => {
      await renderResult(
        makeResult({
          results: [
            {
              presetId: 'p-cts',
              buildLinks: [],
              cliPreview: '',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
            },
          ],
          skippedPresetIds: ['p-gts'],
        })
      );

      expect(api.resultExcludedCounts()).toEqual({
        toRunIndividually: 3,
        cantBeLaunched: 1,
        notSelected: 0,
      });
      expect(text('run-all-summary')).toBe(
        "1 launched 3 to run individually 1 can't be launched here"
      );
      expect(query('run-all-count-notSelected')).toBeNull();
    });

    it('labels every excluded count with its own muted dot, in a fixed order after launched and failed', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
        selectedPresetIds: ['p-cts'],
      });
      launchWith(makeResult({errors: ['p-cts: pool empty']}));

      const counts = Array.from(query('run-all-summary')?.children ?? []);
      expect(counts.map(count => visibleText(count))).toEqual([
        '0 launched',
        '1 failed',
        '2 to run individually',
        "1 can't be launched here",
        '1 not selected',
      ]);
      expect(counts.map(count => count.getAttribute('data-testid'))).toEqual([
        null,
        'run-all-failed-count',
        'run-all-count-toRunIndividually',
        'run-all-count-cantBeLaunched',
        'run-all-count-notSelected',
      ]);
      expect(
        counts.map(count => count.querySelector('.summary-dot')?.className)
      ).toEqual([
        'summary-dot dot-ok shrink-0',
        'summary-dot dot-err shrink-0',
        'summary-dot dot-muted shrink-0',
        'summary-dot dot-muted shrink-0',
        'summary-dot dot-muted shrink-0',
      ]);
      expect(el.textContent).not.toMatch(/unsupported/i);
      expect(el.textContent).not.toMatch(/not included/i);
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
      expect(text('run-all-failed-count')).toBe('1 failed');
      expect(text('run-all-summary')).toBe(
        "0 launched 1 failed 2 to run individually 1 can't be launched here " +
          '1 not selected'
      );
    });

    it('floors the result title denominator at launched plus failed when outcomes exceed chosen presets', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
        selectedPresetIds: ['p-cts'],
      });
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        of(
          makeResult({
            results: [
              {
                presetId: 'p-cts',
                buildLinks: [
                  'https://ci.chromium.org/ui/b/8723419901234567891',
                ],
                cliPreview: 'satlab run -suite cts',
                resolvedTestBuild: '',
                resolvedTestBuildName: '',
              },
            ],
            errors: ['p-gts: duplicate preset_id'],
          })
        )
      );
      submitBtn()?.click();
      fixture.detectChanges();

      expect(query('run-all-title')?.textContent?.trim()).toBe(
        'Launched 1 of 2 presets'
      );
      expect(text('run-all-failed-count')).toBe('1 failed');
    });

    it('always shows the launched count and hides every other count at 0', async () => {
      await renderResult(
        makeResult(),
        makeAssignment({presets: noOsPresets()})
      );

      expect(text('run-all-summary')).toBe('0 launched');
      expect(query('run-all-failed-count')).toBeNull();
      for (const key of [
        'toRunIndividually',
        'cantBeLaunched',
        'notSelected',
      ]) {
        expect(query(`run-all-count-${key}`))
          .withContext(key)
          .toBeNull();
      }
      expect(query('run-all-summary')?.children.length).toBe(1);
      expect(query('partial-errors')).toBeNull();
      expect(query('launched-list')).toBeNull();
    });

    it('shows the failed count without excluded counts when only failures happened', async () => {
      await renderResult(
        makeResult({
          results: [
            {
              presetId: 'p-a',
              buildLinks: [],
              cliPreview: '',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
            },
          ],
          errors: ['p-b: pool empty'],
        }),
        makeAssignment({presets: noOsPresets()})
      );

      expect(text('run-all-summary')).toBe('1 launched 1 failed');
      expect(text('run-all-failed-count')).toBe('1 failed');
      expect(failureLines()).toEqual(['B: Pool empty.']);
    });

    it('counts an unknown server-skipped preset as to run individually', async () => {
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
        toRunIndividually: 1,
        cantBeLaunched: 0,
        notSelected: 0,
      });
      expect(text('run-all-summary')).toBe('0 launched 1 to run individually');
      expect(query('run-all-summary')?.textContent).toContain(
        'to run individually'
      );
      expect(query('run-all-summary')?.textContent).not.toContain(
        "can't be launched here"
      );
      expect(query('run-all-summary')?.textContent).not.toMatch(
        /unsupported|not included/i
      );
    });

    it('hides skipped sections when nothing was skipped', async () => {
      await renderResult(
        makeResult({
          results: [
            {
              presetId: 'p-cts',
              buildLinks: [],
              cliPreview: '',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
            },
          ],
        }),
        makeAssignment({
          presets: [
            makePreset({presetId: 'p-cts', displayName: 'CTS Core Suite'}),
            makePreset({presetId: 'p-gts', displayName: 'GTS Full Suite'}),
          ],
        })
      );

      expect(text('run-all-summary')).toBe('1 launched');
      for (const label of [
        'to run individually',
        "can't be launched here",
        'not selected',
        'not included',
        'unsupported',
      ]) {
        expect(query('run-all-summary')?.textContent)
          .withContext(label)
          .not.toContain(label);
      }
      expect(query('run-all-title')?.textContent?.trim()).toBe(
        '1 preset launched'
      );
      expect(query('launched-preset-item')?.textContent).toContain(
        'CTS Core Suite'
      );
    });

    it('renders safe build links as labeled anchors and blocks unsafe links', async () => {
      const insecure = 'http://insecure.example.com/b/1';
      const script = 'javascript:alert(1)';
      await renderResult(
        makeResult({
          results: [
            {
              presetId: 'p-cts',
              buildLinks: ['https://example.com/builds/42', insecure, script],
              cliPreview: '',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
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
      expect(visibleText(links[0])).toBe('example.com/builds/42');
      const blocked = Array.from(
        el.querySelectorAll('[data-testid="bulk-unsafe-link"]')
      );
      expect(blocked.map(chip => visibleText(chip))).toEqual([
        UNSAFE_LINK_TEXT,
        UNSAFE_LINK_TEXT,
      ]);
      expect(blocked.every(chip => chip.tagName === 'SPAN')).toBeTrue();
      expect(el.querySelectorAll('app-build-link-chip').length).toBe(3);
      // The raw unsafe URLs are not in the body in any form (text, href,
      // title) while Technical details is collapsed.
      for (const raw of [insecure, 'insecure.example.com', script]) {
        expect(el.innerHTML).withContext(raw).not.toContain(raw);
      }
      expect(el.textContent).not.toContain('Blocked');

      expandTechnicalDetails();
      expect(detailRows()).toEqual([
        [...CHECKLIST_ROW],
        [...CTS_PRESET_ROW],
        [...GTS_PRESET_ROW],
        ['Job link (CTS Core Suite)', 'https://example.com/builds/42'],
        ['Blocked link (CTS Core Suite)', insecure],
        ['Blocked link (CTS Core Suite)', script],
      ]);
      // Inside the panel every link is plain text, the safe one included.
      expect(query('technical-details-panel')?.querySelector('a')).toBeNull();
      expect(el.querySelectorAll('a[href^="http:"]').length).toBe(0);
      expect(el.querySelectorAll('a[href^="javascript:"]').length).toBe(0);
    });

    it('labels a safe job link "Job b<id>" and resolves it through the injected resolver', async () => {
      const url = 'https://ci.chromium.org/b/8723419901';
      await renderResult(
        makeResult({
          results: [
            {
              presetId: 'p-cts',
              buildLinks: [url],
              cliPreview: '',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
            },
          ],
        })
      );

      const link = query<HTMLAnchorElement>('bulk-build-link');
      expect(visibleText(link)).toBe('Job b8723419901');
      expect(link?.getAttribute('href')).toBe(url);
      expect(link?.closest('app-build-link-chip')).not.toBeNull();
      expect(query('bulk-unsafe-link')).toBeNull();
      expect(buildLinkResolver.resolve$).toHaveBeenCalledOnceWith(url);
      expect(api.technicalRows().map(row => row.label)).not.toContain(
        'Blocked link'
      );
      // Collapsed, the URL is only the chip's href and title, never text.
      expect(el.textContent).not.toContain(url);

      expandTechnicalDetails();
      expect(detailRows()).toEqual([
        [...CHECKLIST_ROW],
        [...CTS_PRESET_ROW],
        [...GTS_PRESET_ROW],
        ['Job link (CTS Core Suite)', url],
      ]);
      // The row holds the URL as text; the chip stays the only anchor to it.
      expect(query('technical-details-panel')?.querySelector('a')).toBeNull();
      expect(el.querySelectorAll(`a[href="${url}"]`).length).toBe(1);
    });

    it('names the preset of each Job link row and keeps the trimmed URL exactly as the server sent it', async () => {
      const ctsUrl = 'https://ci.chromium.org/ui/b/8723419901?tab=overview#x';
      const gtsUrl = 'https://example.com/builds/42';
      await renderResult(
        makeResult({
          results: [
            {
              presetId: 'p-gts',
              buildLinks: [gtsUrl],
              cliPreview: '',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
            },
            {
              presetId: 'p-cts',
              buildLinks: [`  ${ctsUrl}  `, '   ', ''],
              cliPreview: '',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
            },
          ],
        })
      );

      expect(api.technicalRows().slice(3)).toEqual([
        {label: 'Job link (GTS Full Suite)', value: gtsUrl, mono: true},
        {label: 'Job link (CTS Core Suite)', value: ctsUrl, mono: true},
      ]);
    });

    it('keeps a Scheduke task link behind the waiting chip instead of linking to it', async () => {
      const taskUrl =
        'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:42';
      await renderResult(
        makeResult({
          results: [
            {
              presetId: 'p-cts',
              buildLinks: [taskUrl],
              cliPreview: '',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
            },
          ],
        })
      );

      expect(buildLinkResolver.resolve$).toHaveBeenCalledOnceWith(taskUrl);
      expect(text('labqual-link-resolving')).toBe('Waiting for job link...');
      expect(query('bulk-build-link')).toBeNull();
      expect(el.querySelector('a[href*="scheduke-admin-task"]')).toBeNull();
      // The task URL is not in the body in any form while collapsed.
      expect(el.innerHTML).not.toContain('scheduke-admin-task');

      expandTechnicalDetails();
      expect(detailRows()).toEqual([
        [...CHECKLIST_ROW],
        [...CTS_PRESET_ROW],
        [...GTS_PRESET_ROW],
        ['Job link (CTS Core Suite)', taskUrl],
      ]);
      // It appears only as text inside the panel, never as a link.
      expect(dialogMain().innerHTML).not.toContain('scheduke-admin-task');
      expect(el.querySelector('a[href*="scheduke-admin-task"]')).toBeNull();
    });

    it('shows each failure as the preset name plus a sanitized summary and keeps raw text for Technical details', async () => {
      const rawInternal =
        'p-gts: rpc error: code = Internal desc = failed to stage ' +
        'gs://chromeos-image-archive/brya/R130/autotest.tar: 403';
      await renderResult(
        makeResult({
          results: [],
          errors: [rawInternal, 'p-cts: no idle DUTs matching pool pool-main'],
        })
      );

      expect(failureLines()).toEqual([
        `GTS Full Suite: ${SANITIZED_PRESET_FAILURE}`,
        'CTS Core Suite: No idle DUTs matching pool pool-main.',
      ]);
      const lines = Array.from(
        query('partial-errors')?.querySelectorAll('.leading-snug') ?? []
      );
      expect(lines[0].querySelector('.font-medium')?.textContent).toBe(
        'GTS Full Suite:'
      );
      expect(lines[0].querySelector('code')).toBeNull();
      expect(lines[1].querySelector('.font-medium')?.textContent).toBe(
        'CTS Core Suite:'
      );
      expect(lines[1].querySelector('code')?.textContent).toBe('pool-main');
      for (const hidden of ['rpc error', 'Internal', 'gs://', 'p-gts', '403']) {
        expect(el.textContent).withContext(hidden).not.toContain(hidden);
      }
      expect(detailsToggle()?.getAttribute('aria-expanded')).toBe('false');

      expandTechnicalDetails();
      expect(detailRows()).toEqual([
        [...CHECKLIST_ROW],
        [...CTS_PRESET_ROW],
        [...GTS_PRESET_ROW],
        ['Error (GTS Full Suite)', rawInternal],
        [
          'Error (CTS Core Suite)',
          'p-cts: no idle DUTs matching pool pool-main',
        ],
      ]);
      // Expanding changes nothing about the partner-facing failure lines.
      expect(failureLines()[0]).toBe(
        `GTS Full Suite: ${SANITIZED_PRESET_FAILURE}`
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
      expect(rows[1].textContent).toContain('Pool is required.');
      expect(rows[2].querySelector('.font-medium')).toBeNull();
      expect(rows[2].querySelector('code')?.textContent).toBe('lab-7');
      expect(failureLines()).toEqual([
        'CTS Core Suite: Pool my-pool busy.',
        'Pool is required.',
        'Unknown-preset: in pool lab-7.',
      ]);
    });

    it('shows a failure as a sentence and keeps only the pool name inside the highlight', async () => {
      await renderResult(
        makeResult({
          errors: [
            'p-cts: pool lab-9 has no DUTs',
            'p-gts: no idle DUTs in pool lab.east-2',
          ],
        })
      );

      expect(failureLines()).toEqual([
        'CTS Core Suite: Pool lab-9 has no DUTs.',
        'GTS Full Suite: No idle DUTs in pool lab.east-2.',
      ]);
      const tokens = Array.from(
        query('partial-errors')?.querySelectorAll('code') ?? []
      );
      expect(tokens.map(token => token.textContent)).toEqual([
        'lab-9',
        'lab.east-2',
      ]);
      expect(tokens.every(t => t.classList.contains('mono-token'))).toBeTrue();
    });

    it('maps a status named in a failure entry: timeout, update required, opaque Canceled', async () => {
      const deadline =
        'p-cts: rpc error: code = DeadlineExceeded desc = context deadline ' +
        'exceeded';
      const unimplemented =
        'p-gts: rpc error: code = Unimplemented desc = unknown method';
      const canceled = 'rpc error: code = Canceled desc = context canceled';
      await renderResult(
        makeResult({errors: [deadline, unimplemented, canceled]})
      );

      expect(failureLines()).toEqual([
        `CTS Core Suite: ${TIMEOUT_MESSAGE}`,
        `GTS Full Suite: ${UPDATE_REQUIRED_MESSAGE}`,
        SANITIZED_PRESET_FAILURE,
      ]);
      for (const hidden of ['rpc error', 'DeadlineExceeded', 'context']) {
        expect(el.textContent).withContext(hidden).not.toContain(hidden);
      }
      expect(api.technicalRows().slice(3)).toEqual([
        {label: 'Error (CTS Core Suite)', value: deadline, mono: true},
        {label: 'Error (GTS Full Suite)', value: unimplemented, mono: true},
        {label: 'Error', value: canceled, mono: true},
      ]);
    });

    it('keeps the result body inside .dialog-main with Technical details as the last element after it', async () => {
      await renderResult(
        makeResult({
          results: [
            {
              presetId: 'p-cts',
              buildLinks: [],
              cliPreview: 'run',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
            },
          ],
          errors: ['p-gts: pool empty'],
        })
      );

      expect(dialogBodyLayout()).toEqual([
        'dialog-main',
        'app-technical-details',
      ]);
      for (const testId of [
        'run-all-subtitle',
        'run-all-summary',
        'partial-errors',
        'launched-list',
      ]) {
        expect(isInDialogMain(testId)).withContext(testId).toBeTrue();
      }
      expect(isInDialogMain('technical-details')).toBeFalse();
      expect(dialogContent().lastElementChild).toBe(
        query('technical-details')!.closest('app-technical-details')
      );
    });
  });

  describe('formatFailureParts wrapper', () => {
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

    it('resolves the preset prefix against the checklist presets and highlights the pool', () => {
      expect(api.formatFailureParts('preset-a: pool "my-pool" busy')).toEqual({
        presetName: 'Preset A',
        beforeCode: 'Pool ',
        codeToken: 'my-pool',
        afterCode: ' busy.',
      });
    });

    it('keeps an unknown prefix as part of the detail and sanitizes raw RPC text', () => {
      expect(api.formatFailureParts('other-preset: failed hard')).toEqual({
        presetName: '',
        beforeCode: 'Other-preset: failed hard.',
        codeToken: '',
        afterCode: '',
      });
      expect(
        api.formatFailureParts(
          'preset-a: rpc error: code = Internal desc = read gs://bucket/x'
        )
      ).toEqual({
        presetName: 'Preset A',
        beforeCode: SANITIZED_PRESET_FAILURE,
        codeToken: '',
        afterCode: '',
      });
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

      expect(api.isChoosable()).toBeTrue();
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
      expect(el.textContent).not.toMatch(/runs up to 4/i);
      expect(el.textContent).not.toContain('at a time');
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

    it('keeps selection mode when one preset is explicitly preselected', async () => {
      await createDialog({
        assignment: makeAssignment({presets: [makePreset()]}),
        availablePools: ['pool-main'],
        selectedPresetIds: ['p-cts'],
      });
      expect(presetCheckboxes().length).toBe(1);
      expect(masterBox()?.checked).toBeTrue();
    });

    it('shows a plain icon for one runnable preset without preselection', async () => {
      await createDialog({
        assignment: makeAssignment({presets: [makePreset()]}),
        availablePools: ['pool-main'],
      });

      expect(api.isChoosable()).toBeFalse();
      expect(presetCheckboxes().length).toBe(0);
      expect(masterBox()).toBeNull();
      expect(query('runnable-heading')?.textContent).toContain('(1)');
      expect(query('runnable-label')?.textContent).toContain('CTS Core Suite');
      expect(text('runnable-item')).toBe('CTS Core Suite');
      expect(api.dialogTitle()).toBe('Run presets');
    });

    it('enables preset selection checkboxes when there are exactly two runnable presets', async () => {
      await createDialog({
        assignment: makeAssignment({presets: noOsPresets()}),
        availablePools: ['pool-main'],
      });

      expect(api.isChoosable()).toBeTrue();
      expect(presetCheckboxes().length).toBe(2);
      expect(masterBox()).not.toBeNull();
      expect(query('runnable-heading')?.textContent).toContain('(2 of 2)');
    });

    it('keeps the 4-at-a-time limit out of the body and notes it in Technical details only when more than 4 presets are chosen', async () => {
      const presets = Array.from({length: 5}, (_, i) =>
        makePreset({presetId: `p-${i}`, displayName: `Suite ${i}`})
      );
      await createDialog({
        assignment: makeAssignment({presets}),
        availablePools: ['pool-main'],
      });

      expect(query('run-all-concurrency-hint')).toBeNull();
      expect(el.textContent).not.toMatch(/runs up to 4/i);
      expect(el.textContent).not.toContain('at a time');
      expect(api.technicalRows()).toContain({
        label: 'Concurrency',
        value: 'Up to 4 presets at a time',
      });

      clickPreset(0);
      expect(query('run-all-concurrency-hint')).toBeNull();
      expect(el.textContent).not.toContain('at a time');
      expect(api.technicalRows().map(row => row.label)).not.toContain(
        'Concurrency'
      );
    });

    it('lists presets by name only, without their version', async () => {
      await createDialog({
        assignment: makeAssignment({
          presets: [
            makePreset({
              presetId: 'p-a',
              displayName: 'Alpha Suite',
              presetVersion: 7,
            }),
            makePreset({
              presetId: 'p-b',
              displayName: 'Beta Suite',
              presetVersion: 12,
            }),
          ],
        }),
        availablePools: ['pool-main'],
      });

      const itemTexts = Array.from(
        el.querySelectorAll('[data-testid="runnable-item"]')
      ).map(item => visibleText(item));
      expect(itemTexts).toEqual(['Alpha Suite', 'Beta Suite']);
      expect(el.textContent).not.toMatch(/\bv(7|12)\b/);
      // No version of any kind in the visible dialog (details collapsed).
      expect(el.textContent).not.toMatch(/\bv\d+\b/);
    });
  });

  describe('DUT readiness warning', () => {
    async function createWithDuts(
      availableDuts: IDut[],
      availablePools: string[] = ['pool-main']
    ): Promise<void> {
      await createDialog({
        assignment: makeAssignment(),
        availablePools,
        availableDuts,
      });
    }

    it('warns without blocking Launch when the selected pool has known DUTs and none is ready', async () => {
      await createWithDuts([
        makeDut('dut-1', 'repair_failed'),
        makeDut('dut-2', 'needs_repair'),
      ]);

      expect(api.selectedPool()).toBe('pool-main');
      const warning = query('dut-readiness-warning');
      expect(visibleText(warning)).toBe(POOL_NOT_READY_WARNING);
      expect(api.readinessWarning()).toBe(POOL_NOT_READY_WARNING);
      expect(warning?.getAttribute('role')).toBe('status');
      expect(warning?.classList.contains('warning-box')).toBeTrue();
      expect(warning?.closest('form')?.id).toBe('run-all-form');
      expect(api.canSubmit()).toBeTrue();
      expect(submitBtn()?.disabled).toBeFalse();
      expect(submitBtn()?.textContent).toContain('Launch 2 presets');

      launchWith(
        makeResult({
          results: [
            {
              presetId: 'p-cts',
              buildLinks: [],
              cliPreview: '',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
            },
          ],
        })
      );

      expect(dashboardSpy.launchAssignmentPresets).toHaveBeenCalledTimes(1);
      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0].pool
      ).toBe('pool-main');
      // The warning belongs to the form: it is gone once results are shown.
      expect(query('run-all-summary')).not.toBeNull();
      expect(query('dut-readiness-warning')).toBeNull();
    });

    it('shows no warning when one DUT of the selected pool is ready', async () => {
      await createWithDuts([
        makeDut('dut-1', 'repair_failed'),
        makeDut('dut-2', 'READY'),
      ]);

      expect(api.selectedPool()).toBe('pool-main');
      expect(api.readinessWarning()).toBe('');
      expect(query('dut-readiness-warning')).toBeNull();
    });

    it('shows no warning when the selected pool has no known DUTs', async () => {
      await createWithDuts([
        makeDut('dut-9', 'repair_failed', ['pool-elsewhere']),
      ]);

      expect(api.selectedPool()).toBe('pool-main');
      expect(api.poolOptionLabel('pool-main')).toBe('pool-main');
      expect(api.readinessWarning()).toBe('');
      expect(query('dut-readiness-warning')).toBeNull();
    });

    it('shows no warning when no DUTs are known at all', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
      });

      expect(api.selectedPool()).toBe('pool-main');
      expect(query('dut-readiness-warning')).toBeNull();
    });

    it('follows the pool selection and stays hidden until a pool is chosen', async () => {
      await createWithDuts(
        [
          makeDut('dut-a', 'READY', ['pool-a']),
          makeDut('dut-b', 'repair_failed', ['pool-b']),
        ],
        ['pool-a', 'pool-b']
      );

      expect(api.selectedPool()).toBe('');
      expect(query('dut-readiness-warning')).toBeNull();

      api.selectedPool.set('pool-b');
      fixture.detectChanges();
      expect(text('dut-readiness-warning')).toBe(POOL_NOT_READY_WARNING);
      expect(api.canSubmit()).toBeTrue();
      expect(submitBtn()?.disabled).toBeFalse();

      api.selectedPool.set('pool-a');
      fixture.detectChanges();
      expect(query('dut-readiness-warning')).toBeNull();
      expect(api.canSubmit()).toBeTrue();
    });
  });

  describe('Technical details', () => {
    /** Five runnable presets (two overridden) and an excluded LabQual one. */
    function detailedPresets(): IPresetView[] {
      return [
        makePreset({
          presetId: 'p-0',
          displayName: 'Suite 0',
          presetVersion: 3,
          osTarget: 'brya-b-userdebug',
        }),
        makePreset({
          presetId: 'p-1',
          displayName: 'Suite 1',
          tab: 'TEST',
          overridden: true,
          osTarget: 'brya-a-userdebug',
          testTarget: 'cts-target',
          testBranch: 'git_main',
        }),
        makePreset({
          presetId: 'p-2',
          displayName: 'Suite 2',
          tab: 'TESTPLAN',
          osTarget: 'brya-a-userdebug',
        }),
        makePreset({presetId: 'p-3', displayName: 'Suite 3', overridden: true}),
        makePreset({presetId: 'p-4', displayName: 'Suite 4'}),
        makePreset({
          presetId: 'p-lq',
          displayName: 'LabQual',
          tab: 'LABQUAL',
          overridden: true,
        }),
      ];
    }

    async function createDetailed(
      selectedPresetIds?: readonly string[]
    ): Promise<IPresetView[]> {
      const presets = detailedPresets();
      await createDialog({
        assignment: makeAssignment({presets}),
        availablePools: ['pool-main'],
        ...(selectedPresetIds ? {selectedPresetIds} : {}),
      });
      return presets;
    }

    function isLastInDialogBody(): boolean {
      const last = dialogContent().lastElementChild;
      return (
        last?.tagName === 'APP-TECHNICAL-DETAILS' &&
        last.contains(query('technical-details')) &&
        el.querySelectorAll('app-technical-details').length === 1
      );
    }

    /** Labels of the rows a launch adds, with their qualifier removed. */
    function launchRowKinds(): string[] {
      return detailRows()
        .map(([label]) => label.replace(/ \(.*\)$/, ''))
        .filter(kind =>
          ['Command', 'Job link', 'Error', 'Blocked link'].includes(kind)
        );
    }

    it('is collapsed by default and is the last element of the dialog body in the form state', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
      });

      expect(isLastInDialogBody()).toBeTrue();
      // Everything above the toggle sits in the one spacing wrapper.
      expect(dialogBodyLayout()).toEqual([
        'dialog-main',
        'app-technical-details',
      ]);
      for (const testId of [
        'run-all-subtitle',
        'runnable-list',
        'excluded-summary',
        'run-all-pool-select',
        'run-all-os-build-field',
      ]) {
        expect(isInDialogMain(testId)).withContext(testId).toBeTrue();
      }
      expect(el.querySelector('#run-all-form')?.parentElement).toBe(
        dialogMain()
      );
      expect(isInDialogMain('technical-details')).toBeFalse();
      expect(visibleText(detailsToggle())).toBe('Technical details');
      expect(detailsToggle()?.getAttribute('aria-expanded')).toBe('false');
      expect(query('technical-details-panel')).toBeNull();
      expect(detailRows()).toEqual([]);
      expect(el.textContent).not.toContain('ID a-1');
      expect(el.textContent).not.toContain('ID p-cts');

      expandTechnicalDetails();
      expect(detailsToggle()?.getAttribute('aria-expanded')).toBe('true');
      expect(query('technical-details-panel')).not.toBeNull();
      expect(detailRows()).toEqual([
        [
          'Checklist',
          'DVT Checklist \u00b7 brya / vell \u00b7 Cycle 1 \u00b7 ID a-1',
        ],
        [...CTS_PRESET_ROW],
        [...GTS_PRESET_ROW],
      ]);
      expect(isLastInDialogBody()).toBeTrue();
      expect(dialogBodyLayout()).toEqual([
        'dialog-main',
        'app-technical-details',
      ]);
    });

    it('names the device of the checklist in the Checklist row', async () => {
      await createDialog({
        assignment: makeAssignment({
          displayName: 'PVT Checklist',
          board: 'rex',
          model: 'screebo',
          cycle: 4,
          assignmentId: 'a-77',
        }),
        availablePools: ['pool-main'],
      });

      expect(subtitleParts().join(' ')).toBe(
        'PVT Checklist \u00b7 rex / screebo'
      );
      expect(api.technicalRows()[0]).toEqual({
        label: 'Checklist',
        value:
          'PVT Checklist \u00b7 rex / screebo \u00b7 Cycle 4 \u00b7 ID a-77',
      });
    });

    it('lists form rows in order: checklist, chosen presets, config with names, targets, concurrency', async () => {
      const presets = await createDetailed();
      expandTechnicalDetails();

      expect(detailRows()).toEqual([
        [...CHECKLIST_ROW],
        ['Preset', 'Suite 0 \u00b7 v3 \u00b7 Suite \u00b7 ID p-0'],
        ['Preset', 'Suite 1 \u00b7 v1 \u00b7 Test \u00b7 ID p-1'],
        ['Preset', 'Suite 2 \u00b7 v1 \u00b7 Testplan \u00b7 ID p-2'],
        ['Preset', 'Suite 3 \u00b7 v1 \u00b7 Suite \u00b7 ID p-3'],
        ['Preset', 'Suite 4 \u00b7 v1 \u00b7 Suite \u00b7 ID p-4'],
        ['Config', 'Device-specific overrides applied (Suite 1, Suite 3)'],
        [
          'OS target',
          'brya-b-userdebug (Suite 0), brya-a-userdebug (Suite 1, Suite 2)',
        ],
        ['Test target', 'cts-target'],
        ['Test branch', 'git_main'],
        ['Concurrency', 'Up to 4 presets at a time'],
      ]);

      // With 4 chosen there is no Concurrency row, and the unchecked preset
      // leaves both the Preset rows and the Config names.
      api.toggleChosen(presets[3]);
      fixture.detectChanges();

      expect(detailRows()).toEqual([
        [...CHECKLIST_ROW],
        ['Preset', 'Suite 0 \u00b7 v3 \u00b7 Suite \u00b7 ID p-0'],
        ['Preset', 'Suite 1 \u00b7 v1 \u00b7 Test \u00b7 ID p-1'],
        ['Preset', 'Suite 2 \u00b7 v1 \u00b7 Testplan \u00b7 ID p-2'],
        ['Preset', 'Suite 4 \u00b7 v1 \u00b7 Suite \u00b7 ID p-4'],
        ['Config', 'Device-specific overrides applied (Suite 1)'],
        [
          'OS target',
          'brya-b-userdebug (Suite 0), brya-a-userdebug (Suite 1, Suite 2)',
        ],
        ['Test target', 'cts-target'],
        ['Test branch', 'git_main'],
      ]);
    });

    it('shows a target once when the chosen presets agree and names the presets when they differ', async () => {
      const targets = (label: string): string[] =>
        api
          .technicalRows()
          .filter(row => row.label === label)
          .map(row => row.value);
      const presets = [
        makePreset({
          presetId: 'p-a',
          displayName: 'Name A',
          osTarget: 'brya-a',
          testTarget: 'cts-a',
          testBranch: 'git_main',
        }),
        makePreset({
          presetId: 'p-b',
          displayName: 'Name B',
          osTarget: 'brya-b',
          testTarget: 'cts-b',
          testBranch: 'git_main',
        }),
        makePreset({presetId: 'p-c', displayName: 'Name C'}),
      ];
      await createDialog({
        assignment: makeAssignment({presets}),
        availablePools: ['pool-main'],
      });

      expect(targets('OS target')).toEqual([
        'brya-a (Name A), brya-b (Name B)',
      ]);
      expect(targets('Test target')).toEqual([
        'cts-a (Name A), cts-b (Name B)',
      ]);
      // Both presets that define a branch agree: one plain value.
      expect(targets('Test branch')).toEqual(['git_main']);

      // With Name B unchecked every remaining value is unanimous.
      clickRunnablePreset(1);
      expect(targets('OS target')).toEqual(['brya-a']);
      expect(targets('Test target')).toEqual(['cts-a']);
      expect(targets('Test branch')).toEqual(['git_main']);

      // No chosen preset defines a target: no row at all.
      clickRunnablePreset(0);
      expect(targets('OS target')).toEqual([]);
      expect(targets('Test target')).toEqual([]);
      expect(targets('Test branch')).toEqual([]);
    });

    it('lists one Preset row per chosen preset in checklist order and no Config row without overrides', async () => {
      await createDetailed(['p-4', 'p-0']);
      expandTechnicalDetails();

      expect(detailRows()).toEqual([
        [...CHECKLIST_ROW],
        ['Preset', 'Suite 0 \u00b7 v3 \u00b7 Suite \u00b7 ID p-0'],
        ['Preset', 'Suite 4 \u00b7 v1 \u00b7 Suite \u00b7 ID p-4'],
        ['OS target', 'brya-b-userdebug'],
      ]);
    });

    it('keeps only the Checklist row when no preset is chosen', async () => {
      const presets = await createDetailed(['p-4']);
      api.toggleChosen(presets[4]);
      fixture.detectChanges();
      expandTechnicalDetails();

      expect(detailRows()).toEqual([[...CHECKLIST_ROW]]);
      expect(isLastInDialogBody()).toBeTrue();
    });

    it('stays last and collapsed in the result state and adds Command, Job link, Error and Blocked link rows in that order', async () => {
      const rawError =
        'p-3: rpc error: code = Internal desc = failed to stage ' +
        'gs://chromeos-image-archive/brya/R130/autotest.tar';
      await createDetailed(['p-0', 'p-1', 'p-3']);
      launchWith(
        makeResult({
          results: [
            {
              presetId: 'p-1',
              buildLinks: ['  https://ci.chromium.org/b/123  '],
              cliPreview: 'satlab run test -pool pool-main',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
            },
            {
              presetId: 'p-0',
              buildLinks: [
                'http://insecure.example.com/b/1',
                'https://ci.chromium.org/b/456',
              ],
              cliPreview: 'satlab run suite -pool pool-main',
              resolvedTestBuild: '',
              resolvedTestBuildName: '',
            },
          ],
          errors: [rawError, 'pool is required', 'p-ghost: no such preset'],
          skippedPresetIds: ['p-lq'],
        })
      );

      expect(query('run-all-summary')).not.toBeNull();
      expect(isLastInDialogBody()).toBeTrue();
      expect(detailsToggle()?.getAttribute('aria-expanded')).toBe('false');
      expect(query('technical-details-panel')).toBeNull();
      expect(el.textContent).not.toContain('satlab run');

      expandTechnicalDetails();
      expect(detailRows()).toEqual([
        [...CHECKLIST_ROW],
        ['Preset', 'Suite 0 \u00b7 v3 \u00b7 Suite \u00b7 ID p-0'],
        ['Preset', 'Suite 1 \u00b7 v1 \u00b7 Test \u00b7 ID p-1'],
        ['Preset', 'Suite 3 \u00b7 v1 \u00b7 Suite \u00b7 ID p-3'],
        ['Config', 'Device-specific overrides applied (Suite 1, Suite 3)'],
        ['OS target', 'brya-b-userdebug (Suite 0), brya-a-userdebug (Suite 1)'],
        ['Test target', 'cts-target'],
        ['Test branch', 'git_main'],
        ['Command (Suite 1)', 'satlab run test -pool pool-main'],
        ['Command (Suite 0)', 'satlab run suite -pool pool-main'],
        ['Job link (Suite 1)', 'https://ci.chromium.org/b/123'],
        ['Job link (Suite 0)', 'https://ci.chromium.org/b/456'],
        // A failure of a checklist preset is named; the full entry is kept.
        ['Error (Suite 3)', rawError],
        // No preset ID, or one this checklist does not have: plain Error.
        ['Error', 'pool is required'],
        ['Error', 'p-ghost: no such preset'],
        ['Blocked link (Suite 0)', 'http://insecure.example.com/b/1'],
      ]);
      expect(launchRowKinds()).toEqual([
        'Command',
        'Command',
        'Job link',
        'Job link',
        'Error',
        'Error',
        'Error',
        'Blocked link',
      ]);
      // Job links are text in the panel; the chips are the only anchors.
      expect(query('technical-details-panel')?.querySelector('a')).toBeNull();
      expect(isLastInDialogBody()).toBeTrue();
      expect(dialogBodyLayout()).toEqual([
        'dialog-main',
        'app-technical-details',
      ]);
    });

    it('keeps a call-level failure as a plain Error row even when its message starts with a preset ID', async () => {
      await createDetailed(['p-0']);
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        throwError(() => ({code: 13, message: 'p-0: backend exploded'}))
      );
      submitBtn()?.click();
      fixture.detectChanges();

      // The call failed as a whole: even a message that starts with a preset
      // ID of this checklist stays a plain Error row.
      expect(text('run-all-error')).toBe(SANITIZED_CALL_FAILURE);
      expect(api.technicalRows().slice(-1)).toEqual([
        {label: 'Error', value: 'p-0: backend exploded', mono: true},
      ]);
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
      // Reset leaves the suggestions closed (they would cover Launch).
      expect(shownBuildSuggestions()).toEqual([]);
    });
  });

  describe('batch test build resolution', () => {
    const makeRes = (
      presetId: string,
      required: boolean,
      source: IPresetTestBuildResolution['defaultBuild']['source'],
      extra: Partial<IPresetTestBuildResolution['defaultBuild']> = {}
    ): IPresetTestBuildResolution => ({
      presetId,
      suite: 'gts',
      defaultBuild: {
        source,
        buildId: '',
        displayName: '',
        device: '',
        branch: '',
        ...extra,
      },
      required,
      allowOverride: true,
      warnings: [],
      input: null,
    });

    function toggleRow(index: number): void {
      el.querySelectorAll<HTMLInputElement>(
        '[data-testid="runnable-preset-checkbox"] input'
      )[index].click();
      fixture.detectChanges();
    }

    function enterBuild(testId: string, value: string): void {
      const input = query<HTMLInputElement>(testId)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    function expectRecoverableSingleChoice(): void {
      expect(api.chosenPresets()).toEqual([]);
      expect(submitBtn()?.disabled).toBeTrue();
      expect(text('runnable-item')).toContain('CTS');
      toggleRow(0);
      expect(api.chosenPresets().map(p => p.presetId)).toEqual(['p-cts']);
      expect(query('runnable-preset-checkbox')).not.toBeNull();
      expect(submitBtn()?.disabled).toBeFalse();
    }

    it('keeps the unchecked CTS row selectable after preselected STS is demoted', async () => {
      await createDialog(
        {
          assignment: makeAssignment({
            presets: [makePreset(), makePreset({presetId: 'p-sts'})],
          }),
          selectedPresetIds: ['p-sts'],
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: s => {
            s.resolvePresetTestBuilds.and.returnValue(
              of([makeRes('p-sts', true, 'PINNED_MULTI_ARCH')])
            );
          },
        }
      );

      expectRecoverableSingleChoice();
    });

    it('keeps Reset reachable when an OS edit demotes the last provisioning row', fakeAsync(() => {
      void createDialog(
        {
          assignment: makeAssignment({
            presets: [
              makePreset(),
              makePreset({
                presetId: 'p-x',
                displayName: 'Other',
                requiresOsBuild: false,
              }),
            ],
          }),
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: s =>
            s.resolvePresetTestBuilds.and.callFake(({osBuild}) =>
              of([makeRes('p-cts', osBuild === '15999999', 'PINNED')])
            ),
        }
      );
      tick();
      enterBuild('run-all-os-build-input', '15999999');
      tick(TEST_BUILD_DEBOUNCE_MS);
      fixture.detectChanges();
      expect(text('removed-presets')).toContain('CTS Core Suite');
      expect(api.chosenPresets().map(p => p.presetId)).toEqual(['p-x']);
      query('run-all-os-build-reset-btn')!.click();
      fixture.detectChanges();
      toggleRow(0);
      expect(query('removed-presets')).toBeNull();
      expect(api.chosenPresets().map(p => p.presetId)).toEqual([
        'p-cts',
        'p-x',
      ]);
      expect(api.osBuild()).toBe('15200215');
    }));

    it('keeps CTS unchecked and selectable after an OS edit demotes the chosen GTS', fakeAsync(() => {
      void createDialog(
        {
          assignment: makeAssignment({
            presets: [makePreset(), makePreset({presetId: 'p-gts'})],
          }),
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: s => {
            s.resolvePresetTestBuilds.and.callFake(({osBuild}) =>
              of([makeRes('p-gts', osBuild !== '15200215', 'PINNED')])
            );
          },
        }
      );
      tick();
      toggleRow(0);
      enterBuild('run-all-os-build-input', '15999999');
      tick(TEST_BUILD_DEBOUNCE_MS);
      fixture.detectChanges();

      expectRecoverableSingleChoice();
    }));

    it('resolves a skip-provisioning GTS badge against the exact OS build sent on launch', fakeAsync(() => {
      void createDialog(
        {
          assignment: makeAssignment({
            presets: [
              makePreset(),
              makePreset({presetId: 'p-gts', requiresOsBuild: false}),
            ],
          }),
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: s => {
            s.resolvePresetTestBuilds.and.callFake(({osBuild}) =>
              of([
                makeRes('p-gts', false, 'PINNED', {
                  displayName:
                    osBuild === '15999999'
                      ? 'android-gts-13.zip'
                      : 'android-gts-12.zip',
                }),
              ])
            );
          },
        }
      );
      tick();
      enterBuild('run-all-os-build-input', '15999999');
      tick(TEST_BUILD_DEBOUNCE_MS);
      fixture.detectChanges();
      expect(text('runnable-test-build-badge')).toBe(
        'Pinned: android-gts-13.zip'
      );

      toggleRow(0);
      expect(query('run-all-os-build-input')).toBeNull();
      expect(
        suggestionsSpy.resolvePresetTestBuilds.calls.mostRecent().args[0]
          .osBuild
      ).toBe('');
      expect(text('runnable-test-build-badge')).toBe(
        'Pinned: android-gts-12.zip'
      );
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));
      api.submit();
      expect(dashboardSpy.launchAssignmentPresets).toHaveBeenCalledWith(
        jasmine.objectContaining({osBuild: '', presetIds: ['p-gts']})
      );
    }));

    it('does not launch with stale defaults or leave stale validation when a requirement disappears', async () => {
      const retry = new Subject<IPresetTestBuildResolution[]>();
      await createDialog(
        {
          assignment: makeAssignment({
            presets: [
              makePreset(),
              makePreset({presetId: 'p-sts', requiresOsBuild: false}),
            ],
          }),
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: s => {
            s.resolvePresetTestBuilds.and.returnValues(
              of([drivePicker]),
              retry
            );
          },
        }
      );
      expect(api.canSubmit()).toBeFalse();
      toggleRow(0);
      expect(query('runnable-test-build-badge')).toBeNull();
      expect(api.canSubmit()).toBeFalse();
      retry.next([{...drivePicker, required: false}]);
      retry.complete();
      fixture.detectChanges();
      expect(query('required-test-build')).toBeNull();
      expect(api.canSubmit()).toBeTrue();
    });

    it('keeps rows and requires Retry when a promoted preset triggers a failed refresh', async () => {
      await createDialog(
        {
          assignment: makeAssignment({
            presets: [
              makePreset({testBuild: 'REQUIRED'}),
              makePreset({presetId: 'p-sts', requiresOsBuild: false}),
            ],
          }),
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: s => {
            s.resolvePresetTestBuilds.and.returnValues(
              of([makeRes('p-cts', false, 'PINNED')]),
              throwError(() => new Error('refresh failed')),
              of([makeRes('p-cts', false, 'PINNED')])
            );
          },
        }
      );
      expect(api.osBuildRequired()).toBeTrue();
      expect(api.canSubmit()).toBeFalse();
      expect(suggestionsSpy.resolvePresetTestBuilds).toHaveBeenCalledTimes(2);
      query('retry-run-all-resolve-btn')!.click();
      fixture.detectChanges();
      expect(
        suggestionsSpy.resolvePresetTestBuilds.calls
          .allArgs()
          .map(([args]) => args.osBuild)
      ).toEqual(['', '15200215', '15200215']);
      expect(api.canSubmit()).toBeTrue();
    });

    it('shows filenames for collapsed Drive overrides and recommended variants but sends the ID', async () => {
      await createDialog(
        {
          assignment: makeAssignment({
            presets: [makePreset({presetId: 'p-sts'})],
          }),
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: s => {
            s.resolvePresetTestBuilds.and.returnValue(
              of([{...drivePicker, required: false}])
            );
            s.listDrive.and.returnValue(
              of([{id: 'file-id', name: 'archive.zip'}])
            );
          },
        }
      );
      const toggle = () => {
        query('toggle-test-build')!.click();
        fixture.detectChanges();
      };
      toggle();
      query('pinned-variant-btn')!.click();
      fixture.detectChanges();
      toggle();
      expect(text('runnable-test-build-badge')).toBe('Drive: arm.zip');
      toggle();
      enterBuild('test-build-input', 'file-id');
      toggle();
      expect(text('runnable-test-build-badge')).toBe('Drive: archive.zip');
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));
      api.submit();
      expect(dashboardSpy.launchAssignmentPresets).toHaveBeenCalledWith(
        jasmine.objectContaining({
          testBuildOverrides: {
            'p-sts': {testBuild: 'file-id', testSource: 'drive_archive'},
          },
        })
      );
    });

    it('refreshes immediately for both master checkbox transitions', async () => {
      await createDialog({
        assignment: makeAssignment(),
        availablePools: ['pool-main'],
      });
      api.toggleAllChosen();
      api.toggleAllChosen();
      expect(
        suggestionsSpy.resolvePresetTestBuilds.calls
          .allArgs()
          .map(([args]) => args.osBuild)
      ).toEqual(['15200215', '', '15200215']);
    });

    const drivePicker: IPresetTestBuildResolution = {
      ...makeRes('p-sts', true, 'PINNED_MULTI_ARCH'),
      input: {
        kind: 'drive_archive',
        driveType: 'sts',
        pinnedVariants: [
          {arch: 'arm', testBuild: 'id-arm', testBuildName: 'arm.zip'},
        ],
      },
    };
    const androidPicker: IPresetTestBuildResolution = {
      ...makeRes('p-cts', false, 'TEST_BRANCH', {branch: 'main'}),
      input: {
        kind: 'android_build',
        defaultBranch: 'main',
        branchLocked: false,
        targets: ['test_suites_x86_64'],
        branchLookupTargets: ['aosp_x86_64'],
      },
    };

    async function createPickerDialog(): Promise<void> {
      await createDialog(
        {
          assignment: makeAssignment({
            presets: [
              makePreset(),
              makePreset({
                presetId: 'p-sts',
                displayName: 'STS',
                testBuild: 'REQUIRED',
              }),
            ],
          }),
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: s => {
            s.resolvePresetTestBuilds.and.returnValue(
              of([androidPicker, drivePicker])
            );
          },
        }
      );
      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));
    }

    it('preserves the incomplete source selection across Hide and sends only checked overrides', async () => {
      await createDialog(
        {
          assignment: makeAssignment({
            presets: [
              makePreset(),
              makePreset({presetId: 'p-sts', displayName: 'Second'}),
            ],
          }),
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: s => {
            s.listTestTargets.and.returnValue(of(['selected-target']));
            s.resolvePresetTestBuilds.and.returnValue(
              of([
                {
                  ...drivePicker,
                  presetId: 'p-cts',
                  required: false,
                  alternativeInputs: [
                    {
                      kind: 'android_build',
                      targets: [],
                      branchLookupTargets: ['lookup'],
                      defaultBranch: 'main',
                      branchLocked: false,
                      targetSelectable: true,
                    },
                  ],
                },
                {...androidPicker, presetId: 'p-sts'},
              ])
            );
          },
        }
      );
      expect(suggestionsSpy.listDrive).not.toHaveBeenCalled();
      const toggle = () => {
        query('toggle-test-build')!.click();
        fixture.detectChanges();
      };
      toggle();
      query('source-android_build')!.click();
      fixture.detectChanges();
      toggle();
      expect(text('runnable-test-build-badge')).toBe('Target required');
      expect(api.canSubmit()).toBeFalse();
      toggle();
      const picker = await TestbedHarnessEnvironment.loader(fixture).getHarness(
        MatAutocompleteHarness.with({
          selector: '[data-testid="test-target-input"]',
        })
      );
      await picker.selectOption({text: 'selected-target'});
      toggle();
      expect(text('runnable-test-build-badge')).toBe('Build required');
      expect(api.canSubmit()).toBeFalse();
      toggleRow(0);
      expect(api.canSubmit()).toBeTrue();
      toggleRow(0);
      toggle();
      enterBuild('test-build-input', '123');
      toggle();
      expect(text('runnable-test-build-badge')).toBe(
        'Android: 123 · selected-target'
      );
      expect(api.canSubmit()).toBeTrue();
      dashboardSpy.launchAssignmentPresets.and.returnValue(
        of(makeResult({errors: ['p-cts: Choose another Android build.']}))
      );
      api.submit();
      fixture.detectChanges();
      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0]
          .testBuildOverrides
      ).toEqual({
        'p-cts': {
          testBuild: '123',
          testSource: 'android_build',
          testTarget: 'selected-target',
        },
      });
      expect(el.textContent).toContain('Choose another Android build.');
    });

    it('links each row toggle to its field and names inputs and reset buttons by preset', async () => {
      await createPickerDialog();
      query('pinned-variant-btn')!.click();
      const toggle = query('toggle-test-build')!;
      toggle.click();
      fixture.detectChanges();
      enterBuild('test-build-input', '12345');
      const editor = document.getElementById(
        toggle.getAttribute('aria-controls')!
      )!;
      expect(
        editor.querySelector(
          '[data-testid="test-build-android-field"] mat-label'
        )?.textContent
      ).toContain('Test build for CTS Core Suite');
      expect(
        editor
          .querySelector('[data-testid="test-build-reset-btn"]')
          ?.getAttribute('aria-label')
      ).toContain('CTS Core Suite');
      expect(
        query('test-build-drive-field')?.querySelector('mat-label')?.textContent
      ).toContain('Test build for STS');
      expect(
        el.querySelector('[aria-label="Clear Test build for STS"]')
      ).not.toBeNull();
    });

    it('keeps selected Android and Drive overrides through refresh failures, edits and Retry', fakeAsync(() => {
      void createPickerDialog();
      tick();
      query('pinned-variant-btn')!.click();
      query('toggle-test-build')!.click();
      fixture.detectChanges();
      enterBuild('test-build-input', '12345');
      query('toggle-test-build')!.click();
      fixture.detectChanges();
      suggestionsSpy.resolvePresetTestBuilds.and.returnValues(
        throwError(() => new Error('refresh failed')),
        throwError(() => new Error('another failure')),
        of([androidPicker, drivePicker])
      );
      for (const build of ['15999999', '15999998']) {
        enterBuild('run-all-os-build-input', build);
        tick(TEST_BUILD_DEBOUNCE_MS);
        fixture.detectChanges();
        expect(api.chosenPresets().map(p => p.presetId)).toEqual([
          'p-cts',
          'p-sts',
        ]);
        expect(query('run-all-resolve-error')).not.toBeNull();
        expect(
          Array.from(
            el.querySelectorAll('[data-testid="runnable-test-build-badge"]'),
            badge => badge.textContent?.trim()
          )
        ).toEqual(['Android: 12345', 'Drive: arm.zip']);
        expect(api.canSubmit()).toBeFalse();
        api.submit();
        expect(dashboardSpy.launchAssignmentPresets).not.toHaveBeenCalled();
      }
      toggleRow(1);
      toggleRow(1);
      query('retry-run-all-resolve-btn')!.click();
      fixture.detectChanges();
      expect(api.canSubmit()).toBeTrue();
      api.submit();
      expect(dashboardSpy.launchAssignmentPresets).toHaveBeenCalledWith(
        jasmine.objectContaining({
          osBuild: '15999998',
          presetIds: ['p-cts', 'p-sts'],
          testBuildOverrides: {
            'p-cts': {testBuild: '12345', testSource: 'android_build'},
            'p-sts': {testBuild: 'id-arm', testSource: 'drive_archive'},
          },
        })
      );
    }));

    describe('target check on a hidden row', () => {
      const selectablePicker: IPresetTestBuildResolution = {
        ...androidPicker,
        input: {
          kind: 'android_build',
          targets: [],
          branchLookupTargets: ['lookup'],
          defaultBranch: 'main',
          branchLocked: false,
          targetSelectable: true,
          defaultTarget: 'first',
        },
      };

      function toggle(): void {
        query('toggle-test-build')!.click();
        fixture.detectChanges();
      }

      async function pickOtherBranchAndHide(
        ...lookups: Array<Observable<string[]>>
      ): Promise<void> {
        await createDialog(
          {
            assignment: makeAssignment({
              presets: [
                makePreset(),
                makePreset({presetId: 'p-gts', displayName: 'GTS'}),
              ],
            }),
            availablePools: ['pool-main'],
          },
          {
            configureSuggestions: s => {
              s.listBranches.and.returnValue(of(['main', 'other']));
              s.listTestTargets.and.returnValues(of(['first']), ...lookups);
              s.resolvePresetTestBuilds.and.returnValue(of([selectablePicker]));
            },
          }
        );
        toggle();
        const branch = await TestbedHarnessEnvironment.loader(
          fixture
        ).getHarness(MatSelectHarness);
        await branch.clickOptions({text: 'other'});
        enterBuild('test-build-input', '123');
        toggle();
      }

      it('resumes a pending check on reopen and clears a target missing from the branch', async () => {
        const reopened$ = new Subject<string[]>();
        await pickOtherBranchAndHide(NEVER, reopened$);
        expect(text('runnable-test-build-badge')).toBe('Loading targets');
        expect(api.canSubmit()).toBeFalse();
        // A refresh of the hidden row must not make the target valid either.
        api.retryResolveTestBuilds();
        fixture.detectChanges();
        expect(text('runnable-test-build-badge')).toBe('Loading targets');
        expect(api.canSubmit()).toBeFalse();

        toggle();
        expect(text('runnable-test-build-badge')).toBe('Loading targets');
        expect(api.canSubmit()).toBeFalse();
        reopened$.next(['second']);
        fixture.detectChanges();
        expect(text('runnable-test-build-badge')).toBe('Target required');
        expect(api.canSubmit()).toBeFalse();
      });

      it('rechecks a failed target on reopen and keeps the build once it is listed', async () => {
        const reopened$ = new Subject<string[]>();
        await pickOtherBranchAndHide(
          throwError(() => new Error('unavailable')),
          reopened$
        );
        expect(text('runnable-test-build-badge')).toBe('Targets unavailable');

        toggle();
        expect(text('runnable-test-build-badge')).toBe('Loading targets');
        expect(api.canSubmit()).toBeFalse();
        reopened$.next(['first']);
        fixture.detectChanges();
        expect(text('runnable-test-build-badge')).toBe('Android: 123');
        expect(api.canSubmit()).toBeTrue();
      });
    });

    it('announces a repeatedly cleared source selection only once', async () => {
      const withDrive: IPresetTestBuildResolution = {
        ...androidPicker,
        alternativeInputs: [drivePicker.input!],
      };
      await createDialog(
        {
          assignment: makeAssignment({
            presets: [
              makePreset(),
              makePreset({presetId: 'p-gts', displayName: 'GTS'}),
            ],
          }),
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: s =>
            s.resolvePresetTestBuilds.and.returnValue(of([withDrive])),
        }
      );
      query('toggle-test-build')!.click();
      fixture.detectChanges();
      const refresh = (res: IPresetTestBuildResolution) => {
        suggestionsSpy.resolvePresetTestBuilds.and.returnValue(of([res]));
        api.retryResolveTestBuilds();
        fixture.detectChanges();
      };
      for (let i = 0; i < 2; i++) {
        query('source-drive_archive')!.click();
        fixture.detectChanges();
        refresh(androidPicker);
        expect(
          el.querySelectorAll('[data-testid="cleared-override"]').length
        ).toBe(1);
        refresh(withDrive);
      }
    });

    it('announces cleared choices when Retry returns a different picker', fakeAsync(() => {
      void createPickerDialog();
      tick();
      query('pinned-variant-btn')!.click();
      fixture.detectChanges();
      suggestionsSpy.resolvePresetTestBuilds.and.returnValues(
        throwError(() => new Error('unavailable')),
        of([androidPicker, {...androidPicker, presetId: 'p-sts'}])
      );
      enterBuild('run-all-os-build-input', '15999999');
      tick(TEST_BUILD_DEBOUNCE_MS);
      fixture.detectChanges();
      query('retry-run-all-resolve-btn')!.click();
      fixture.detectChanges();
      expect(text('cleared-override')).toContain('STS');
      api.submit();
      expect(
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args[0]
          .testBuildOverrides
      ).toBeUndefined();
    }));

    it('requires a Drive selection and submits it with a collapsed Android override without resolving per row', async () => {
      await createPickerDialog();
      expect(text('required-test-build')).toBe('Required');
      expect(submitBtn()?.disabled).toBeTrue();
      expect(query('test-build-android-field')).toBeNull();
      enterBuild('test-build-input', '   ');
      expect(api.canSubmit()).toBeFalse();
      query('pinned-variant-btn')!.click();
      fixture.detectChanges();
      expect(query('required-test-build')).toBeNull();
      expect(api.canSubmit()).toBeTrue();
      query('toggle-test-build')!.click();
      fixture.detectChanges();
      expect(query('test-branch-select')).not.toBeNull();
      enterBuild('test-build-input', ' 12345 ');
      query('toggle-test-build')!.click();
      fixture.detectChanges();
      expect(text('runnable-test-build-badge')).toBe('Android: 12345');
      expect(suggestionsSpy.resolvePresetTestBuilds).toHaveBeenCalledTimes(1);

      api.submit();
      expect(dashboardSpy.launchAssignmentPresets).toHaveBeenCalledWith(
        jasmine.objectContaining({
          testBuildOverrides: {
            'p-cts': {testBuild: '12345', testSource: 'android_build'},
            'p-sts': {testBuild: 'id-arm', testSource: 'drive_archive'},
          },
        })
      );
    });

    it('ignores invalid unchosen fields and never submits their retained values', async () => {
      await createPickerDialog();
      toggleRow(1);
      expect(api.canSubmit()).toBeTrue();
      expect(query('test-build-drive-field')).toBeNull();
      toggleRow(1);
      expect(api.canSubmit()).toBeFalse();
      query('pinned-variant-btn')!.click();
      fixture.detectChanges();
      toggleRow(1);
      api.submit();
      const [params] =
        dashboardSpy.launchAssignmentPresets.calls.mostRecent().args;
      expect(params.presetIds).toEqual(['p-cts']);
      expect(params.testBuildOverrides).toBeUndefined();
    });

    it('promotes pinned REQUIRED presets, demotes required OPTIONAL presets, shows badges, and submits only runnable presets', async () => {
      const cts = makePreset({
        presetId: 'p-cts',
        displayName: 'CTS',
        testBuild: 'OPTIONAL',
      });
      const pinnedGts = makePreset({
        presetId: 'p-gts-pin',
        displayName: 'GTS Pinned',
        requiresOsBuild: false,
        testBuild: 'REQUIRED',
      });
      const unpinnedSts = makePreset({
        presetId: 'p-sts',
        displayName: 'STS',
        testBuild: 'OPTIONAL',
      });
      await createDialog(
        {
          assignment: makeAssignment({
            presets: [cts, pinnedGts, unpinnedSts],
          }),
          availablePools: ['pool-main'],
        },
        {
          configureSuggestions: s => {
            s.resolvePresetTestBuilds.and.returnValue(
              of([
                makeRes('p-cts', false, 'OS_BUILD', {buildId: '15200215'}),
                makeRes('p-gts-pin', false, 'PINNED', {
                  buildId: 'id-gts',
                  displayName: 'android-gts-12.zip',
                }),
                makeRes('p-sts', true, 'PINNED_MULTI_ARCH'),
              ])
            );
          },
        }
      );

      expect(suggestionsSpy.resolvePresetTestBuilds).toHaveBeenCalledOnceWith({
        assignmentId: 'a-1',
        osBuild: '15200215',
      });
      expect(api.chosenPresets().map(p => p.presetId)).toEqual([
        'p-cts',
        'p-gts-pin',
      ]);
      expect(
        api
          .individualSkippedPresets()
          .map(item => [item.preset.presetId, item.reason])
      ).toEqual([['p-sts', 'Choose an architecture-specific test build']]);
      const badges = Array.from(
        el.querySelectorAll('[data-testid="runnable-test-build-badge"]')
      ).map(node => node.textContent?.trim());
      expect(badges).toEqual([
        'Matches OS build',
        'Pinned: android-gts-12.zip',
      ]);

      dashboardSpy.launchAssignmentPresets.and.returnValue(of(makeResult()));
      api.submit();
      expect(dashboardSpy.launchAssignmentPresets).toHaveBeenCalledWith(
        jasmine.objectContaining({presetIds: ['p-cts', 'p-gts-pin']})
      );
    });

    it('falls back to static classification on error and retries immediately, and debounces osBuild edits', fakeAsync(() => {
      const cts = makePreset({
        presetId: 'p-cts',
        displayName: 'CTS',
        testBuild: 'OPTIONAL',
      });
      const gts = makePreset({
        presetId: 'p-gts',
        displayName: 'GTS',
        testBuild: 'REQUIRED',
      });
      dashboardSpy = jasmine.createSpyObj<PresetsDashboardService>(
        'PresetsDashboardService',
        ['launchAssignmentPresets']
      );
      suggestionsSpy = jasmine.createSpyObj<PresetBuildSuggestionsService>(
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
      suggestionsSpy.getAndroidBuildBranch.and.returnValue(of(''));
      suggestionsSpy.listBranches.and.returnValue(of([]));
      suggestionsSpy.listBuilds.and.returnValue(of([]));
      suggestionsSpy.listDrive.and.returnValue(of([]));
      suggestionsSpy.resolvePresetTestBuilds.and.returnValues(
        throwError(() => new Error('unavailable')),
        of([
          makeRes('p-cts', false, 'OS_BUILD'),
          makeRes('p-gts', false, 'PINNED', {displayName: 'gts-1.zip'}),
        ]),
        of([
          makeRes('p-cts', false, 'OS_BUILD'),
          makeRes('p-gts', true, 'NONE'),
        ])
      );
      TestBed.configureTestingModule({
        imports: [RunAllDialogComponent, NoopAnimationsModule],
        providers: [
          provideRouter([]),
          {
            provide: MAT_DIALOG_DATA,
            useValue: {
              assignment: makeAssignment({presets: [cts, gts]}),
              availablePools: ['pool-main'],
            } as IRunAllDialogData,
          },
          {provide: PresetsDashboardService, useValue: dashboardSpy},
          {provide: PresetBuildSuggestionsService, useValue: suggestionsSpy},
          {
            provide: SchedukeBuildLinkService,
            useValue: createHermeticBuildLinkResolver(),
          },
        ],
      });
      fixture = TestBed.createComponent(RunAllDialogComponent);
      api = fixture.componentInstance as unknown as IRunAllTestApi;
      el = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();

      // Error falls back to static classification (GTS stays skipped).
      expect(query('run-all-resolve-error')).not.toBeNull();
      expect(api.chosenPresets().map(p => p.presetId)).toEqual(['p-cts']);

      // Retry succeeds immediately and promotes GTS.
      (query('retry-run-all-resolve-btn') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(query('run-all-resolve-error')).toBeNull();
      expect(api.chosenPresets().map(p => p.presetId)).toEqual([
        'p-cts',
        'p-gts',
      ]);

      // Editing OS build debounces 300ms and demotes GTS when pin is missing.
      const osInput = query('run-all-os-build-input') as HTMLInputElement;
      osInput.value = '15999999';
      osInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      tick(TEST_BUILD_DEBOUNCE_MS - 1);
      expect(suggestionsSpy.resolvePresetTestBuilds).toHaveBeenCalledTimes(2);
      tick(1);
      fixture.detectChanges();
      expect(suggestionsSpy.resolvePresetTestBuilds).toHaveBeenCalledTimes(3);
      expect(api.chosenPresets().map(p => p.presetId)).toEqual(['p-cts']);
    }));

    it('cancels in-flight and debounced resolutions while submitting and allows re-resolution after launch error', fakeAsync(() => {
      const cts = makePreset({
        presetId: 'p-cts',
        displayName: 'CTS',
        testBuild: 'OPTIONAL',
      });
      const gts = makePreset({
        presetId: 'p-gts',
        displayName: 'GTS',
        testBuild: 'REQUIRED',
      });
      const inFlightResolve$ = new Subject<IPresetTestBuildResolution[]>();
      const launch1$ = new Subject<ILaunchAssignmentPresetsResult>();
      const launch2$ = new Subject<ILaunchAssignmentPresetsResult>();
      dashboardSpy = jasmine.createSpyObj<PresetsDashboardService>(
        'PresetsDashboardService',
        ['launchAssignmentPresets']
      );
      dashboardSpy.launchAssignmentPresets.and.returnValues(launch1$, launch2$);
      suggestionsSpy = jasmine.createSpyObj<PresetBuildSuggestionsService>(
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
      suggestionsSpy.getAndroidBuildBranch.and.returnValue(of(''));
      suggestionsSpy.listBranches.and.returnValue(of([]));
      suggestionsSpy.listBuilds.and.returnValue(of([]));
      suggestionsSpy.listDrive.and.returnValue(of([]));
      suggestionsSpy.resolvePresetTestBuilds.and.returnValues(
        inFlightResolve$,
        new Subject<IPresetTestBuildResolution[]>(),
        of([
          makeRes('p-cts', false, 'OS_BUILD'),
          makeRes('p-gts', false, 'PINNED', {displayName: 'gts-2.zip'}),
        ])
      );
      TestBed.configureTestingModule({
        imports: [RunAllDialogComponent, NoopAnimationsModule],
        providers: [
          provideRouter([]),
          {
            provide: MAT_DIALOG_DATA,
            useValue: {
              assignment: makeAssignment({presets: [cts, gts]}),
              availablePools: ['pool-main'],
            } as IRunAllDialogData,
          },
          {provide: PresetsDashboardService, useValue: dashboardSpy},
          {provide: PresetBuildSuggestionsService, useValue: suggestionsSpy},
          {
            provide: SchedukeBuildLinkService,
            useValue: createHermeticBuildLinkResolver(),
          },
        ],
      });
      fixture = TestBed.createComponent(RunAllDialogComponent);
      api = fixture.componentInstance as unknown as IRunAllTestApi;
      el = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();

      expect(inFlightResolve$.observed).toBeTrue();
      // Submitting cancels the in-flight resolution; emitting does not mutate chosen presets.
      api.submit();
      fixture.detectChanges();
      expect(inFlightResolve$.observed).toBeFalse();
      inFlightResolve$.next([
        makeRes('p-cts', false, 'OS_BUILD'),
        makeRes('p-gts', false, 'PINNED'),
      ]);
      fixture.detectChanges();
      expect(api.chosenPresets().map(p => p.presetId)).toEqual(['p-cts']);

      // After launch fails, user edits OS build and submits during the 300ms debounce.
      launch1$.error(new Error('pool busy'));
      // Recover the interrupted initial request without waiting for an edit.
      expect(suggestionsSpy.resolvePresetTestBuilds).toHaveBeenCalledTimes(2);
      fixture.detectChanges();
      const osInput = query('run-all-os-build-input') as HTMLInputElement;
      osInput.value = '15999999';
      osInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      api.submit();
      fixture.detectChanges();
      tick(TEST_BUILD_DEBOUNCE_MS);
      fixture.detectChanges();
      // Debounced resolution was cancelled and did not fire while submitting.
      expect(suggestionsSpy.resolvePresetTestBuilds).toHaveBeenCalledTimes(2);
      expect(api.chosenPresets().map(p => p.presetId)).toEqual(['p-cts']);

      // A failed launch also restarts an interrupted debounce.
      launch2$.error(new Error('pool busy'));
      fixture.detectChanges();
      expect(suggestionsSpy.resolvePresetTestBuilds).toHaveBeenCalledTimes(3);
      expect(api.chosenPresets().map(p => p.presetId)).toEqual([
        'p-cts',
        'p-gts',
      ]);
    }));
  });
});
