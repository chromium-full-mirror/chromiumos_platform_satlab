import {TestbedHarnessEnvironment} from '@angular/cdk/testing/testbed';
import {MatAutocompleteHarness} from '@angular/material/autocomplete/testing';
import {Clipboard} from '@angular/cdk/clipboard';
import {Signal, WritableSignal} from '@angular/core';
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
import {of, Subject, throwError} from 'rxjs';
import {IDut} from '../../models/dut';
import {
  IAssignmentView,
  IDutLaunchProgress,
  ILaunchPresetResult,
  IPresetTestBuildResolution,
  IPresetView,
  PresetTab,
  toFailedDutProgress,
} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {PresetFirmwareSuggestionsService} from '../../services/preset-firmware-suggestions.service';
import {PresetsDashboardService} from '../../services/presets-dashboard.service';
import {SchedukeBuildLinkService} from '../../services/scheduke-build-link.service';
import {BuildAutocompleteFieldComponent} from '../build-autocomplete-field/build-autocomplete-field.component';
import {TEST_BUILD_DEBOUNCE_MS} from '../test-build-field/test-build-helpers';
import {createHermeticBuildLinkResolver} from '../testing/hermetic-build-link-resolver';
import {
  ILaunchPresetDialogData,
  LaunchPresetDialogComponent,
} from './launch-preset-dialog.component';

const RAW_GS_ERROR =
  'rpc error: code = Internal desc = stage firmware: gs://bucket/path';
const SUPPLEMENTAL_LABEL =
  'This checklist is complete. Confirm launching an extra run ' +
  "(existing results won't be replaced).";
const SUPPLEMENTAL_NOW_REQUIRED =
  'This checklist was completed while this dialog was open. Confirm an ' +
  'extra run below to launch anyway.';
const RAW_SUPPLEMENTAL_ERROR =
  'rpc error: code = FailedPrecondition desc = supplemental confirmation ' +
  'required for completed assignment';
const PRESET_OPAQUE_ERROR =
  "Couldn't launch this preset. See Technical details.";
const DUT_OPAQUE_ERROR = "Couldn't launch on this DUT. See Technical details.";
const EXTRA_RUN_NOTE = 'Extra run needs confirmation.';
const SCHEDUKE_DUT1 =
  'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-1&st=1';
const SCHEDUKE_DUT3 =
  'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-3&st=3';
const BUSY_TASK_NAME = 'bb-8712-chromeos/labqual';
const UNSAFE_LINK_TEXT = 'Job link unavailable \u2014 check View Jobs';
const CHECKLIST_ROW: [string, string] = [
  'Checklist',
  'DVT Checklist \u00b7 brya / vell \u00b7 Cycle 1 \u00b7 ID a-1',
];
const PRESET_ROW: [string, string] = [
  'Preset',
  'CTS Core \u00b7 v2 \u00b7 Suite \u00b7 ID p-cts',
];
const LABQUAL_PRESET_ROW: [string, string] = [
  'Preset',
  'CTS Core \u00b7 v2 \u00b7 LabQual \u00b7 ID p-cts',
];
const FIRMWARE_ROW: [string, string] = ['Firmware', 'Satlab stable firmware'];

function makeDut(
  hostname: string,
  status = 'READY',
  pools: string[] = ['pool-a']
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
    presetVersion: 2,
    displayName: 'CTS Core',
    description: 'Run CTS on partner pool',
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
    presets: [],
    ...overrides,
  };
}

function makeResult(
  overrides: Partial<ILaunchPresetResult> = {}
): ILaunchPresetResult {
  return {
    presetId: 'p-cts',
    buildLinks: [],
    cliPreview: 'satlab run -pool=pool-a',
    resolvedTestBuild: '',
    resolvedTestBuildName: '',
    ...overrides,
  };
}

/** Protected component members exercised directly by these tests. */
interface IDialogInternals {
  readonly selectedPool: WritableSignal<string>;
  readonly selectedDut: WritableSignal<string>;
  readonly selectedDuts: WritableSignal<string[]>;
  readonly osBuild: WritableSignal<string>;
  readonly testBuild: WritableSignal<string>;
  readonly confirmSupplemental: WritableSignal<boolean>;
  readonly requiresSupplementalConfirm: WritableSignal<boolean>;
  readonly isSubmitting: WritableSignal<boolean>;
  readonly errorMessage: WritableSignal<string>;
  readonly result: WritableSignal<ILaunchPresetResult | null>;
  readonly labqualRows: WritableSignal<readonly IDutLaunchProgress[]>;
  readonly poolOptions: Signal<readonly string[]>;
  readonly isOsBuildOverridden: Signal<boolean>;
  readonly canSubmit: Signal<boolean>;
  readonly availableDuts: readonly IDut[];
  readonly dutsLoading: boolean;
  readonly dutsError: string | null;
  readonly isLabqual: boolean;
  readonly isSingleDut: boolean;
  readonly needsPool: boolean;
  readonly showOsBuildInput: boolean;
  readonly osBuildRequired: boolean;
  readonly showTestBuildInput: boolean;
  readonly testBuildRequired: Signal<boolean>;
  submit(): void;
  retryLabqualDut(dutHostname: string): void;
  resetOsBuild(): void;
  onSingleDutChange(hostname: string): void;
  onManualLabqualDutsChange(value: string): void;
  poolOptionLabel(pool: string): string;
  dutOptionLabel(dut: IDut): string;
}

describe('LaunchPresetDialogComponent', () => {
  let dashboardSpy: jasmine.SpyObj<PresetsDashboardService>;
  let suggestionsSpy: jasmine.SpyObj<PresetBuildSuggestionsService>;
  let firmwareSuggestionsSpy: jasmine.SpyObj<PresetFirmwareSuggestionsService>;
  let clipboardSpy: jasmine.SpyObj<Clipboard>;
  let dialogRefStub: {disableClose: boolean; close: jasmine.Spy};

  function createDialogSync(
    data: Partial<ILaunchPresetDialogData> = {},
    options: {
      withDialogRef?: boolean;
      configureSuggestions?: (
        spy: jasmine.SpyObj<PresetBuildSuggestionsService>
      ) => void;
      configureFirmwareSuggestions?: (
        spy: jasmine.SpyObj<PresetFirmwareSuggestionsService>
      ) => void;
    } = {}
  ): ComponentFixture<LaunchPresetDialogComponent> {
    dashboardSpy = jasmine.createSpyObj<PresetsDashboardService>(
      'PresetsDashboardService',
      ['launchPreset', 'launchPresetSequentially']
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
    suggestionsSpy.listTestTargets.and.returnValue(of([]));
    suggestionsSpy.listBuilds.and.returnValue(of([]));
    suggestionsSpy.resolvePresetTestBuilds.and.returnValue(of([]));
    suggestionsSpy.listDrive.and.returnValue(of([]));
    options.configureSuggestions?.(suggestionsSpy);
    firmwareSuggestionsSpy =
      jasmine.createSpyObj<PresetFirmwareSuggestionsService>(
        'PresetFirmwareSuggestionsService',
        ['listFirmwareMilestones', 'listFirmwareVersions']
      );
    firmwareSuggestionsSpy.listFirmwareMilestones.and.returnValue(of([]));
    firmwareSuggestionsSpy.listFirmwareVersions.and.returnValue(of([]));
    options.configureFirmwareSuggestions?.(firmwareSuggestionsSpy);
    clipboardSpy = jasmine.createSpyObj<Clipboard>('Clipboard', ['copy']);
    dialogRefStub = {
      disableClose: false,
      close: jasmine.createSpy('close'),
    };
    const fullData: ILaunchPresetDialogData = {
      assignment: makeAssignment(),
      preset: makePreset(),
      availablePools: [],
      availableDuts: [],
      ...data,
    };

    TestBed.configureTestingModule({
      imports: [LaunchPresetDialogComponent, NoopAnimationsModule],
      providers: [
        provideRouter([]),
        {provide: MAT_DIALOG_DATA, useValue: fullData},
        {provide: PresetsDashboardService, useValue: dashboardSpy},
        {provide: PresetBuildSuggestionsService, useValue: suggestionsSpy},
        {
          provide: PresetFirmwareSuggestionsService,
          useValue: firmwareSuggestionsSpy,
        },
        {
          provide: SchedukeBuildLinkService,
          useValue: createHermeticBuildLinkResolver(),
        },
        {provide: Clipboard, useValue: clipboardSpy},
        ...(options.withDialogRef === false
          ? []
          : [{provide: MatDialogRef, useValue: dialogRefStub}]),
      ],
    });

    const fixture = TestBed.createComponent(LaunchPresetDialogComponent);
    fixture.detectChanges();
    return fixture;
  }

  /**
   * Creates the dialog and waits for template-driven form controls to
   * register, so typed input and select changes propagate to the component.
   */
  async function createDialog(
    data: Partial<ILaunchPresetDialogData> = {},
    options: {
      withDialogRef?: boolean;
      configureSuggestions?: (
        spy: jasmine.SpyObj<PresetBuildSuggestionsService>
      ) => void;
      configureFirmwareSuggestions?: (
        spy: jasmine.SpyObj<PresetFirmwareSuggestionsService>
      ) => void;
    } = {}
  ): Promise<ComponentFixture<LaunchPresetDialogComponent>> {
    const fixture = createDialogSync(data, options);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  function internals(
    fixture: ComponentFixture<LaunchPresetDialogComponent>
  ): IDialogInternals {
    return fixture.componentInstance as unknown as IDialogInternals;
  }

  function query<T extends HTMLElement = HTMLElement>(
    fixture: ComponentFixture<LaunchPresetDialogComponent>,
    testId: string
  ): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(
      `[data-testid="${testId}"]`
    );
  }

  function text(
    fixture: ComponentFixture<LaunchPresetDialogComponent>
  ): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  /** Visible text of an element without icon ligatures, whitespace-normalized. */
  function visibleText(el: Element | null | undefined): string | undefined {
    if (!el) {
      return undefined;
    }
    const clone = el.cloneNode(true) as Element;
    clone.querySelectorAll('mat-icon').forEach(icon => icon.remove());
    return (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  /** Visible texts of every element matching `selector` in the dialog. */
  function textsOf(
    fixture: ComponentFixture<LaunchPresetDialogComponent>,
    selector: string
  ): string[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(selector)
    ).map(el => visibleText(el) ?? '');
  }

  function detailsToggle(
    fixture: ComponentFixture<LaunchPresetDialogComponent>
  ): HTMLButtonElement {
    return query<HTMLButtonElement>(fixture, 'technical-details-toggle')!;
  }

  /** Expands Technical details when collapsed; returns its [label, value] rows. */
  function detailRows(
    fixture: ComponentFixture<LaunchPresetDialogComponent>
  ): Array<[string, string]> {
    if (detailsToggle(fixture).getAttribute('aria-expanded') !== 'true') {
      detailsToggle(fixture).click();
      fixture.detectChanges();
    }
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid="technical-details-row"]'
      )
    ).map(row => [
      row.querySelector('dt')?.textContent ?? '',
      row.querySelector('dd')?.textContent ?? '',
    ]);
  }

  /**
   * Everything the partner can read or follow outside Technical details:
   * markup of the dialog (text, titles, hrefs and every other attribute) with
   * the Technical details element removed.
   */
  function bodyMarkup(
    fixture: ComponentFixture<LaunchPresetDialogComponent>
  ): string {
    const clone = (fixture.nativeElement as HTMLElement).cloneNode(
      true
    ) as HTMLElement;
    clone.querySelectorAll('app-technical-details').forEach(el => el.remove());
    return clone.innerHTML;
  }

  /** Visible text of the dialog outside Technical details, lower-cased. */
  function bodyText(
    fixture: ComponentFixture<LaunchPresetDialogComponent>
  ): string {
    const clone = (fixture.nativeElement as HTMLElement).cloneNode(
      true
    ) as HTMLElement;
    clone.querySelectorAll('app-technical-details').forEach(el => el.remove());
    return (clone.textContent ?? '').toLowerCase();
  }

  /** Asserts the body sits in `.dialog-main`, followed only by the details. */
  function expectBodyInDialogMain(
    fixture: ComponentFixture<LaunchPresetDialogComponent>,
    bodyTestIds: readonly string[]
  ): void {
    const content = (fixture.nativeElement as HTMLElement).querySelector(
      'mat-dialog-content'
    )!;
    const children = Array.from(content.children);
    expect(children.map(child => child.tagName.toLowerCase())).toEqual([
      'div',
      'app-technical-details',
    ]);
    const main = children[0];
    expect(main.classList).toContain('dialog-main');
    expect(main.querySelector('app-technical-details')).toBeNull();
    for (const testId of bodyTestIds) {
      const el = query(fixture, testId);
      expect(el).withContext(testId).not.toBeNull();
      expect(main.contains(el)).withContext(testId).toBeTrue();
    }
  }

  function rowActionBtn(
    fixture: ComponentFixture<LaunchPresetDialogComponent>
  ): HTMLButtonElement {
    return query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!;
  }

  function rowEls(
    fixture: ComponentFixture<LaunchPresetDialogComponent>
  ): HTMLElement[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
        '[data-testid="labqual-dut-row"]'
      )
    );
  }

  /** Asserts a LabQual row reads as waiting for the extra-run confirmation. */
  function expectUnconfirmedRow(row: HTMLElement, dutHostname: string): void {
    const within = (testId: string): HTMLElement | null =>
      row.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    expect(visibleText(within('labqual-row-hostname'))).toBe(dutHostname);
    expect(visibleText(within('labqual-row-state'))).toBe('Needs confirmation');
    expect(row.querySelector('mat-icon.state-icon')?.textContent?.trim()).toBe(
      'schedule'
    );
    expect(row.classList).not.toContain('dut-row-failed');
    const note = within('labqual-row-error');
    expect(visibleText(note)).toBe(EXTRA_RUN_NOTE);
    expect(note?.classList).toContain('row-note');
    expect(note?.classList).not.toContain('row-error');
    const launchBtn = within('labqual-retry-btn');
    expect(visibleText(launchBtn)).toBe('Launch');
    expect(launchBtn?.getAttribute('aria-label')).toBe(
      `Launch on ${dutHostname}`
    );
  }

  /** Asserts a LabQual row reads as an ordinary failure with `error`. */
  function expectFailedRow(
    row: HTMLElement,
    dutHostname: string,
    error: string
  ): void {
    const within = (testId: string): HTMLElement | null =>
      row.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    expect(visibleText(within('labqual-row-hostname'))).toBe(dutHostname);
    expect(visibleText(within('labqual-row-state'))).toBe('Failed');
    expect(row.querySelector('mat-icon.state-icon')?.textContent?.trim()).toBe(
      'error_outline'
    );
    expect(row.classList).toContain('dut-row-failed');
    const errorEl = within('labqual-row-error');
    expect(visibleText(errorEl)).toBe(error);
    expect(errorEl?.classList).toContain('row-error');
    expect(errorEl?.classList).not.toContain('row-note');
    const retry = within('labqual-retry-btn');
    expect(visibleText(retry)).toBe('Retry');
    expect(retry?.getAttribute('aria-label')).toBe(`Retry ${dutHostname}`);
  }

  function tickSupplemental(
    fixture: ComponentFixture<LaunchPresetDialogComponent>
  ): void {
    query(fixture, 'supplemental-checkbox')!
      .querySelector<HTMLInputElement>('input')!
      .click();
    fixture.detectChanges();
  }

  /**
   * Makes the sequential launch fail on every DUT with `err`, like the real
   * service: a row is built by `toFailedDutProgress` with the confirmation
   * flag of the request, and an unconfirmed extra run stops the sequence.
   */
  function failSequentialLaunchesWith(err: unknown): void {
    dashboardSpy.launchPresetSequentially.and.callFake((params, duts) => {
      const rows: IDutLaunchProgress[] = duts.map(dutHostname => ({
        dutHostname,
        state: 'pending',
      }));
      for (let i = 0; i < rows.length; i++) {
        rows[i] = toFailedDutProgress(
          rows[i].dutHostname,
          err,
          Boolean(params.confirmSupplemental)
        );
        if (rows[i].supplementalRequired) {
          break;
        }
      }
      return of(rows);
    });
  }

  /** Asserts Technical details is collapsed and closes the dialog body. */
  function expectDetailsCollapsedAndLast(
    fixture: ComponentFixture<LaunchPresetDialogComponent>
  ): void {
    const content = (fixture.nativeElement as HTMLElement).querySelector(
      'mat-dialog-content'
    );
    const last = content?.lastElementChild;
    expect(last?.tagName.toLowerCase()).toBe('app-technical-details');
    expect(last?.previousElementSibling?.classList).toContain('dialog-main');
    expect(content?.children.length).toBe(2);
    expect(last?.contains(detailsToggle(fixture))).toBeTrue();
    expect(visibleText(detailsToggle(fixture))).toBe('Technical details');
    expect(detailsToggle(fixture).getAttribute('aria-expanded')).toBe('false');
    expect(query(fixture, 'technical-details-panel')).toBeNull();
    expect(query(fixture, 'technical-details-row')).toBeNull();
  }

  function osBuildField(
    fixture: ComponentFixture<LaunchPresetDialogComponent>
  ): BuildAutocompleteFieldComponent {
    return fixture.debugElement.query(By.css('[data-testid="os-build-field"]'))
      .componentInstance as BuildAutocompleteFieldComponent;
  }

  function submitBtn(
    fixture: ComponentFixture<LaunchPresetDialogComponent>
  ): HTMLButtonElement {
    return query<HTMLButtonElement>(fixture, 'submit-launch-btn')!;
  }

  function typeInto(
    fixture: ComponentFixture<LaunchPresetDialogComponent>,
    testId: string,
    value: string
  ): void {
    const input = query<HTMLInputElement>(fixture, testId);
    expect(input).withContext(`input ${testId}`).not.toBeNull();
    input!.value = value;
    input!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  /** Opens a mat-select and returns its rendered options. */
  function openSelect(
    fixture: ComponentFixture<LaunchPresetDialogComponent>,
    testId: string
  ): HTMLElement[] {
    const select = query(fixture, testId);
    expect(select).withContext(`select ${testId}`).not.toBeNull();
    select!.querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
    fixture.detectChanges();
    const panelId = select!.getAttribute('aria-controls');
    const panel = panelId ? document.getElementById(panelId) : null;
    return Array.from(
      (panel ?? document).querySelectorAll<HTMLElement>('mat-option')
    );
  }

  function optionTexts(options: HTMLElement[]): string[] {
    return options.map(o => (o.textContent ?? '').trim());
  }

  function chooseOption(
    fixture: ComponentFixture<LaunchPresetDialogComponent>,
    testId: string,
    label: string
  ): void {
    const option = openSelect(fixture, testId).find(o =>
      (o.textContent ?? '').trim().startsWith(label)
    );
    expect(option).withContext(`option ${label}`).toBeDefined();
    option!.click();
    fixture.detectChanges();
  }

  describe('SINGLE_DUT presets', () => {
    const singleDutPreset = makePreset({
      tab: 'TEST',
      singleDut: true,
      requiresOsBuild: false,
      testBuild: 'NONE',
    });

    it('sends both the auto-selected DUT and its pool on submit', async () => {
      const fixture = await createDialog({
        preset: singleDutPreset,
        availablePools: ['pool-a', 'pool-b'],
        availableDuts: [makeDut('dut-1', 'READY', ['pool-a'])],
      });
      const api = internals(fixture);
      expect(api.isSingleDut).toBeTrue();
      expect(api.selectedDut()).toBe('dut-1');
      expect(api.selectedPool()).toBe('pool-a');
      expect(text(fixture)).not.toContain('1 DUT');
      expect(
        query(fixture, 'dialog-subtitle')
          ?.textContent?.replace(/\s+/g, ' ')
          .trim()
      ).toBe('DVT Checklist\u00b7brya / vell');
      expect(query(fixture, 'dut-readiness-warning')).toBeNull();
      expect(text(fixture)).toContain('Pool of the selected DUT');
      expect(textsOf(fixture, 'mat-hint')).toEqual([
        'Select one DUT to run this preset on.',
        'Pool of the selected DUT',
      ]);
      expect(submitBtn(fixture).disabled).toBeFalse();

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(dashboardSpy.launchPreset).toHaveBeenCalledOnceWith({
        assignmentId: 'a-1',
        presetId: 'p-cts',
        osBuild: '',
        dutHostname: 'dut-1',
        testBuild: '',
        pool: 'pool-a',
        confirmSupplemental: false,
      });
      expect(query(fixture, 'launch-success')).not.toBeNull();
    });

    it('keeps the pool in sync as the selected DUT changes', async () => {
      const fixture = await createDialog({
        preset: singleDutPreset,
        availablePools: ['pool-a', 'pool-b', 'pool-c', 'pool-d'],
        availableDuts: [
          makeDut('dut-1', 'READY', ['pool-a']),
          makeDut('dut-2', 'READY', ['pool-b']),
          makeDut('dut-3', 'READY', ['pool-c', 'pool-b']),
          makeDut('dut-4', 'READY', ['pool-d', 'pool-c']),
        ],
      });
      const api = internals(fixture);
      expect(api.selectedDut()).toBe('');
      expect(api.selectedPool()).toBe('');
      expect(query(fixture, 'pool-input')).toBeNull();
      expect(query(fixture, 'pool-select')?.getAttribute('aria-disabled')).toBe(
        'true'
      );
      expect(text(fixture)).toContain('Select a DUT first');
      expect(textsOf(fixture, 'mat-hint')).toEqual([
        'Select one DUT to run this preset on.',
        'Select a DUT above to see its pools.',
      ]);
      expect(submitBtn(fixture).disabled).toBeTrue();

      // Selecting a DUT with a single pool auto-populates it.
      chooseOption(fixture, 'single-dut-select', 'dut-2');
      expect(api.selectedDut()).toBe('dut-2');
      expect(api.selectedPool()).toBe('pool-b');

      // A DUT with multiple pools offers them and keeps a still-valid pool.
      api.onSingleDutChange('dut-3');
      fixture.detectChanges();
      expect(api.poolOptions()).toEqual(['pool-b', 'pool-c']);
      expect(api.selectedPool()).toBe('pool-b');
      expect(optionTexts(openSelect(fixture, 'pool-select'))).toEqual([
        'pool-b (2/2 ready)',
        'pool-c (2/2 ready)',
      ]);

      // Switching to a DUT outside the current pool clears it, no auto-pick.
      api.onSingleDutChange('dut-4');
      fixture.detectChanges();
      expect(api.poolOptions()).toEqual(['pool-c', 'pool-d']);
      expect(api.selectedPool()).toBe('');
      expect(submitBtn(fixture).disabled).toBeTrue();

      // Switching back to a single-pool DUT auto-selects that pool.
      api.onSingleDutChange('dut-1');
      fixture.detectChanges();
      expect(api.selectedPool()).toBe('pool-a');
      expect(submitBtn(fixture).disabled).toBeFalse();
    });

    it('does not auto-select a pool for a DUT with multiple pools', async () => {
      const fixture = await createDialog({
        preset: singleDutPreset,
        availablePools: [],
        availableDuts: [makeDut('dut-1', 'READY', ['pool-b', 'pool-a'])],
      });
      const api = internals(fixture);
      expect(api.selectedDut()).toBe('dut-1');
      expect(api.selectedPool()).toBe('');
      expect(query(fixture, 'pool-select')).not.toBeNull();
      expect(query(fixture, 'pool-input')).toBeNull();
      expect(optionTexts(openSelect(fixture, 'pool-select'))).toEqual([
        'pool-a (1/1 ready)',
        'pool-b (1/1 ready)',
      ]);
      expect(submitBtn(fixture).disabled).toBeTrue();
    });

    it('falls back to a manual pool input for a DUT without pools', async () => {
      const fixture = await createDialog({
        preset: singleDutPreset,
        availablePools: ['pool-a'],
        availableDuts: [makeDut('dut-1', 'READY', [])],
      });
      const api = internals(fixture);
      expect(api.selectedDut()).toBe('dut-1');
      expect(api.selectedPool()).toBe('');
      expect(query(fixture, 'pool-select')).toBeNull();
      expect(textsOf(fixture, 'mat-hint')).toEqual([
        'Select one DUT to run this preset on.',
        'Enter the pool the selected DUT belongs to.',
      ]);
      expect(submitBtn(fixture).disabled).toBeTrue();

      typeInto(fixture, 'pool-input', '  manual-pool ');
      expect(submitBtn(fixture).disabled).toBeFalse();

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({
          dutHostname: 'dut-1',
          pool: 'manual-pool',
        })
      );
    });

    it('clears a previously selected pool when switching to a pool-less DUT', async () => {
      const fixture = await createDialog({
        preset: singleDutPreset,
        availablePools: ['pool-a'],
        availableDuts: [
          makeDut('dut-a', 'READY', ['pool-a']),
          makeDut('dut-b', 'READY', []),
        ],
      });
      const api = internals(fixture);
      api.onSingleDutChange('dut-a');
      fixture.detectChanges();
      expect(api.selectedPool()).toBe('pool-a');
      expect(submitBtn(fixture).disabled).toBeFalse();

      api.onSingleDutChange('dut-b');
      fixture.detectChanges();
      expect(api.selectedPool()).toBe('');
      expect(query(fixture, 'pool-input')).not.toBeNull();
      expect(submitBtn(fixture).disabled).toBeTrue();
    });

    it('accepts a manually typed DUT hostname and pool when no DUTs are known', async () => {
      const fixture = await createDialog({
        preset: singleDutPreset,
        availablePools: ['pool-a'],
        availableDuts: [],
      });
      expect(query(fixture, 'single-dut-select')).toBeNull();
      expect(query(fixture, 'single-dut-input')).not.toBeNull();
      expect(textsOf(fixture, 'mat-hint')).toEqual([
        'No brya / vell DUTs found. Enter a DUT hostname or check Manage DUTs.',
        'Enter the pool the selected DUT belongs to.',
      ]);
      expect(submitBtn(fixture).disabled).toBeTrue();

      typeInto(fixture, 'single-dut-input', ' dut-x ');
      expect(internals(fixture).poolOptions()).toEqual([]);
      expect(submitBtn(fixture).disabled).toBeTrue();
      typeInto(fixture, 'pool-input', 'pool-z');
      expect(submitBtn(fixture).disabled).toBeFalse();

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({dutHostname: 'dut-x', pool: 'pool-z'})
      );
    });

    it('keeps a typed pool when the manual DUT hostname is edited afterwards', async () => {
      const fixture = await createDialog({
        preset: singleDutPreset,
        availablePools: ['pool-a'],
        availableDuts: [],
      });
      typeInto(fixture, 'pool-input', 'pool-z');
      typeInto(fixture, 'single-dut-input', 'dut-x');
      expect(submitBtn(fixture).disabled).toBeFalse();

      typeInto(fixture, 'single-dut-input', 'dut-y');
      expect(internals(fixture).selectedPool()).toBe('pool-z');
      expect(submitBtn(fixture).disabled).toBeFalse();

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({dutHostname: 'dut-y', pool: 'pool-z'})
      );
    });

    it('shows a DUT-list-unavailable hint for manual DUT entry when DUTs failed', async () => {
      const fixture = await createDialog({
        preset: singleDutPreset,
        availableDuts: [],
        dutsError: 'Failed to load DUTs.',
      });
      expect(query(fixture, 'single-dut-input')).not.toBeNull();
      expect(text(fixture)).toContain(
        'DUT list unavailable. Enter the DUT hostname.'
      );
    });

    it('omits the status suffix from DUT option labels when status is empty', async () => {
      const fixture = await createDialog({
        preset: singleDutPreset,
        availableDuts: [makeDut('dut-1', ''), makeDut('dut-2', 'READY')],
      });
      const labels = optionTexts(openSelect(fixture, 'single-dut-select'));
      expect(labels).toEqual(['dut-2 (Ready)', 'dut-1']);
      expect(labels[1]).not.toContain('(');
    });

    it('sorts ready DUTs ahead of non-ready DUTs', async () => {
      const fixture = await createDialog({
        preset: makePreset({tab: 'AVL', singleDut: true}),
        availableDuts: [
          makeDut('dut-a', 'NEEDS_REPAIR'),
          makeDut('dut-z', 'READY'),
          makeDut('dut-b', 'READY'),
        ],
      });
      expect(internals(fixture).availableDuts.map(d => d.hostname)).toEqual([
        'dut-b',
        'dut-z',
        'dut-a',
      ]);
    });
  });

  describe('POOL presets', () => {
    it('does not auto-select when multiple pools are available', async () => {
      const fixture = await createDialog({
        availablePools: ['pool-a', 'pool-b'],
        availableDuts: [
          makeDut('dut-1', 'READY', ['pool-a']),
          makeDut('dut-2', 'NEEDS_REPAIR', ['pool-a']),
        ],
      });
      const api = internals(fixture);
      expect(api.isSingleDut).toBeFalse();
      expect(api.needsPool).toBeTrue();
      expect(api.poolOptions()).toEqual(['pool-a', 'pool-b']);
      expect(api.selectedPool()).toBe('');
      expect(submitBtn(fixture).disabled).toBeTrue();
      expect(text(fixture)).toContain('Target pool with brya');
      expect(optionTexts(openSelect(fixture, 'pool-select'))).toEqual([
        'pool-a (1/2 ready)',
        'pool-b',
      ]);
    });

    it('auto-selects the only available pool', async () => {
      const fixture = await createDialog({availablePools: ['pool-only']});
      expect(internals(fixture).selectedPool()).toBe('pool-only');
      expect(submitBtn(fixture).disabled).toBeFalse();
      // A pool without any known DUT gives no readiness verdict.
      expect(query(fixture, 'dut-readiness-warning')).toBeNull();
    });

    it('falls back to a manual pool input when no pools are known', async () => {
      const fixture = await createDialog({availablePools: []});
      expect(query(fixture, 'pool-select')).toBeNull();
      expect(textsOf(fixture, 'mat-hint')).toContain(
        'No pools found for brya / vell. Enter a pool name or check Manage DUTs.'
      );
      expect(submitBtn(fixture).disabled).toBeTrue();

      typeInto(fixture, 'pool-input', ' typed-pool ');
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({pool: 'typed-pool', dutHostname: ''})
      );
    });

    it('shows a pool-list-unavailable hint for manual pool entry when DUTs failed or are loading', async () => {
      for (const state of [
        {dutsError: 'Failed to load DUTs.'},
        {dutsLoading: true},
      ]) {
        TestBed.resetTestingModule();
        const fixture = await createDialog({availablePools: [], ...state});
        expect(query(fixture, 'pool-select')).toBeNull();
        expect(query(fixture, 'pool-input')).not.toBeNull();
        expect(text(fixture)).toContain(
          'Pool list unavailable. Enter the pool name.'
        );
        expect(text(fixture)).not.toContain('No pools found');
      }
    });

    it('does not call the RPC when submit() runs while canSubmit is false', async () => {
      const fixture = await createDialog({availablePools: []});
      const api = internals(fixture);
      expect(api.canSubmit()).toBeFalse();
      api.submit();
      expect(dashboardSpy.launchPreset).not.toHaveBeenCalled();
      expect(api.isSubmitting()).toBeFalse();
    });
  });

  describe('OS build', () => {
    it('hides the OS build input for skip-provisioning presets and sends no build', async () => {
      const fixture = await createDialog({
        preset: makePreset({requiresOsBuild: false, testBuild: 'NONE'}),
        availablePools: ['pool-a'],
      });
      const api = internals(fixture);
      expect(api.showOsBuildInput).toBeFalse();
      expect(api.osBuildRequired).toBeFalse();
      expect(api.osBuild()).toBe('');
      expect(api.isOsBuildOverridden()).toBeFalse();
      expect(query(fixture, 'os-build-input')).toBeNull();
      expect(query(fixture, 'test-build-input')).toBeNull();
      expect(visibleText(query(fixture, 'skip-provision-note'))).toBe(
        'Uses the OS already on the DUT (no OS build is installed).'
      );
      expect(api.canSubmit()).toBeTrue();

      // Even a stray OS build value is not sent when the field is hidden.
      api.osBuild.set('999');
      expect(api.isOsBuildOverridden()).toBeFalse();
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({osBuild: '', testBuild: '', pool: 'pool-a'})
      );
    });

    it('requires an OS build when the preset provisions an OS', fakeAsync(() => {
      const fixture = createDialogSync({
        assignment: makeAssignment({osBuild: ''}),
        preset: makePreset({requiresOsBuild: true}),
        availablePools: ['pool-a'],
      });
      const api = internals(fixture);
      expect(api.osBuildRequired).toBeTrue();
      const input = query<HTMLInputElement>(fixture, 'os-build-input')!;
      expect(input.required).toBeTrue();
      expect(visibleText(query(fixture, 'os-build-hint'))).toBe(
        'Required. Enter the Android Desktop OS build ID.'
      );
      expect(submitBtn(fixture).disabled).toBeTrue();

      typeInto(fixture, 'os-build-input', '   ');
      expect(submitBtn(fixture).disabled).toBeTrue();
      typeInto(fixture, 'os-build-input', '15209999');
      expect(submitBtn(fixture).disabled).toBeTrue();
      tick(TEST_BUILD_DEBOUNCE_MS);
      fixture.detectChanges();
      expect(submitBtn(fixture).disabled).toBeFalse();
      // No cycle build means nothing to override.
      expect(query(fixture, 'os-build-override-cue')).toBeNull();
    }));

    it('shows the assigned build hint for non-LabQual presets', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      expect(visibleText(query(fixture, 'os-build-hint'))).toBe(
        'Assigned build 15200215. Edit to use a different build.'
      );
      expect(text(fixture)).not.toContain('cycle');
    });

    it('sends an explicit trimmed OS build even when equal to the cycle build', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      typeInto(fixture, 'os-build-input', '  15200215  ');
      expect(query(fixture, 'os-build-override-cue')).toBeNull();

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({osBuild: '15200215'})
      );
    });

    it('prefills a trimmed cycle build without an override cue', async () => {
      const fixture = await createDialog({
        assignment: makeAssignment({osBuild: ' 123 '}),
        availablePools: ['pool-a'],
      });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(internals(fixture).osBuild()).toBe('123');
      expect(internals(fixture).isOsBuildOverridden()).toBeFalse();
      expect(query<HTMLInputElement>(fixture, 'os-build-input')?.value).toBe(
        '123'
      );
      expect(query(fixture, 'os-build-override-cue')).toBeNull();
    });

    it('shows an override cue and resets to the cycle build on Reset', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      expect(query(fixture, 'os-build-override-cue')).toBeNull();

      typeInto(fixture, 'os-build-input', '15200999');
      expect(query(fixture, 'os-build-override-cue')?.textContent).toContain(
        'Overrides assigned build 15200215'
      );

      const quietFocus = spyOn(
        osBuildField(fixture),
        'focusInputQuietly'
      ).and.callThrough();
      const resetBtn = query<HTMLButtonElement>(fixture, 'os-build-reset-btn')!;
      resetBtn.focus();
      resetBtn.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(query(fixture, 'os-build-override-cue')).toBeNull();
      expect(internals(fixture).osBuild()).toBe('15200215');
      const osInput = query<HTMLInputElement>(fixture, 'os-build-input');
      expect(osInput?.value).toBe('15200215');
      expect(document.activeElement).toBe(osInput);
      expect(quietFocus).toHaveBeenCalledOnceWith();
    });

    it('treats a missing cycle build as empty when prefilling and resetting', async () => {
      const fixture = await createDialog({
        assignment: makeAssignment({osBuild: null as unknown as string}),
        preset: makePreset({tab: 'LABQUAL', testBuild: 'NONE'}),
        availableDuts: [makeDut('dut-1')],
      });
      const api = internals(fixture);
      expect(api.osBuild()).toBe('');
      api.osBuild.set('777');
      api.resetOsBuild();
      expect(api.osBuild()).toBe('');
    });

    it('resets the OS build without an input to focus when the preset has no OS build field', async () => {
      const fixture = await createDialog({
        preset: makePreset({requiresOsBuild: false, testBuild: 'NONE'}),
        availablePools: ['pool-a'],
      });
      const api = internals(fixture);
      expect(query(fixture, 'os-build-input')).toBeNull();
      api.osBuild.set('777');
      expect(() => api.resetOsBuild()).not.toThrow();
      expect(api.osBuild()).toBe('15200215');
    });
  });

  describe('test build', () => {
    it('sends a trimmed OPTIONAL test build', async () => {
      const fixture = await createDialog({
        preset: makePreset({testBuild: 'OPTIONAL'}),
        availablePools: ['pool-a'],
      });
      const input = query<HTMLInputElement>(fixture, 'test-build-input')!;
      expect(input.required).toBeFalse();
      expect(
        visibleText(
          query(fixture, 'test-build-field')?.querySelector('mat-hint')
        )
      ).toBe('Optional. Leave blank to use the default test build.');
      expect(submitBtn(fixture).disabled).toBeFalse();

      typeInto(fixture, 'test-build-input', ' 99887766 ');
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({testBuild: '99887766'})
      );
    });

    it('resolves NONE presets but suppresses unconfirmed manual values', async () => {
      const fixture = await createDialog({
        preset: makePreset({testBuild: 'NONE'}),
        availablePools: ['pool-a'],
      });
      const api = internals(fixture);
      expect(api.showTestBuildInput).toBeTrue();
      expect(suggestionsSpy.resolvePresetTestBuilds).toHaveBeenCalledTimes(1);
      expect(query(fixture, 'test-build-input')).toBeNull();
      api.testBuild.set('stray');

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({testBuild: ''})
      );
    });

    it('enables an STS architecture picker for a static NONE preset', async () => {
      const fixture = await createDialog(
        {
          preset: makePreset({presetId: 'p-sts', testBuild: 'NONE'}),
          availablePools: ['pool-a'],
        },
        {
          configureSuggestions: spy => {
            spy.resolvePresetTestBuilds.and.returnValue(
              of([
                {
                  presetId: 'p-sts',
                  suite: 'sts',
                  required: true,
                  allowOverride: true,
                  warnings: [],
                  defaultBuild: {
                    source: 'PINNED_MULTI_ARCH',
                    buildId: '',
                    displayName: '',
                    device: '',
                    branch: '',
                  },
                  input: {
                    kind: 'drive_archive',
                    driveType: 'sts',
                    pinnedVariants: [
                      {
                        arch: 'arm',
                        testBuild: 'file-id',
                        testBuildName: 'arm.zip',
                      },
                    ],
                  },
                },
              ])
            );
          },
        }
      );
      expect(submitBtn(fixture).disabled).toBeTrue();
      query(fixture, 'pinned-variant-btn')!.click();
      fixture.detectChanges();
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({
          testBuild: 'file-id',
          testSource: 'drive_archive',
        })
      );
    });

    it('never forwards a stale build for a read-only resolution', async () => {
      const fixture = await createDialog(
        {
          preset: makePreset({testBuild: 'OPTIONAL'}),
          availablePools: ['pool-a'],
        },
        {
          configureSuggestions: spy => {
            spy.resolvePresetTestBuilds.and.returnValue(
              of([
                {
                  presetId: 'p-cts',
                  suite: 'cts',
                  required: false,
                  allowOverride: false,
                  warnings: [],
                  input: null,
                  defaultBuild: {
                    source: 'OS_BUILD',
                    buildId: '123',
                    displayName: '',
                    device: '',
                    branch: '',
                  },
                },
              ])
            );
          },
        }
      );
      expect(query(fixture, 'test-build-readonly')).not.toBeNull();
      internals(fixture).testBuild.set('stray');
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({testBuild: ''})
      );
    });

    for (const testBuild of ['NONE', 'OPTIONAL', 'REQUIRED'] as const) {
      it(`shows the first ${testBuild} lookup but only waits when required or edited`, fakeAsync(() => {
        const initial = new Subject<IPresetTestBuildResolution[]>();
        const refresh = new Subject<IPresetTestBuildResolution[]>();
        const fixture = createDialogSync(
          {preset: makePreset({testBuild}), availablePools: ['pool-a']},
          {
            configureSuggestions: spy =>
              spy.resolvePresetTestBuilds.and.returnValues(initial, refresh),
          }
        );
        expect(query(fixture, 'test-build-resolving')).not.toBeNull();
        if (testBuild === 'REQUIRED') {
          typeInto(fixture, 'test-build-input', '12345');
        }
        expect(submitBtn(fixture).disabled).toBe(testBuild === 'REQUIRED');
        typeInto(fixture, 'os-build-input', '15999999');
        expect(submitBtn(fixture).disabled).toBeTrue();
        tick(TEST_BUILD_DEBOUNCE_MS);
        fixture.detectChanges();
        expect(initial.observed).toBeFalse();
        expect(submitBtn(fixture).disabled).toBeTrue();
        refresh.next([]);
        refresh.complete();
        fixture.detectChanges();
        expect(query(fixture, 'test-build-resolving')).toBeNull();
        expect(submitBtn(fixture).disabled).toBeFalse();
      }));
    }

    it('blocks clicks and form submissions through OS debounce and resolution', fakeAsync(() => {
      const fixture = createDialogSync({
        availablePools: ['pool-a'],
        preset: makePreset({testBuild: 'OPTIONAL'}),
      });
      const pending = new Subject<IPresetTestBuildResolution[]>();
      suggestionsSpy.resolvePresetTestBuilds.and.returnValue(pending);
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      typeInto(fixture, 'os-build-input', '15999999');
      expect(submitBtn(fixture).disabled).toBeTrue();
      submitBtn(fixture).click();
      tick(TEST_BUILD_DEBOUNCE_MS);
      fixture.detectChanges();
      expect(pending.observed).toBeTrue();
      expect(submitBtn(fixture).disabled).toBeTrue();
      fixture.nativeElement
        .querySelector('form')
        .dispatchEvent(new Event('submit'));
      expect(dashboardSpy.launchPreset).not.toHaveBeenCalled();
      pending.error(new Error('unavailable'));
      fixture.detectChanges();
      expect(query(fixture, 'test-build-input')).not.toBeNull();
      expect(submitBtn(fixture).disabled).toBeFalse();
    }));

    it('rejects a stale manual ID when the edited OS requires a read-only build', fakeAsync(() => {
      const fixture = createDialogSync({
        availablePools: ['pool-a'],
        preset: makePreset({testBuild: 'OPTIONAL'}),
      });
      typeInto(fixture, 'test-build-input', '99887766');
      suggestionsSpy.resolvePresetTestBuilds.and.returnValue(
        of([
          {
            presetId: 'p-cts',
            suite: 'cts',
            required: true,
            allowOverride: false,
            input: null,
            warnings: [],
            defaultBuild: {
              source: 'NONE',
              buildId: '',
              displayName: '',
              device: '',
              branch: '',
            },
          },
        ])
      );
      typeInto(fixture, 'os-build-input', '15999999');
      tick(TEST_BUILD_DEBOUNCE_MS);
      fixture.detectChanges();
      expect(internals(fixture).testBuildRequired()).toBeTrue();
      expect(submitBtn(fixture).disabled).toBeTrue();
    }));

    it('enforces a REQUIRED test build', async () => {
      const fixture = await createDialog({
        preset: makePreset({testBuild: 'REQUIRED', requiresOsBuild: false}),
        availablePools: ['pool-a'],
      });
      expect(internals(fixture).testBuildRequired()).toBeTrue();
      expect(
        query<HTMLInputElement>(fixture, 'test-build-input')?.required
      ).toBe(true);
      expect(
        visibleText(
          query(fixture, 'test-build-field')?.querySelector('mat-hint')
        )
      ).toBe('Required. Select or enter a test build ID.');
      expect(query(fixture, 'os-build-input')).toBeNull();
      expect(visibleText(query(fixture, 'skip-provision-note'))).toBe(
        'Uses the OS already on the DUT (no OS build is installed).'
      );
      expect(submitBtn(fixture).disabled).toBeTrue();

      typeInto(fixture, 'test-build-input', '  ');
      expect(submitBtn(fixture).disabled).toBeTrue();
      typeInto(fixture, 'test-build-input', '99887766');
      expect(submitBtn(fixture).disabled).toBeFalse();
    });
  });

  describe('LabQual presets', () => {
    const labqualPreset = makePreset({tab: 'LABQUAL', testBuild: 'NONE'});

    it('auto-selects a sole DUT and allows an empty optional OS build', async () => {
      const fixture = await createDialog({
        assignment: makeAssignment({osBuild: ''}),
        preset: labqualPreset,
        availablePools: ['pool-a'],
        availableDuts: [makeDut('dut-labqual-1')],
      });
      const api = internals(fixture);
      expect(api.isLabqual).toBeTrue();
      expect(api.isSingleDut).toBeFalse();
      expect(api.needsPool).toBeFalse();
      expect(api.selectedDuts()).toEqual(['dut-labqual-1']);
      expect(query(fixture, 'dut-readiness-warning')).toBeNull();
      expect(query(fixture, 'pool-select')).toBeNull();
      expect(query(fixture, 'pool-input')).toBeNull();
      expect(visibleText(query(fixture, 'os-build-hint'))).toBe(
        'Optional. Leave blank to use the Satlab stable OS version.'
      );
      expect(query<HTMLInputElement>(fixture, 'os-build-input')?.required).toBe(
        false
      );
      expect(submitBtn(fixture).disabled).toBeFalse();

      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([
          {
            dutHostname: 'dut-labqual-1',
            state: 'launched',
            result: makeResult(),
          },
        ])
      );
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPresetSequentially).toHaveBeenCalledWith(
        jasmine.objectContaining({
          dutHostname: '',
          pool: '',
          osBuild: '',
        }),
        ['dut-labqual-1']
      );
    });

    it('shows the OS build as optional regardless of requiresOsBuild', async () => {
      for (const requiresOsBuild of [true, false]) {
        TestBed.resetTestingModule();
        const fixture = await createDialog({
          assignment: makeAssignment({osBuild: ''}),
          preset: makePreset({
            tab: 'LABQUAL',
            testBuild: 'NONE',
            requiresOsBuild,
          }),
          availableDuts: [makeDut('dut-1')],
        });
        const api = internals(fixture);
        expect(api.showOsBuildInput)
          .withContext(`${requiresOsBuild}`)
          .toBeTrue();
        expect(api.osBuildRequired)
          .withContext(`${requiresOsBuild}`)
          .toBeFalse();
        expect(query(fixture, 'os-build-input')).not.toBeNull();
        expect(query(fixture, 'skip-provision-note')).toBeNull();
        expect(api.canSubmit()).toBeTrue();
      }
    });

    it('shows the assigned OS build hint when assignment.osBuild is set', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-labqual-1')],
      });
      const hint = visibleText(query(fixture, 'os-build-hint')) ?? '';
      expect(hint).toBe(
        'Assigned build 15200215. Edit to use a different build.'
      );
      expect(hint).not.toContain('cycle');
      expect(hint).not.toContain('Satlab stable OS version');
    });

    it('uses a multi-select when DUTs are available', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-2'), makeDut('dut-1', 'FAILED')],
      });
      const api = internals(fixture);
      expect(query(fixture, 'labqual-duts-input')).toBeNull();
      expect(api.selectedDuts()).toEqual([]);
      expect(submitBtn(fixture).disabled).toBeTrue();

      const options = openSelect(fixture, 'labqual-duts-select');
      expect(optionTexts(options)).toEqual(['dut-2 (Ready)', 'dut-1 (Failed)']);
      options[0].click();
      options[1].click();
      fixture.detectChanges();
      expect(api.selectedDuts()).toEqual(['dut-2', 'dut-1']);
      expect(submitBtn(fixture).disabled).toBeFalse();

      const progress$ = new Subject<readonly IDutLaunchProgress[]>();
      dashboardSpy.launchPresetSequentially.and.returnValue(
        progress$.asObservable()
      );
      submitBtn(fixture).focus();
      submitBtn(fixture).click();
      fixture.detectChanges();
      // Focus moves to the heading at once before any emission while Launch is disabled.
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));
      progress$.next([
        {dutHostname: 'dut-2', state: 'launching'},
        {dutHostname: 'dut-1', state: 'pending'},
      ]);
      fixture.detectChanges();

      expect(dashboardSpy.launchPresetSequentially).toHaveBeenCalledWith(
        jasmine.objectContaining({dutHostname: '', pool: ''}),
        ['dut-2', 'dut-1']
      );
      expect(dialogRefStub.disableClose).toBeTrue();
      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'Launching CTS Core'
      );
      await Promise.resolve();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));

      progress$.next([
        {
          dutHostname: 'dut-2',
          state: 'launched',
          result: makeResult({
            buildLinks: ['https://ci.chromium.org/ui/b/8723419901'],
          }),
        },
        {dutHostname: 'dut-1', state: 'launching'},
      ]);
      fixture.detectChanges();
      expect(visibleText(query(fixture, 'labqual-progress'))).toBe(
        'Launched on 1 of 2 DUTs'
      );
      expect(query(fixture, 'labqual-failed-count')).toBeNull();
      // View Jobs stays hidden while sequential calls are still running.
      expect(query(fixture, 'result-view-jobs-link')).toBeNull();

      progress$.next([
        {
          dutHostname: 'dut-2',
          state: 'launched',
          result: makeResult({
            buildLinks: ['https://ci.chromium.org/ui/b/8723419901'],
          }),
        },
        {
          dutHostname: 'dut-1',
          state: 'launched',
          result: makeResult({
            buildLinks: ['https://ci.chromium.org/ui/b/8723419902'],
          }),
        },
      ]);
      progress$.complete();
      fixture.detectChanges();

      expect(dialogRefStub.disableClose).toBeFalse();
      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'CTS Core launched'
      );
      // Settled without failures: the title alone carries the count.
      expect(query(fixture, 'labqual-summary')).toBeNull();
      const viewJobs = query(fixture, 'result-view-jobs-link');
      expect(visibleText(viewJobs)).toBe('View Jobs');
      expect(viewJobs?.getAttribute('href')).toBe('/view_jobs');
    });

    it('supports retrying failed LabQual rows and guards concurrent retries', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1'), makeDut('dut-2')],
      });
      const api = internals(fixture);
      api.selectedDuts.set(['dut-1', 'dut-2']);
      fixture.detectChanges();

      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([
          {dutHostname: 'dut-1', state: 'launched', result: makeResult()},
          {dutHostname: 'dut-2', state: 'failed', error: 'DUT offline'},
        ])
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'Launched CTS Core on 1 of 2 DUTs'
      );
      expect(visibleText(query(fixture, 'labqual-failed-count'))).toBe(
        '1 failed'
      );
      expect(query(fixture, 'labqual-progress')).toBeNull();
      expect(visibleText(query(fixture, 'result-view-jobs-link'))).toBe(
        'View Jobs'
      );
      expect(
        query(fixture, 'labqual-retry-btn')?.getAttribute('aria-label')
      ).toBe('Retry dut-2');
      expect(query(fixture, 'labqual-row-error')?.textContent).toContain(
        'DUT offline'
      );

      const retry$ = new Subject<ILaunchPresetResult>();
      dashboardSpy.launchPreset.and.returnValue(retry$.asObservable());
      const retryBtn = query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!;
      retryBtn.focus();
      retryBtn.click();
      fixture.detectChanges();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));
      expect(dialogRefStub.disableClose).toBeTrue();
      // View Jobs is hidden again while the retry call runs.
      expect(query(fixture, 'result-view-jobs-link')).toBeNull();
      expect(visibleText(query(fixture, 'labqual-progress'))).toBe(
        'Launched on 1 of 2 DUTs'
      );
      expect(query(fixture, 'labqual-failed-count')).toBeNull();
      // Concurrent retry while busy is ignored.
      api.retryLabqualDut('dut-2');
      expect(dashboardSpy.launchPreset).toHaveBeenCalledTimes(1);
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({dutHostname: 'dut-2', pool: ''})
      );

      retry$.next(
        makeResult({buildLinks: ['https://ci.chromium.org/ui/b/8723419903']})
      );
      retry$.complete();
      fixture.detectChanges();
      await Promise.resolve();

      expect(dialogRefStub.disableClose).toBeFalse();
      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'CTS Core launched'
      );
      expect(query(fixture, 'labqual-summary')).toBeNull();
      expect(visibleText(query(fixture, 'result-view-jobs-link'))).toBe(
        'View Jobs'
      );
      expect(query(fixture, 'labqual-retry-btn')).toBeNull();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));
    });

    it('reports launch failed title when all LabQual DUTs fail and handles retry error', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1'), makeDut('dut-2')],
      });
      internals(fixture).selectedDuts.set(['dut-1', 'dut-2']);
      fixture.detectChanges();

      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([
          {dutHostname: 'dut-1', state: 'failed', error: 'err1'},
          {dutHostname: 'dut-2', state: 'failed', error: 'err2'},
        ])
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'CTS Core launch failed'
      );
      expect(visibleText(query(fixture, 'labqual-failed-count'))).toBe(
        '2 failed'
      );
      expect(query(fixture, 'result-view-jobs-link')).toBeNull();
      expectFailedRow(rowEls(fixture)[0], 'dut-1', 'err1');
      expectFailedRow(rowEls(fixture)[1], 'dut-2', 'err2');

      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => new Error('still offline'))
      );
      query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!.click();
      fixture.detectChanges();
      await Promise.resolve();

      // The pass-through summary is a sentence; the row stays a failure.
      expectFailedRow(rowEls(fixture)[0], 'dut-1', 'Still offline.');
      expectFailedRow(rowEls(fixture)[1], 'dut-2', 'err2');
      expect(visibleText(query(fixture, 'labqual-failed-count'))).toBe(
        '2 failed'
      );
      const retryBtn = query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!;
      expect(retryBtn.disabled).toBeFalse();
      expect(document.activeElement).toBe(retryBtn);
    });

    it('turns the row into a Launch prompt when a retry hits the first extra-run confirmation error', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1'), makeDut('dut-2')],
      });
      const api = internals(fixture);
      api.selectedDuts.set(['dut-1', 'dut-2']);
      fixture.detectChanges();

      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([
          {dutHostname: 'dut-1', state: 'launched', result: makeResult()},
          {
            dutHostname: 'dut-2',
            state: 'failed',
            error: 'DUT offline.',
            errorDetail: 'DUT offline',
          },
        ])
      );
      submitBtn(fixture).click();
      fixture.detectChanges();
      expectFailedRow(rowEls(fixture)[1], 'dut-2', 'DUT offline.');
      expect(visibleText(query(fixture, 'labqual-failed-count'))).toBe(
        '1 failed'
      );

      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => ({code: 9, message: RAW_SUPPLEMENTAL_ERROR}))
      );
      rowActionBtn(fixture).click();
      fixture.detectChanges();
      await Promise.resolve();

      expect(api.requiresSupplementalConfirm()).toBeTrue();
      expect(api.confirmSupplemental()).toBeFalse();
      expect(query(fixture, 'supplemental-box')).not.toBeNull();
      expect(visibleText(query(fixture, 'launch-error'))).toBe(
        SUPPLEMENTAL_NOW_REQUIRED
      );
      expect(rowEls(fixture).length).toBe(2);
      expectUnconfirmedRow(rowEls(fixture)[1], 'dut-2');
      expect(rowActionBtn(fixture).getAttribute('data-testid')).toBe(
        'labqual-retry-btn'
      );
      // Waiting for confirmation is not a failure anywhere in the dialog.
      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'Launched CTS Core on 1 of 2 DUTs'
      );
      expect(query(fixture, 'labqual-failed-count')).toBeNull();
      expect(query(fixture, 'labqual-summary')).toBeNull();
      expect(bodyText(fixture)).not.toContain('failed');
      expect(bodyText(fixture)).not.toContain('retry');
      expect(query(fixture, 'submit-launch-btn')).toBeNull();
      expect(rowActionBtn(fixture).disabled).toBeTrue();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));

      // The prompt leaves no Error row, and no server wording, even expanded.
      expectDetailsCollapsedAndLast(fixture);
      expect(detailRows(fixture)).toEqual([
        CHECKLIST_ROW,
        LABQUAL_PRESET_ROW,
        FIRMWARE_ROW,
        ['Command (dut-1)', 'satlab run -pool=pool-a'],
      ]);
      expect(text(fixture).toLowerCase()).not.toContain('supplemental');

      // An unconfirmed launch is blocked even if invoked directly.
      dashboardSpy.launchPreset.calls.reset();
      api.retryLabqualDut('dut-2');
      expect(dashboardSpy.launchPreset).not.toHaveBeenCalled();

      tickSupplemental(fixture);
      expect(rowActionBtn(fixture).disabled).toBeFalse();
      expectUnconfirmedRow(rowEls(fixture)[1], 'dut-2');

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      rowActionBtn(fixture).click();
      fixture.detectChanges();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({
          dutHostname: 'dut-2',
          confirmSupplemental: true,
        })
      );
      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'CTS Core launched'
      );
      expect(query(fixture, 'labqual-retry-btn')).toBeNull();
    });

    it('reports an extra-run confirmation error after confirmation as ordinary failures, in the batch and on retry', async () => {
      const fixture = await createDialog({
        assignment: makeAssignment({state: 'COMPLETED'}),
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1'), makeDut('dut-2')],
      });
      const api = internals(fixture);
      api.selectedDuts.set(['dut-1', 'dut-2']);
      fixture.detectChanges();
      tickSupplemental(fixture);
      const stillRequired = {code: 9, message: RAW_SUPPLEMENTAL_ERROR};
      failSequentialLaunchesWith(stillRequired);
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(dashboardSpy.launchPresetSequentially).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({confirmSupplemental: true}),
        ['dut-1', 'dut-2']
      );
      // No prompt: the confirmation stays ticked and nothing asks for it again.
      expect(query(fixture, 'launch-error')).toBeNull();
      expect(api.confirmSupplemental()).toBeTrue();
      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'CTS Core launch failed'
      );
      expect(visibleText(query(fixture, 'labqual-failed-count'))).toBe(
        '2 failed'
      );
      expectFailedRow(rowEls(fixture)[0], 'dut-1', DUT_OPAQUE_ERROR);
      expectFailedRow(rowEls(fixture)[1], 'dut-2', DUT_OPAQUE_ERROR);
      expect(bodyText(fixture)).not.toContain('needs confirmation');
      expect(bodyText(fixture)).not.toContain('supplemental');
      expect(bodyText(fixture)).not.toContain('rpc error');
      expectDetailsCollapsedAndLast(fixture);
      expect(detailRows(fixture)).toEqual([
        CHECKLIST_ROW,
        LABQUAL_PRESET_ROW,
        FIRMWARE_ROW,
        ['Error (dut-1)', RAW_SUPPLEMENTAL_ERROR],
        ['Error (dut-2)', RAW_SUPPLEMENTAL_ERROR],
      ]);
      expect(bodyText(fixture)).not.toContain('supplemental');

      // Retrying one row gets the same answer: still an ordinary failure.
      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => ({message: 'supplemental confirmation required'}))
      );
      expect(rowActionBtn(fixture).disabled).toBeFalse();
      rowActionBtn(fixture).click();
      fixture.detectChanges();
      await Promise.resolve();

      expect(dashboardSpy.launchPreset).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({
          dutHostname: 'dut-1',
          confirmSupplemental: true,
        })
      );
      expect(query(fixture, 'launch-error')).toBeNull();
      expect(api.confirmSupplemental()).toBeTrue();
      expectFailedRow(rowEls(fixture)[0], 'dut-1', DUT_OPAQUE_ERROR);
      expectFailedRow(rowEls(fixture)[1], 'dut-2', DUT_OPAQUE_ERROR);
      expect(visibleText(query(fixture, 'labqual-failed-count'))).toBe(
        '2 failed'
      );
      expect(rowActionBtn(fixture).disabled).toBeFalse();
      expect(document.activeElement).toBe(rowActionBtn(fixture));
      expect(bodyText(fixture)).not.toContain('needs confirmation');
      expect(bodyText(fixture)).not.toContain('supplemental');
      expect(detailRows(fixture).slice(3)).toEqual([
        ['Error (dut-1)', 'supplemental confirmation required'],
        ['Error (dut-2)', RAW_SUPPLEMENTAL_ERROR],
      ]);
    });

    it('cleans up sequential subscription when destroyed mid-flight', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1'), makeDut('dut-2')],
      });
      internals(fixture).selectedDuts.set(['dut-1', 'dut-2']);
      fixture.detectChanges();

      const progress$ = new Subject<readonly IDutLaunchProgress[]>();
      dashboardSpy.launchPresetSequentially.and.returnValue(
        progress$.asObservable()
      );
      submitBtn(fixture).click();
      progress$.next([
        {dutHostname: 'dut-1', state: 'launching'},
        {dutHostname: 'dut-2', state: 'pending'},
      ]);
      fixture.detectChanges();
      expect(progress$.observed).toBeTrue();

      fixture.destroy();
      await Promise.resolve();
      expect(progress$.observed).toBeFalse();
    });

    it('recovers when supplemental confirmation is required mid-batch or before first DUT', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1'), makeDut('dut-2'), makeDut('dut-3')],
      });
      const api = internals(fixture);
      api.selectedDuts.set(['dut-1', 'dut-2', 'dut-3']);
      fixture.detectChanges();

      // First DUT fails with supplemental -> returns to form.
      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([
          {
            dutHostname: 'dut-1',
            state: 'failed',
            error: EXTRA_RUN_NOTE,
            supplementalRequired: true,
          },
          {dutHostname: 'dut-2', state: 'pending'},
          {dutHostname: 'dut-3', state: 'pending'},
        ])
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(api.labqualRows()).toEqual([]);
      expect(query(fixture, 'labqual-dut-results')).toBeNull();
      expect(query(fixture, 'supplemental-box')).not.toBeNull();
      expect(visibleText(query(fixture, 'launch-error'))).toBe(
        SUPPLEMENTAL_NOW_REQUIRED
      );
      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'Run CTS Core'
      );
      expect(detailRows(fixture)).toEqual([
        CHECKLIST_ROW,
        LABQUAL_PRESET_ROW,
        FIRMWARE_ROW,
      ]);
      expect(text(fixture).toLowerCase()).not.toContain('supplemental');
      detailsToggle(fixture).click();
      fixture.detectChanges();
      await Promise.resolve();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));

      // Reset requiresSupplementalConfirm to test mid-batch supplemental stop after dut-1 succeeded.
      api.requiresSupplementalConfirm.set(false);
      api.confirmSupplemental.set(false);
      fixture.detectChanges();
      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([
          {dutHostname: 'dut-1', state: 'launched', result: makeResult()},
          {
            dutHostname: 'dut-2',
            state: 'failed',
            error: EXTRA_RUN_NOTE,
            supplementalRequired: true,
          },
          {dutHostname: 'dut-3', state: 'pending'},
        ])
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'Launched CTS Core on 1 of 3 DUTs'
      );
      // The stopped row waits for confirmation: nothing is counted as failed.
      expect(query(fixture, 'labqual-failed-count')).toBeNull();
      expect(query(fixture, 'labqual-progress')).toBeNull();
      expect(query(fixture, 'labqual-summary')).toBeNull();
      expect(rowEls(fixture).length).toBe(3);
      expectUnconfirmedRow(rowEls(fixture)[1], 'dut-2');
      expect(rowActionBtn(fixture).getAttribute('data-testid')).toBe(
        'labqual-retry-btn'
      );
      expect(bodyText(fixture)).not.toContain('failed');
      expect(bodyText(fixture)).not.toContain('retry');
      expectDetailsCollapsedAndLast(fixture);
      expect(detailRows(fixture)).toEqual([
        CHECKLIST_ROW,
        LABQUAL_PRESET_ROW,
        FIRMWARE_ROW,
        ['Command (dut-1)', 'satlab run -pool=pool-a'],
      ]);
      expect(text(fixture).toLowerCase()).not.toContain('supplemental');
      expect(
        visibleText(
          query(fixture, 'supplemental-box')?.querySelector(
            '.supplemental-label'
          )
        )
      ).toBe(SUPPLEMENTAL_LABEL);
      expect(visibleText(query(fixture, 'launch-error'))).toBe(
        SUPPLEMENTAL_NOW_REQUIRED
      );
      expect(submitBtn(fixture).textContent).toContain('Launch remaining');
      expect(submitBtn(fixture).disabled).toBeTrue();
      expect(
        query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!.disabled
      ).toBeTrue();
      api.retryLabqualDut('dut-2');
      expect(dashboardSpy.launchPreset).not.toHaveBeenCalled();

      query<HTMLInputElement>(fixture, 'supplemental-checkbox')!
        .querySelector<HTMLInputElement>('input')!
        .click();
      fixture.detectChanges();
      expect(submitBtn(fixture).disabled).toBeFalse();
      // Retry remains disabled while a pending row owns Launch remaining.
      expect(
        query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!.disabled
      ).toBeTrue();
      api.retryLabqualDut('dut-2');
      expect(dashboardSpy.launchPreset).not.toHaveBeenCalled();

      const resume$ = new Subject<readonly IDutLaunchProgress[]>();
      dashboardSpy.launchPresetSequentially.calls.reset();
      dashboardSpy.launchPresetSequentially.and.returnValue(
        resume$.asObservable()
      );
      submitBtn(fixture).focus();
      submitBtn(fixture).click();
      fixture.detectChanges();
      // Launch remaining disappears while running; focus moves to the heading at once.
      expect(query(fixture, 'submit-launch-btn')).toBeNull();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));
      expect(
        query(
          fixture,
          'supplemental-checkbox'
        )!.querySelector<HTMLInputElement>('input')!.disabled
      ).toBeTrue();

      resume$.next([
        {dutHostname: 'dut-2', state: 'launched', result: makeResult()},
        {dutHostname: 'dut-3', state: 'launched', result: makeResult()},
      ]);
      resume$.complete();
      fixture.detectChanges();
      await Promise.resolve();

      expect(dashboardSpy.launchPresetSequentially).toHaveBeenCalledWith(
        jasmine.objectContaining({confirmSupplemental: true}),
        ['dut-2', 'dut-3']
      );
      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'CTS Core launched'
      );
      expect(query(fixture, 'labqual-summary')).toBeNull();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));
    });

    it('parses manually entered hostnames when no DUTs are available', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [],
      });
      expect(query(fixture, 'labqual-duts-select')).toBeNull();
      expect(visibleText(query(fixture, 'labqual-duts-hint'))).toBe(
        'No brya / vell DUTs found. Enter hostnames separated by commas, ' +
          'or check Manage DUTs.'
      );
      expect(textsOf(fixture, 'mat-label')).toContain('Target DUTs');
      expect(text(fixture)).not.toContain('(LabQual)');
      expect(query(fixture, 'duts-error-warning')).toBeNull();
      expect(query(fixture, 'duts-loading-note')).toBeNull();
      expect(submitBtn(fixture).disabled).toBeTrue();

      typeInto(fixture, 'labqual-duts-input', ' dut-a, dut-b  dut-a,,dut-c ');
      expect(internals(fixture).selectedDuts()).toEqual([
        'dut-a',
        'dut-b',
        'dut-c',
      ]);
      expect(submitBtn(fixture).disabled).toBeFalse();

      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([{dutHostname: 'dut-a', state: 'launched', result: makeResult()}])
      );
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPresetSequentially).toHaveBeenCalledWith(
        jasmine.objectContaining({
          dutHostname: '',
          pool: '',
        }),
        ['dut-a', 'dut-b', 'dut-c']
      );

      internals(fixture).onManualLabqualDutsChange(null as unknown as string);
      expect(internals(fixture).selectedDuts()).toEqual([]);
    });

    it('shows a DUT-list-unavailable hint while DUTs are loading', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [],
        dutsLoading: true,
      });
      expect(internals(fixture).dutsLoading).toBeTrue();
      expect(visibleText(query(fixture, 'duts-loading-note'))).toBe(
        'The DUT list was still loading when this dialog opened. Reopen it ' +
          'to pick from the list, or enter details manually.'
      );
      expect(visibleText(query(fixture, 'labqual-duts-hint'))).toBe(
        'DUT list unavailable. Enter hostnames separated by commas.'
      );
      expect(text(fixture)).not.toContain('DUTs found');
    });
  });

  describe('DUT fetch state', () => {
    it('shows the DUT error warning naming only fields the preset has', async () => {
      const fixture = await createDialog({
        preset: makePreset({tab: 'LABQUAL', testBuild: 'NONE'}),
        availableDuts: [],
        dutsLoading: true,
        dutsError: 'Failed to load DUTs.',
      });
      expect(internals(fixture).dutsError).toBe('Failed to load DUTs.');
      const warning = query(fixture, 'duts-error-warning');
      expect(warning?.textContent).toContain(
        'Failed to load DUTs. Enter DUT hostnames manually.'
      );
      expect(query(fixture, 'duts-loading-note')).toBeNull();
      expect(text(fixture)).not.toContain('DUTs found');

      TestBed.resetTestingModule();
      const singleFixture = await createDialog({
        preset: makePreset({tab: 'AVL', singleDut: true}),
        availableDuts: [],
        availablePools: [],
        dutsError: 'Failed to load DUTs.',
      });
      expect(query(singleFixture, 'duts-error-warning')?.textContent).toContain(
        'Failed to load DUTs. Enter DUT and pool details manually.'
      );

      TestBed.resetTestingModule();
      const poolFixture = await createDialog({
        preset: makePreset({tab: 'SUITE', singleDut: false}),
        availableDuts: [],
        availablePools: [],
        dutsError: 'Failed to load DUTs.',
      });
      expect(query(poolFixture, 'duts-error-warning')?.textContent).toContain(
        'Failed to load DUTs. Enter the pool manually.'
      );
    });

    it('says the list may be outdated when dutsError is set alongside cached DUTs or pools', async () => {
      const fixture = await createDialog({
        availablePools: ['pool-a'],
        availableDuts: [makeDut('dut-1')],
        dutsError: 'Failed to refresh DUTs.',
      });
      const warning = query(fixture, 'duts-error-warning');
      expect(warning?.textContent).toContain(
        'Failed to refresh DUTs. List may be outdated.'
      );
      expect(warning?.textContent).not.toContain(
        'Enter DUT and pool details manually.'
      );
    });

    it('normalizes an empty DUT error to null and hides warnings', async () => {
      const fixture = await createDialog({
        availablePools: ['pool-a'],
        availableDuts: [makeDut('dut-1')],
        dutsLoading: true,
        dutsError: '',
      });
      expect(internals(fixture).dutsError).toBeNull();
      expect(query(fixture, 'duts-error-warning')).toBeNull();
      // Loading note only appears when no DUTs are available.
      expect(query(fixture, 'duts-loading-note')).toBeNull();
    });

    it('shows the loading note when DUTs are still loading', async () => {
      const fixture = await createDialog({
        availablePools: ['pool-a'],
        dutsLoading: true,
      });
      expect(visibleText(query(fixture, 'duts-loading-note'))).toBe(
        'The DUT list was still loading when this dialog opened. Reopen it ' +
          'to pick from the list, or enter details manually.'
      );
      expect(query(fixture, 'duts-error-warning')).toBeNull();
    });
  });

  describe('labels', () => {
    it('keeps the preset type out of the dialog body and names unknown tabs Unknown in Technical details', async () => {
      const fixture = await createDialog({
        preset: makePreset({tab: 'BOGUS' as PresetTab}),
        availablePools: ['pool-a'],
      });
      expect(
        query(fixture, 'dialog-subtitle')
          ?.textContent?.replace(/\s+/g, ' ')
          .trim()
      ).toBe('DVT Checklist\u00b7brya / vell');
      expect(text(fixture)).not.toContain('Unsupported');
      expect(text(fixture)).not.toContain('Unknown');
      expect(detailRows(fixture)).toEqual([
        CHECKLIST_ROW,
        ['Preset', 'CTS Core \u00b7 v2 \u00b7 Unknown \u00b7 ID p-cts'],
      ]);
      expect(text(fixture)).not.toContain('Unsupported');
    });

    it('renders the subtitle as checklist and device only and the description without a label', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      const subtitle = query(fixture, 'dialog-subtitle')?.textContent ?? '';
      expect(subtitle).toContain('DVT Checklist');
      expect(subtitle).not.toContain('Suite');
      expect(subtitle).not.toContain('v2');
      expect(subtitle).not.toContain('1 DUT');
      expect(subtitle.replace(/\s+/g, ' ').trim()).toBe(
        'DVT Checklist\u00b7brya / vell'
      );
      expect(query(fixture, 'dialog-subtitle')?.children.length).toBe(3);
      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'Run CTS Core'
      );
      const notes = query(fixture, 'preset-notes');
      expect(notes?.tagName).toBe('P');
      expect(notes?.textContent?.trim()).toBe('Run CTS on partner pool');
      expect(text(fixture)).not.toContain('Preset notes');
      expect(text(fixture)).not.toContain('Preset notes:');
      expect(text(fixture)).not.toContain('Suite v2');
      expect(text(fixture)).not.toContain('Suite');
      expect(text(fixture)).not.toContain('v2');
      expect(text(fixture)).not.toContain('Executed command');
      expect(text(fixture)).not.toContain('Firmware version');
      expect(text(fixture)).not.toContain('Copy');
      expect(internals(fixture).dutOptionLabel(makeDut('d', ' ok '))).toBe(
        'd (Ok)'
      );
    });

    it('renders no description paragraph when the preset has none', async () => {
      const fixture = await createDialog({
        preset: makePreset({description: ''}),
        availablePools: ['pool-a'],
      });
      expect(query(fixture, 'preset-notes')).toBeNull();
      expect(
        query(fixture, 'dialog-subtitle')
          ?.textContent?.replace(/\s+/g, ' ')
          .trim()
      ).toBe('DVT Checklist\u00b7brya / vell');
    });
  });

  describe('submission', () => {
    it('disables close while submitting and renders the result', async () => {
      const fixture = await createDialog({
        availablePools: ['pool-only'],
        availableDuts: [
          makeDut('dut-1', 'READY', ['pool-only']),
          makeDut('dut-2', 'NEEDS_REPAIR', ['pool-only']),
        ],
      });
      const api = internals(fixture);
      expect(api.poolOptionLabel('pool-only')).toBe('pool-only (1/2 ready)');

      const pending$ = new Subject<ILaunchPresetResult>();
      dashboardSpy.launchPreset.and.returnValue(pending$.asObservable());
      submitBtn(fixture).focus();
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(dialogRefStub.disableClose).toBeTrue();
      expect(api.isSubmitting()).toBeTrue();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));
      expect(api.canSubmit()).toBeFalse();
      expect(submitBtn(fixture).textContent).toContain('Launching...');
      expect(submitBtn(fixture).disabled).toBeTrue();
      expect(
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
          '.cancel-btn'
        )?.disabled
      ).toBeTrue();

      // A second submit while in flight is ignored.
      api.submit();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledTimes(1);

      pending$.next(
        makeResult({
          buildLinks: [
            '  https://ci.chromium.org/ui/p/chromeos/builders/test_runner/test_runner/b8723419901  ',
            'javascript:alert(1)',
          ],
          cliPreview: 'satlab run -desktop=true -pool=pool-only',
        })
      );
      pending$.complete();
      fixture.detectChanges();

      expect(dialogRefStub.disableClose).toBeFalse();
      expect(api.isSubmitting()).toBeFalse();
      expect(api.canSubmit()).toBeFalse();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledOnceWith({
        assignmentId: 'a-1',
        presetId: 'p-cts',
        osBuild: '15200215',
        dutHostname: '',
        testBuild: '',
        pool: 'pool-only',
        confirmSupplemental: false,
      });

      const el: HTMLElement = fixture.nativeElement;
      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'CTS Core launched'
      );
      expect(query(fixture, 'preset-notes')).toBeNull();
      expect(query(fixture, 'launch-success')?.textContent?.trim()).toContain(
        'Launched successfully.'
      );
      const safeLinks = el.querySelectorAll<HTMLAnchorElement>(
        '[data-testid="build-link"]'
      );
      const href =
        'https://ci.chromium.org/ui/p/chromeos/builders/test_runner/test_runner/b8723419901';
      expect(safeLinks.length).toBe(1);
      expect(safeLinks[0].getAttribute('href')).toBe(href);
      expect(safeLinks[0].getAttribute('title')).toBe(href);
      expect(visibleText(safeLinks[0])).toBe('Job b8723419901');
      expect(safeLinks[0].getAttribute('rel')).toBe('noopener noreferrer');
      expect(visibleText(query(fixture, 'unsafe-link'))).toBe(UNSAFE_LINK_TEXT);
      expect(
        query(fixture, 'launch-success')?.contains(
          query(fixture, 'unsafe-link')
        )
      ).toBeTrue();
      // The blocked URL and the command are support material, not body text.
      expect(text(fixture)).not.toContain('javascript:');
      expect(text(fixture)).not.toContain('satlab run');
      expect(query(fixture, 'dut-readiness-warning')).toBeNull();
      const viewJobs = query(fixture, 'result-view-jobs-link');
      expect(visibleText(viewJobs)).toBe('View Jobs');
      expect(viewJobs?.getAttribute('href')).toBe('/view_jobs');
      expect(query(fixture, 'submit-launch-btn')).toBeNull();
      expect(el.querySelector('.cancel-btn')?.textContent).toContain('Close');
      await Promise.resolve();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));

      expectDetailsCollapsedAndLast(fixture);
      expect(detailRows(fixture)).toEqual([
        CHECKLIST_ROW,
        PRESET_ROW,
        ['Command', 'satlab run -desktop=true -pool=pool-only'],
        ['Job link', href],
        ['Blocked link', 'javascript:alert(1)'],
      ]);
      // The job link is support text there, never a second anchor.
      expect(
        query(fixture, 'technical-details-panel')?.querySelector('a')
      ).toBeNull();
      expect(text(fixture)).not.toContain('Executed command');
    });

    it('re-enables close after a launch error and moves focus to the heading', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      const pending$ = new Subject<ILaunchPresetResult>();
      dashboardSpy.launchPreset.and.returnValue(pending$.asObservable());
      submitBtn(fixture).focus();
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(dialogRefStub.disableClose).toBeTrue();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));

      pending$.error(new Error('Invalid OS build target'));
      fixture.detectChanges();
      await Promise.resolve();

      expect(dialogRefStub.disableClose).toBeFalse();
      expect(internals(fixture).isSubmitting()).toBeFalse();
      expect(visibleText(query(fixture, 'launch-error'))).toBe(
        'Invalid OS build target.'
      );
      expect(submitBtn(fixture).disabled).toBeFalse();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));
    });

    it('clears a previous error when resubmitting', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => new Error('first failure'))
      );
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(query(fixture, 'launch-error')).not.toBeNull();

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(query(fixture, 'launch-error')).toBeNull();
      expect(query(fixture, 'launch-success')).not.toBeNull();
    });

    it('works without a MatDialogRef', async () => {
      const fixture = await createDialog(
        {availablePools: ['pool-a']},
        {withDialogRef: false}
      );
      const pending$ = new Subject<ILaunchPresetResult>();
      dashboardSpy.launchPreset.and.returnValue(pending$.asObservable());
      expect(() => {
        submitBtn(fixture).click();
        fixture.detectChanges();
      }).not.toThrow();
      expect(internals(fixture).isSubmitting()).toBeTrue();
      pending$.next(makeResult());
      pending$.complete();
      fixture.detectChanges();
      expect(query(fixture, 'launch-success')).not.toBeNull();
      expect(dialogRefStub.disableClose).toBeFalse();
    });

    const errorCases: Array<{
      name: string;
      err: unknown;
      expected: string;
      detail: string;
    }> = [
      {
        name: 'a DEADLINE_EXCEEDED timeout',
        err: {code: 4, message: 'deadline exceeded'},
        expected:
          'Request timed out. Jobs may still be starting \u2014 check View ' +
          'Jobs before relaunching.',
        detail: 'deadline exceeded',
      },
      {
        name: 'an UNIMPLEMENTED server',
        err: {code: 12, message: 'unknown method'},
        expected:
          "Satlab update required: this Satlab version doesn't support " +
          'validation checklists yet. Update Satlab and try again.',
        detail: 'unknown method',
      },
      {
        name: 'a plain message',
        err: {code: 3, message: '  pool not found  '},
        expected: 'Pool not found.',
        detail: 'pool not found',
      },
      {
        name: 'a short lower-case message as a sentence',
        err: {message: 'bad pool'},
        expected: 'Bad pool.',
        detail: 'bad pool',
      },
      {
        name: 'a message that already ends a sentence without a second stop',
        err: {message: 'Pool lab-9 is full!'},
        expected: 'Pool lab-9 is full!',
        detail: 'Pool lab-9 is full!',
      },
      {
        name: 'a thrown string as the fallback with the pointer',
        err: 'socket hang up',
        expected: PRESET_OPAQUE_ERROR,
        detail: 'socket hang up',
      },
      {
        name: 'an opaque UNKNOWN status',
        err: {code: 2, message: '  pool not found  '},
        expected: PRESET_OPAQUE_ERROR,
        detail: 'pool not found',
      },
      {
        name: 'an empty error',
        err: {},
        expected: "Couldn't launch this preset.",
        detail: '',
      },
      {
        name: 'a null error',
        err: null,
        expected: "Couldn't launch this preset.",
        detail: '',
      },
    ];
    for (const {name, err, expected, detail} of errorCases) {
      it(`renders ${name}`, async () => {
        const fixture = await createDialog({availablePools: ['pool-a']});
        dashboardSpy.launchPreset.and.returnValue(throwError(() => err));
        submitBtn(fixture).click();
        fixture.detectChanges();
        expect(visibleText(query(fixture, 'launch-error'))).toBe(expected);
        expect(query(fixture, 'supplemental-box')).toBeNull();
        expect(dialogRefStub.disableClose).toBeFalse();
        if (expected === PRESET_OPAQUE_ERROR) {
          expect(text(fixture)).not.toContain(detail);
        }
        // The raw message, when there is one, is kept only as the Error row.
        expectDetailsCollapsedAndLast(fixture);
        expect(detailRows(fixture)).toEqual([
          CHECKLIST_ROW,
          PRESET_ROW,
          ...(detail ? [['Error', detail] as [string, string]] : []),
        ]);
      });
    }
  });

  describe('supplemental confirmation', () => {
    const supplementalError = {
      message:
        'rpc error: supplemental confirmation required for completed assignment',
    };

    it('recovers when an ACTIVE assignment is completed while the dialog is open', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      const api = internals(fixture);
      expect(query(fixture, 'supplemental-box')).toBeNull();

      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => supplementalError)
      );
      submitBtn(fixture).focus();
      submitBtn(fixture).click();
      fixture.detectChanges();
      await Promise.resolve();

      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({confirmSupplemental: false})
      );
      expect(api.requiresSupplementalConfirm()).toBeTrue();
      expect(
        visibleText(
          query(fixture, 'supplemental-box')?.querySelector(
            '.supplemental-label'
          )
        )
      ).toBe(SUPPLEMENTAL_LABEL);
      expect(visibleText(query(fixture, 'launch-error'))).toBe(
        SUPPLEMENTAL_NOW_REQUIRED
      );
      // The prompt is not a failure: nothing is added to Technical details.
      expectDetailsCollapsedAndLast(fixture);
      expect(detailRows(fixture)).toEqual([CHECKLIST_ROW, PRESET_ROW]);
      expect(dialogRefStub.disableClose).toBeFalse();
      expect(api.canSubmit()).toBeFalse();
      expect(submitBtn(fixture).disabled).toBeTrue();

      tickSupplemental(fixture);
      expect(api.confirmSupplemental()).toBeTrue();
      expect(submitBtn(fixture).disabled).toBeFalse();

      dashboardSpy.launchPreset.calls.reset();
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({confirmSupplemental: true})
      );
      expect(query(fixture, 'launch-success')).not.toBeNull();
    });

    it('treats a repeated supplemental error after an ACTIVE prompt as an ordinary opaque failure', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => supplementalError)
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      tickSupplemental(fixture);
      dashboardSpy.launchPreset.calls.reset();
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(dashboardSpy.launchPreset).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({confirmSupplemental: true})
      );
      expect(internals(fixture).confirmSupplemental()).toBeTrue();
      expect(visibleText(query(fixture, 'launch-error'))).toBe(
        PRESET_OPAQUE_ERROR
      );
      expect(bodyText(fixture)).not.toContain('supplemental');
      expect(detailRows(fixture)).toEqual([
        CHECKLIST_ROW,
        PRESET_ROW,
        ['Error', supplementalError.message],
      ]);
    });

    it('requires the checkbox for COMPLETED assignments and sends confirmation', async () => {
      const fixture = await createDialog({
        assignment: makeAssignment({state: 'COMPLETED'}),
        availablePools: ['pool-a'],
      });
      expect(
        visibleText(
          query(fixture, 'supplemental-box')?.querySelector(
            '.supplemental-label'
          )
        )
      ).toBe(SUPPLEMENTAL_LABEL);
      expect(text(fixture)).not.toContain('supplemental');
      expect(submitBtn(fixture).disabled).toBeTrue();

      tickSupplemental(fixture);
      expect(submitBtn(fixture).disabled).toBeFalse();

      const pending$ = new Subject<ILaunchPresetResult>();
      dashboardSpy.launchPreset.and.returnValue(pending$.asObservable());
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(
        query(
          fixture,
          'supplemental-checkbox'
        )!.querySelector<HTMLInputElement>('input')!.disabled
      ).toBeTrue();

      pending$.next(makeResult());
      pending$.complete();
      fixture.detectChanges();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({confirmSupplemental: true})
      );
    });

    for (const message of [
      'supplemental confirmation required for completed assignment',
      supplementalError.message,
      RAW_SUPPLEMENTAL_ERROR,
    ]) {
      it(`reports "${message}" after confirmation as an ordinary opaque failure`, async () => {
        const fixture = await createDialog({
          assignment: makeAssignment({state: 'COMPLETED'}),
          availablePools: ['pool-a'],
        });
        tickSupplemental(fixture);
        dashboardSpy.launchPreset.and.returnValue(
          throwError(() => ({code: 9, message}))
        );
        submitBtn(fixture).click();
        fixture.detectChanges();

        expect(dashboardSpy.launchPreset).toHaveBeenCalledOnceWith(
          jasmine.objectContaining({confirmSupplemental: true})
        );
        // No second prompt: the confirmation stays ticked, Launch stays usable.
        expect(internals(fixture).confirmSupplemental()).toBeTrue();
        expect(submitBtn(fixture).disabled).toBeFalse();
        expect(visibleText(query(fixture, 'launch-error'))).toBe(
          PRESET_OPAQUE_ERROR
        );
        expect(query(fixture, 'launch-error')?.textContent).not.toContain(
          'completed while this dialog was open'
        );
        expectDetailsCollapsedAndLast(fixture);
        expect(text(fixture)).not.toContain('rpc error');
        expect(text(fixture).toLowerCase()).not.toContain('supplemental');
        expect(detailRows(fixture)).toEqual([
          CHECKLIST_ROW,
          PRESET_ROW,
          ['Error', message],
        ]);
        expect(bodyText(fixture)).not.toContain('supplemental');
      });
    }
  });

  describe('DUT readiness', () => {
    const labqualPreset = makePreset({tab: 'LABQUAL', testBuild: 'NONE'});
    const singleDutPreset = makePreset({
      tab: 'TEST',
      singleDut: true,
      requiresOsBuild: false,
      testBuild: 'NONE',
    });
    const notReadyWarning =
      'dut-1 is not ready (Repair failed). The run may fail \u2014 check ' +
      'Manage DUTs.';

    it('does not pre-select a lone LabQual DUT that is not ready and warns once it is picked', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1', 'repair_failed')],
      });
      const api = internals(fixture);
      expect(api.selectedDuts()).toEqual([]);
      expect(query(fixture, 'dut-readiness-warning')).toBeNull();
      expect(submitBtn(fixture).disabled).toBeTrue();

      const options = openSelect(fixture, 'labqual-duts-select');
      expect(optionTexts(options)).toEqual(['dut-1 (Repair failed)']);
      options[0].click();
      fixture.detectChanges();

      expect(api.selectedDuts()).toEqual(['dut-1']);
      const warning = query(fixture, 'dut-readiness-warning');
      expect(warning?.getAttribute('role')).toBe('status');
      expect(visibleText(warning)).toBe(notReadyWarning);
      expect(submitBtn(fixture).disabled).toBeFalse();

      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([{dutHostname: 'dut-1', state: 'launched', result: makeResult()}])
      );
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(dashboardSpy.launchPresetSequentially).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({dutHostname: '', pool: ''}),
        ['dut-1']
      );
      // The warning belongs to the form; the results do not repeat it.
      expect(query(fixture, 'dut-readiness-warning')).toBeNull();
    });

    it('does not pre-select a lone single-DUT target that is not ready and warns once it is picked', async () => {
      const fixture = await createDialog({
        preset: singleDutPreset,
        availablePools: ['pool-a'],
        availableDuts: [makeDut('dut-1', 'repair_failed', ['pool-a'])],
      });
      const api = internals(fixture);
      expect(api.selectedDut()).toBe('');
      expect(api.selectedPool()).toBe('');
      expect(query(fixture, 'dut-readiness-warning')).toBeNull();
      expect(submitBtn(fixture).disabled).toBeTrue();

      const options = openSelect(fixture, 'single-dut-select');
      expect(optionTexts(options)).toEqual(['dut-1 (Repair failed)']);
      options[0].click();
      fixture.detectChanges();

      expect(api.selectedDut()).toBe('dut-1');
      expect(api.selectedPool()).toBe('pool-a');
      const warning = query(fixture, 'dut-readiness-warning');
      expect(warning?.getAttribute('role')).toBe('status');
      expect(visibleText(warning)).toBe(notReadyWarning);
      expect(submitBtn(fixture).disabled).toBeFalse();

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({dutHostname: 'dut-1', pool: 'pool-a'})
      );
      expect(query(fixture, 'dut-readiness-warning')).toBeNull();
    });

    it('still pre-selects a lone ready DUT without a warning', async () => {
      const labqual = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1', 'ready')],
      });
      expect(internals(labqual).selectedDuts()).toEqual(['dut-1']);
      expect(query(labqual, 'dut-readiness-warning')).toBeNull();
      expect(submitBtn(labqual).disabled).toBeFalse();

      TestBed.resetTestingModule();
      const single = await createDialog({
        preset: singleDutPreset,
        availablePools: ['pool-a'],
        availableDuts: [makeDut('dut-1', 'ready', ['pool-a'])],
      });
      expect(internals(single).selectedDut()).toBe('dut-1');
      expect(internals(single).selectedPool()).toBe('pool-a');
      expect(query(single, 'dut-readiness-warning')).toBeNull();
      expect(submitBtn(single).disabled).toBeFalse();
    });

    it('uses the plural warning for several selected DUTs that are not ready', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [
          makeDut('dut-1', 'ready'),
          makeDut('dut-2', 'repair_failed'),
          makeDut('dut-3', 'needs_repair'),
        ],
      });
      const api = internals(fixture);
      const options = openSelect(fixture, 'labqual-duts-select');
      expect(optionTexts(options)).toEqual([
        'dut-1 (Ready)',
        'dut-2 (Repair failed)',
        'dut-3 (Needs repair)',
      ]);
      options[0].click();
      fixture.detectChanges();
      expect(query(fixture, 'dut-readiness-warning')).toBeNull();

      options[1].click();
      options[2].click();
      fixture.detectChanges();
      expect(api.selectedDuts()).toEqual(['dut-1', 'dut-2', 'dut-3']);
      expect(visibleText(query(fixture, 'dut-readiness-warning'))).toBe(
        '2 selected DUTs are not ready. Runs may fail \u2014 check Manage DUTs.'
      );
      expect(submitBtn(fixture).disabled).toBeFalse();

      // Dropping one of them falls back to the single-DUT wording.
      options[1].click();
      fixture.detectChanges();
      expect(visibleText(query(fixture, 'dut-readiness-warning'))).toBe(
        'dut-3 is not ready (Needs repair). The run may fail \u2014 check ' +
          'Manage DUTs.'
      );
      expect(submitBtn(fixture).disabled).toBeFalse();
    });

    it('warns without blocking when the lone pool has known DUTs and none of them is ready', async () => {
      const fixture = await createDialog({
        availablePools: ['pool-a'],
        availableDuts: [
          makeDut('dut-1', 'repair_failed', ['pool-a']),
          makeDut('dut-2', 'needs_repair', ['pool-a']),
        ],
      });
      expect(internals(fixture).selectedPool()).toBe('pool-a');
      const warning = query(fixture, 'dut-readiness-warning');
      expect(warning?.getAttribute('role')).toBe('status');
      expect(visibleText(warning)).toBe(
        'No DUTs in this pool are ready. The run may wait or fail \u2014 ' +
          'check Manage DUTs.'
      );
      expect(optionTexts(openSelect(fixture, 'pool-select'))).toEqual([
        'pool-a (0/2 ready)',
      ]);
      expect(submitBtn(fixture).disabled).toBeFalse();

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({pool: 'pool-a', dutHostname: ''})
      );
      expect(query(fixture, 'dut-readiness-warning')).toBeNull();
    });

    it('shows no pool warning when a DUT of the pool is ready or belongs to another pool', async () => {
      const oneReady = await createDialog({
        availablePools: ['pool-a'],
        availableDuts: [
          makeDut('dut-1', 'ready', ['pool-a']),
          makeDut('dut-2', 'repair_failed', ['pool-a']),
        ],
      });
      expect(internals(oneReady).selectedPool()).toBe('pool-a');
      expect(query(oneReady, 'dut-readiness-warning')).toBeNull();

      TestBed.resetTestingModule();
      const otherPool = await createDialog({
        availablePools: ['pool-a'],
        availableDuts: [makeDut('dut-1', 'repair_failed', ['pool-b'])],
      });
      expect(internals(otherPool).selectedPool()).toBe('pool-a');
      expect(query(otherPool, 'dut-readiness-warning')).toBeNull();
    });

    it('does not pre-select a lone DUT without a status', async () => {
      const labqual = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1', '')],
      });
      expect(internals(labqual).selectedDuts()).toEqual([]);
      expect(submitBtn(labqual).disabled).toBeTrue();

      TestBed.resetTestingModule();
      const single = await createDialog({
        preset: singleDutPreset,
        availablePools: ['pool-a'],
        availableDuts: [makeDut('dut-1', '', ['pool-a'])],
      });
      expect(internals(single).selectedDut()).toBe('');
      expect(internals(single).selectedPool()).toBe('');
      expect(submitBtn(single).disabled).toBeTrue();
    });

    const busyNote =
      'dut-1 is busy with another job. The run will wait until it is free.';

    /**
     * Asserts the task a busy DUT runs is named nowhere in the document:
     * dialog, open select panel and expanded Technical details included.
     */
    function expectNoTaskName(
      fixture: ComponentFixture<LaunchPresetDialogComponent>
    ): void {
      expect(detailRows(fixture).length).toBeGreaterThan(0);
      const markup = document.body.innerHTML;
      expect(document.body.contains(fixture.nativeElement)).toBeTrue();
      expect(markup).not.toContain(BUSY_TASK_NAME);
      expect(markup).not.toContain('bb-8712');
      expect(markup).not.toContain('chromeos/labqual');
    }

    for (const status of ['running', BUSY_TASK_NAME]) {
      it(`pre-selects a lone busy LabQual DUT (${status}) with the busy note`, async () => {
        const fixture = await createDialog({
          preset: labqualPreset,
          availableDuts: [makeDut('dut-1', status)],
        });
        expect(internals(fixture).selectedDuts()).toEqual(['dut-1']);
        const warning = query(fixture, 'dut-readiness-warning');
        expect(warning?.getAttribute('role')).toBe('status');
        expect(visibleText(warning)).toBe(busyNote);
        expect(submitBtn(fixture).disabled).toBeFalse();
        expect(optionTexts(openSelect(fixture, 'labqual-duts-select'))).toEqual(
          ['dut-1 (Busy)']
        );
        expectNoTaskName(fixture);

        dashboardSpy.launchPresetSequentially.and.returnValue(
          of([{dutHostname: 'dut-1', state: 'launched', result: makeResult()}])
        );
        submitBtn(fixture).click();
        fixture.detectChanges();
        expect(dashboardSpy.launchPresetSequentially).toHaveBeenCalledOnceWith(
          jasmine.objectContaining({dutHostname: '', pool: ''}),
          ['dut-1']
        );
        expect(query(fixture, 'dut-readiness-warning')).toBeNull();
        expectNoTaskName(fixture);
      });

      it(`pre-selects a lone busy single-DUT target (${status}) and its pool with the busy note`, async () => {
        const fixture = await createDialog({
          preset: singleDutPreset,
          availablePools: ['pool-a'],
          availableDuts: [makeDut('dut-1', status, ['pool-a'])],
        });
        expect(internals(fixture).selectedDut()).toBe('dut-1');
        expect(internals(fixture).selectedPool()).toBe('pool-a');
        const warning = query(fixture, 'dut-readiness-warning');
        expect(warning?.getAttribute('role')).toBe('status');
        // The busy note wins over the "no ready DUT in this pool" warning.
        expect(visibleText(warning)).toBe(busyNote);
        expect(submitBtn(fixture).disabled).toBeFalse();
        expect(optionTexts(openSelect(fixture, 'single-dut-select'))).toEqual([
          'dut-1 (Busy)',
        ]);
        expectNoTaskName(fixture);

        dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
        submitBtn(fixture).click();
        fixture.detectChanges();
        expect(dashboardSpy.launchPreset).toHaveBeenCalledOnceWith(
          jasmine.objectContaining({dutHostname: 'dut-1', pool: 'pool-a'})
        );
        expect(query(fixture, 'launch-success')).not.toBeNull();
        expectNoTaskName(fixture);
      });
    }

    it('uses the plural busy note for several busy DUTs and lets a not-ready DUT win', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [
          makeDut('dut-1', 'running'),
          makeDut('dut-2', BUSY_TASK_NAME),
          makeDut('dut-3', 'ready'),
          makeDut('dut-4', 'repair_failed'),
        ],
      });
      const api = internals(fixture);
      expect(api.selectedDuts()).toEqual([]);
      expect(query(fixture, 'dut-readiness-warning')).toBeNull();
      const options = openSelect(fixture, 'labqual-duts-select');
      expect(optionTexts(options)).toEqual([
        'dut-3 (Ready)',
        'dut-1 (Busy)',
        'dut-2 (Busy)',
        'dut-4 (Repair failed)',
      ]);
      expectNoTaskName(fixture);

      options[1].click();
      fixture.detectChanges();
      expect(visibleText(query(fixture, 'dut-readiness-warning'))).toBe(
        busyNote
      );

      options[2].click();
      options[0].click();
      fixture.detectChanges();
      expect(api.selectedDuts()).toEqual(['dut-3', 'dut-1', 'dut-2']);
      expect(visibleText(query(fixture, 'dut-readiness-warning'))).toBe(
        '2 selected DUTs are busy. Runs will wait until they are free.'
      );
      expect(submitBtn(fixture).disabled).toBeFalse();

      // One not-ready DUT among the busy ones takes over the warning.
      options[3].click();
      fixture.detectChanges();
      expect(visibleText(query(fixture, 'dut-readiness-warning'))).toBe(
        'dut-4 is not ready (Repair failed). The run may fail \u2014 check ' +
          'Manage DUTs.'
      );
      expect(text(fixture)).not.toContain('busy');
      expect(submitBtn(fixture).disabled).toBeFalse();
      expectNoTaskName(fixture);
    });
  });

  describe('Technical details', () => {
    const labqualPreset = makePreset({tab: 'LABQUAL', testBuild: 'NONE'});
    const richPreset = makePreset({
      overridden: true,
      osTarget: 'brya-trunk_staging-userdebug',
      testTarget: 'test_suites_x86_64',
      testBranch: 'git_main-cts',
    });
    const richFormRows: Array<[string, string]> = [
      CHECKLIST_ROW,
      PRESET_ROW,
      ['Config', 'Device-specific overrides applied'],
      ['OS target', 'brya-trunk_staging-userdebug'],
      ['Test target', 'test_suites_x86_64'],
      ['Test branch', 'git_main-cts'],
    ];

    it('is collapsed and last in the form state, with the standard rows in order', async () => {
      const fixture = await createDialog({
        preset: richPreset,
        availablePools: ['pool-a'],
      });
      expectDetailsCollapsedAndLast(fixture);
      expect(text(fixture)).not.toContain('ID p-cts');
      expect(text(fixture)).not.toContain('Cycle 1');
      expect(text(fixture)).not.toContain('overrides');

      expect(detailRows(fixture)).toEqual(richFormRows);
      expect(detailsToggle(fixture).getAttribute('aria-expanded')).toBe('true');
      expect(
        (fixture.nativeElement as HTMLElement)
          .querySelector('mat-dialog-content')
          ?.lastElementChild?.contains(
            query(fixture, 'technical-details-panel')
          )
      ).toBeTrue();
    });

    it('is collapsed and last in the result state and adds the Command and Job link rows', async () => {
      const fixture = await createDialog({
        preset: richPreset,
        availablePools: ['pool-a'],
      });
      dashboardSpy.launchPreset.and.returnValue(
        of(
          makeResult({
            cliPreview: 'satlab run -pool=pool-a',
            buildLinks: ['https://ci.chromium.org/ui/b/55'],
          })
        )
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(query(fixture, 'launch-success')).not.toBeNull();
      expect(visibleText(query(fixture, 'build-link'))).toBe('Job b55');
      expect(query(fixture, 'unsafe-link')).toBeNull();
      expectDetailsCollapsedAndLast(fixture);
      expect(text(fixture)).not.toContain('satlab run');
      expect(detailRows(fixture)).toEqual([
        ...richFormRows,
        ['Command', 'satlab run -pool=pool-a'],
        ['Job link', 'https://ci.chromium.org/ui/b/55'],
      ]);
      // In the panel the link is plain monospace text, not an anchor.
      const panel = query(fixture, 'technical-details-panel')!;
      expect(panel.querySelector('a')).toBeNull();
      const linkRow = Array.from(
        panel.querySelectorAll('[data-testid="technical-details-row"]')
      ).find(row => row.querySelector('dt')?.textContent === 'Job link');
      expect(linkRow?.querySelector('dd')?.children.length).toBe(0);
      expect(linkRow?.querySelector('dd')?.textContent).toBe(
        'https://ci.chromium.org/ui/b/55'
      );
    });

    it('omits rows without a value, including an empty command', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      expect(detailRows(fixture)).toEqual([CHECKLIST_ROW, PRESET_ROW]);

      dashboardSpy.launchPreset.and.returnValue(
        of(makeResult({cliPreview: ''}))
      );
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(query(fixture, 'launch-success')).not.toBeNull();
      expect(detailRows(fixture)).toEqual([CHECKLIST_ROW, PRESET_ROW]);
    });

    it('never expands on a launch failure and keeps the raw error for the Error row', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => ({message: RAW_GS_ERROR}))
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      const error = query(fixture, 'launch-error');
      expect(error?.getAttribute('role')).toBe('alert');
      expect(visibleText(error)).toBe(
        "Couldn't launch this preset. See Technical details."
      );
      expectDetailsCollapsedAndLast(fixture);
      expect(text(fixture)).not.toContain('gs://bucket/path');
      expect(text(fixture)).not.toContain('rpc error');
      expect(text(fixture)).not.toContain('stage firmware');
      expect(submitBtn(fixture).disabled).toBeFalse();

      expect(detailRows(fixture)).toEqual([
        CHECKLIST_ROW,
        PRESET_ROW,
        ['Error', RAW_GS_ERROR],
      ]);
      expect(text(fixture)).toContain(RAW_GS_ERROR);
      expect(visibleText(query(fixture, 'launch-error'))).toBe(
        "Couldn't launch this preset. See Technical details."
      );

      // Relaunching drops the stale Error row.
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(query(fixture, 'launch-error')).toBeNull();
      expect(detailRows(fixture)).toEqual([
        CHECKLIST_ROW,
        PRESET_ROW,
        ['Command', 'satlab run -pool=pool-a'],
      ]);
    });

    it('adds no Error row for the extra-run confirmation prompt', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => ({
          code: 9,
          message:
            'rpc error: code = FailedPrecondition desc = supplemental ' +
            'confirmation required',
        }))
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(visibleText(query(fixture, 'launch-error'))).toBe(
        SUPPLEMENTAL_NOW_REQUIRED
      );
      expect(query(fixture, 'supplemental-box')).not.toBeNull();
      expectDetailsCollapsedAndLast(fixture);
      expect(detailRows(fixture)).toEqual([CHECKLIST_ROW, PRESET_ROW]);
    });

    it('shows the Firmware field and Technical details row only for LabQual', async () => {
      const labqual = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1')],
      });
      expectDetailsCollapsedAndLast(labqual);
      expect(query(labqual, 'firmware-field')).not.toBeNull();
      // The subtitle names the checklist and device, never the preset type.
      expect(
        query(labqual, 'dialog-subtitle')
          ?.textContent?.replace(/\s+/g, ' ')
          .trim()
      ).toBe('DVT Checklist\u00b7brya / vell');
      expect(text(labqual)).not.toContain('LabQual');
      expect(detailRows(labqual)).toEqual([
        CHECKLIST_ROW,
        LABQUAL_PRESET_ROW,
        FIRMWARE_ROW,
      ]);

      TestBed.resetTestingModule();
      const standard = await createDialog({availablePools: ['pool-a']});
      expect(query(standard, 'firmware-field')).toBeNull();
      expect(detailRows(standard)).toEqual([CHECKLIST_ROW, PRESET_ROW]);
      expect(text(standard).toLowerCase()).not.toContain('firmware');
    });

    it('lists per-DUT Command, Job link, Error and Blocked link rows in that order for LabQual results', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1'), makeDut('dut-2'), makeDut('dut-3')],
      });
      internals(fixture).selectedDuts.set(['dut-1', 'dut-2', 'dut-3']);
      fixture.detectChanges();
      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([
          {
            dutHostname: 'dut-1',
            state: 'launched',
            result: makeResult({
              cliPreview: 'shivas labqual dut-1',
              buildLinks: [
                `  ${SCHEDUKE_DUT1}  `,
                'http://insecure.example.com/b/1',
              ],
            }),
          },
          {
            dutHostname: 'dut-2',
            state: 'failed',
            error: DUT_OPAQUE_ERROR,
            errorDetail: RAW_GS_ERROR,
          },
          {
            dutHostname: 'dut-3',
            state: 'launched',
            result: makeResult({
              cliPreview: 'shivas labqual dut-3',
              buildLinks: ['https://ci.chromium.org/ui/b/8723419901'],
            }),
          },
        ])
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'Launched CTS Core on 2 of 3 DUTs'
      );
      expectFailedRow(rowEls(fixture)[1], 'dut-2', DUT_OPAQUE_ERROR);
      expect(visibleText(query(fixture, 'labqual-failed-count'))).toBe(
        '1 failed'
      );
      expect(visibleText(query(fixture, 'labqual-link-resolving'))).toBe(
        'Waiting for job link...'
      );
      expect(visibleText(query(fixture, 'labqual-build-link'))).toBe(
        'Job b8723419901'
      );
      expect(visibleText(query(fixture, 'labqual-unsafe-link'))).toBe(
        UNSAFE_LINK_TEXT
      );
      expectDetailsCollapsedAndLast(fixture);
      expect(text(fixture)).not.toContain('gs://');
      expect(text(fixture)).not.toContain('rpc error');
      expect(text(fixture)).not.toContain('shivas labqual');
      expect(text(fixture)).not.toContain('insecure.example.com');
      // Collapsed, the Scheduke task URL is nowhere in the dialog.
      const collapsed = (
        fixture.nativeElement as HTMLElement
      ).innerHTML.toLowerCase();
      expect(collapsed).not.toContain('chromeos-swarming');
      expect(collapsed).not.toContain('scheduke');

      expect(detailRows(fixture)).toEqual([
        CHECKLIST_ROW,
        LABQUAL_PRESET_ROW,
        FIRMWARE_ROW,
        ['Command (dut-1)', 'shivas labqual dut-1'],
        ['Command (dut-3)', 'shivas labqual dut-3'],
        ['Job link (dut-1)', SCHEDUKE_DUT1],
        ['Job link (dut-3)', 'https://ci.chromium.org/ui/b/8723419901'],
        ['Error (dut-2)', RAW_GS_ERROR],
        ['Blocked link (dut-1)', 'http://insecure.example.com/b/1'],
      ]);
      // Expanded, it is text inside the panel only: the body (text, titles,
      // hrefs) still never names Swarming or Scheduke.
      const panel = query(fixture, 'technical-details-panel')!;
      expect(panel.textContent).toContain(SCHEDUKE_DUT1);
      expect(panel.querySelector('a')).toBeNull();
      const body = bodyMarkup(fixture).toLowerCase();
      expect(body).not.toContain('chromeos-swarming');
      expect(body).not.toContain('scheduke');
      expect(bodyText(fixture)).not.toContain('chromeos-swarming');
      expect(bodyText(fixture)).not.toContain('scheduke');
      // The row keeps the friendly summary next to the expanded details.
      expectFailedRow(rowEls(fixture)[1], 'dut-2', DUT_OPAQUE_ERROR);
    });

    it('keeps the row elements of an expanded panel while LabQual rows update', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1'), makeDut('dut-2')],
      });
      internals(fixture).selectedDuts.set(['dut-1', 'dut-2']);
      fixture.detectChanges();
      const progress$ = new Subject<readonly IDutLaunchProgress[]>();
      dashboardSpy.launchPresetSequentially.and.returnValue(
        progress$.asObservable()
      );
      submitBtn(fixture).click();
      progress$.next([
        {dutHostname: 'dut-1', state: 'launching'},
        {dutHostname: 'dut-2', state: 'pending'},
      ]);
      fixture.detectChanges();
      const rowNodes = (): Element[] =>
        Array.from(
          (fixture.nativeElement as HTMLElement).querySelectorAll(
            '[data-testid="technical-details-row"]'
          )
        );
      expect(detailRows(fixture)).toEqual([
        CHECKLIST_ROW,
        LABQUAL_PRESET_ROW,
        FIRMWARE_ROW,
      ]);
      const panel = query(fixture, 'technical-details-panel');
      const initial = rowNodes();

      progress$.next([
        {
          dutHostname: 'dut-1',
          state: 'launched',
          result: makeResult({
            cliPreview: 'shivas labqual dut-1',
            buildLinks: [SCHEDUKE_DUT1],
          }),
        },
        {dutHostname: 'dut-2', state: 'launching'},
      ]);
      fixture.detectChanges();
      const afterFirst = rowNodes();
      expect(afterFirst.length).toBe(5);
      initial.forEach((node, i) => expect(afterFirst[i]).toBe(node));
      expect(query(fixture, 'technical-details-panel')).toBe(panel);
      expect(detailsToggle(fixture).getAttribute('aria-expanded')).toBe('true');

      progress$.next([
        {
          dutHostname: 'dut-1',
          state: 'launched',
          result: makeResult({
            cliPreview: 'shivas labqual dut-1',
            buildLinks: [SCHEDUKE_DUT1],
          }),
        },
        {
          dutHostname: 'dut-2',
          state: 'launched',
          result: makeResult({
            cliPreview: 'shivas labqual dut-2',
            buildLinks: [SCHEDUKE_DUT3],
          }),
        },
      ]);
      progress$.complete();
      fixture.detectChanges();
      const settled = rowNodes();
      // Inserting "Command (dut-2)" shifts values, never the row elements.
      afterFirst.forEach((node, i) => expect(settled[i]).toBe(node));
      expect(query(fixture, 'technical-details-panel')).toBe(panel);
      expect(detailRows(fixture)).toEqual([
        CHECKLIST_ROW,
        LABQUAL_PRESET_ROW,
        FIRMWARE_ROW,
        ['Command (dut-1)', 'shivas labqual dut-1'],
        ['Command (dut-2)', 'shivas labqual dut-2'],
        ['Job link (dut-1)', SCHEDUKE_DUT1],
        ['Job link (dut-2)', SCHEDUKE_DUT3],
      ]);
    });

    it('wraps the body in .dialog-main in every state and keeps Technical details after it', async () => {
      const form = await createDialog({
        assignment: makeAssignment({state: 'COMPLETED'}),
        availablePools: ['pool-a'],
        availableDuts: [makeDut('dut-1', 'repair_failed', ['pool-a'])],
      });
      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => ({message: RAW_GS_ERROR}))
      );
      tickSupplemental(form);
      submitBtn(form).click();
      form.detectChanges();
      expectBodyInDialogMain(form, [
        'dialog-subtitle',
        'preset-notes',
        'launch-error',
        'pool-select',
        'os-build-field',
        'test-build-field',
        'dut-readiness-warning',
        'supplemental-box',
      ]);

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(form).click();
      form.detectChanges();
      expectBodyInDialogMain(form, ['dialog-subtitle', 'launch-success']);

      TestBed.resetTestingModule();
      const labqual = await createDialog({
        assignment: makeAssignment({state: 'COMPLETED'}),
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1'), makeDut('dut-2')],
      });
      expectBodyInDialogMain(labqual, [
        'dialog-subtitle',
        'labqual-duts-select',
        'supplemental-box',
      ]);
      internals(labqual).selectedDuts.set(['dut-1', 'dut-2']);
      tickSupplemental(labqual);
      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([
          {dutHostname: 'dut-1', state: 'launched', result: makeResult()},
          {dutHostname: 'dut-2', state: 'failed', error: 'DUT offline.'},
        ])
      );
      submitBtn(labqual).click();
      labqual.detectChanges();
      expectBodyInDialogMain(labqual, [
        'dialog-subtitle',
        'supplemental-box',
        'labqual-dut-results',
      ]);
    });

    it('keeps the raw error of a failed retry as Error (<dut>) and replaces it with the command once the retry launches', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-1'), makeDut('dut-2')],
      });
      internals(fixture).selectedDuts.set(['dut-1', 'dut-2']);
      fixture.detectChanges();
      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([
          {dutHostname: 'dut-2', state: 'failed', error: 'DUT offline'},
          {
            dutHostname: 'dut-1',
            state: 'launched',
            result: makeResult({cliPreview: 'shivas labqual dut-1'}),
          },
        ])
      );
      submitBtn(fixture).click();
      fixture.detectChanges();
      // A failed row without raw detail adds no Error row.
      expect(detailRows(fixture).slice(3)).toEqual([
        ['Command (dut-1)', 'shivas labqual dut-1'],
      ]);
      detailsToggle(fixture).click();
      fixture.detectChanges();

      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => ({message: RAW_GS_ERROR}))
      );
      query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!.click();
      fixture.detectChanges();
      await Promise.resolve();

      expect(visibleText(query(fixture, 'labqual-row-error'))).toBe(
        "Couldn't launch on this DUT. See Technical details."
      );
      expectDetailsCollapsedAndLast(fixture);
      expect(text(fixture)).not.toContain('gs://');
      expect(detailRows(fixture).slice(3)).toEqual([
        ['Command (dut-1)', 'shivas labqual dut-1'],
        ['Error (dut-2)', RAW_GS_ERROR],
      ]);

      dashboardSpy.launchPreset.and.returnValue(
        of(makeResult({cliPreview: 'shivas labqual dut-2'}))
      );
      query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!.click();
      fixture.detectChanges();
      expect(detailRows(fixture).slice(3)).toEqual([
        ['Command (dut-2)', 'shivas labqual dut-2'],
        ['Command (dut-1)', 'shivas labqual dut-1'],
      ]);
    });

    it('keeps a panel opened in the form state open after launch and copies every row', fakeAsync(() => {
      const fixture = createDialogSync({availablePools: ['pool-a']});
      clipboardSpy.copy.and.returnValue(true);
      expect(detailRows(fixture)).toEqual([CHECKLIST_ROW, PRESET_ROW]);

      dashboardSpy.launchPreset.and.returnValue(
        of(makeResult({cliPreview: 'satlab run -pool=pool-a'}))
      );
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(detailsToggle(fixture).getAttribute('aria-expanded')).toBe('true');

      const copyBtn = query<HTMLButtonElement>(
        fixture,
        'technical-details-copy-btn'
      )!;
      expect(visibleText(copyBtn)).toBe('Copy');
      copyBtn.click();
      fixture.detectChanges();
      expect(clipboardSpy.copy).toHaveBeenCalledOnceWith(
        'Checklist: DVT Checklist \u00b7 brya / vell \u00b7 Cycle 1 \u00b7 ID a-1\n' +
          'Preset: CTS Core \u00b7 v2 \u00b7 Suite \u00b7 ID p-cts\n' +
          'Command: satlab run -pool=pool-a'
      );
      expect(visibleText(copyBtn)).toBe('Copied');

      tick(2000);
      fixture.detectChanges();
      expect(visibleText(copyBtn)).toBe('Copy');
    }));
  });

  describe('partner copy', () => {
    it('labels the LabQual DUT picker Target DUTs with the one-run-per-DUT hint', async () => {
      const fixture = await createDialog({
        preset: makePreset({tab: 'LABQUAL', testBuild: 'NONE'}),
        availableDuts: [makeDut('dut-1'), makeDut('dut-2')],
      });
      expect(query(fixture, 'labqual-duts-select')).not.toBeNull();
      expect(textsOf(fixture, 'mat-label')).toContain('Target DUTs');
      expect(textsOf(fixture, 'mat-hint')).toContain(
        'Select one or more DUTs (one run per DUT).'
      );
      expect(text(fixture)).not.toContain('(LabQual)');
    });

    it('names the device in the manual single-DUT and pool hints', async () => {
      const fixture = await createDialog({
        preset: makePreset({tab: 'AVL', singleDut: true}),
        availablePools: [],
        availableDuts: [],
      });
      expect(query(fixture, 'single-dut-input')).not.toBeNull();
      expect(textsOf(fixture, 'mat-hint')).toContain(
        'No brya / vell DUTs found. Enter a DUT hostname or check Manage DUTs.'
      );
      expect(textsOf(fixture, 'mat-hint')).toContain(
        'Enter the pool the selected DUT belongs to.'
      );
      expect(text(fixture)).not.toContain('enrolled');
      expect(query(fixture, 'duts-loading-note')).toBeNull();
    });
  });

  describe('build suggestions autocomplete', () => {
    it('loads OS build suggestions, preserves U9 reset focus, and never blocks launch while loading', async () => {
      const pendingBuilds$ = new Subject<string[]>();
      const fixture = await createDialog(
        {
          preset: makePreset({
            osTarget: 'brya-trunk_staging-userdebug',
            testBuild: 'NONE',
          }),
          availablePools: ['pool-a'],
        },
        {
          configureSuggestions: spy => {
            spy.getAndroidBuildBranch.and.returnValue(
              of('arsp-27Q1-desktop-release')
            );
            spy.listBuilds.and.returnValue(pendingBuilds$.asObservable());
          },
        }
      );

      expect(suggestionsSpy.getAndroidBuildBranch).toHaveBeenCalledWith(
        '15200215',
        'brya-trunk_staging-userdebug'
      );
      expect(suggestionsSpy.listBuilds).toHaveBeenCalledWith(
        'brya',
        'arsp-27Q1-desktop-release',
        ['brya-trunk_staging-userdebug']
      );
      // Launch remains enabled while builds are still loading.
      expect(submitBtn(fixture).disabled).toBeFalse();

      pendingBuilds$.next(['15200225', '15200215', '15200200']);
      pendingBuilds$.complete();
      fixture.detectChanges();

      const osInput = query<HTMLInputElement>(fixture, 'os-build-input')!;
      osInput.focus();
      osInput.dispatchEvent(new Event('focusin'));
      fixture.detectChanges();
      const suggestionOptions = (): HTMLElement[] =>
        Array.from(
          document.querySelectorAll<HTMLElement>(
            '[data-testid="build-suggestion-option"]'
          )
        );
      const options = suggestionOptions();
      expect(options.length).toBe(3);
      expect(options[1].textContent).toContain('(Assigned)');

      // Pick another build -> override cue appears; Reset restores & focuses input.
      options[0].click();
      fixture.detectChanges();
      expect(internals(fixture).osBuild()).toBe('15200225');
      expect(query(fixture, 'os-build-override-cue')).not.toBeNull();

      // With the suggestions open, Reset focuses the input and closes them:
      // the list must not cover Launch.
      osInput.click();
      fixture.detectChanges();
      expect(osInput.getAttribute('aria-expanded')).toBe('true');
      expect(suggestionOptions().length).toBe(3);
      const quietFocus = spyOn(
        osBuildField(fixture),
        'focusInputQuietly'
      ).and.callThrough();

      const resetBtn = query<HTMLButtonElement>(fixture, 'os-build-reset-btn')!;
      resetBtn.focus();
      resetBtn.click();
      fixture.detectChanges();
      expect(internals(fixture).osBuild()).toBe('15200215');
      expect(document.activeElement).toBe(osInput);
      expect(quietFocus).toHaveBeenCalledOnceWith();
      expect(osInput.getAttribute('aria-expanded')).toBe('false');
      expect(suggestionOptions().length).toBe(0);

      // A click by the user opens the suggestions again.
      osInput.click();
      fixture.detectChanges();
      expect(osInput.getAttribute('aria-expanded')).toBe('true');
      expect(suggestionOptions().length).toBe(3);
    });

    it('loads test build suggestions from server-resolved locked branch without a branch switcher', async () => {
      const fixture = await createDialog(
        {
          preset: makePreset({
            requiresOsBuild: false,
            osTarget: '',
            testBuild: 'REQUIRED',
          }),
          availablePools: ['pool-a'],
        },
        {
          configureSuggestions: spy => {
            spy.resolvePresetTestBuilds.and.returnValue(
              of([
                {
                  presetId: 'p-cts',
                  suite: 'cts',
                  defaultBuild: {
                    source: 'TEST_BRANCH',
                    buildId: '',
                    displayName: '',
                    device: '',
                    branch: 'git_main-cts',
                  },
                  required: true,
                  allowOverride: true,
                  warnings: [],
                  input: {
                    kind: 'android_build',
                    targets: ['test_suites_x86_64'],
                    branchLookupTargets: ['aosp_x86_64'],
                    defaultBranch: 'git_main-cts',
                    branchLocked: true,
                  },
                },
              ])
            );
            spy.listBuilds.and.returnValue(of(['99887766', '99887755']));
          },
        }
      );

      expect(suggestionsSpy.getAndroidBuildBranch).not.toHaveBeenCalled();
      expect(suggestionsSpy.listBranches).not.toHaveBeenCalled();
      expect(suggestionsSpy.listBuilds).toHaveBeenCalledOnceWith(
        'brya',
        'git_main-cts',
        ['test_suites_x86_64']
      );
      const testField = query(fixture, 'test-build-field')!;
      expect(testField.textContent).toContain('Recent builds on git_main-cts');
      expect(
        testField.querySelector('[data-testid="toggle-branch-picker-btn"]')
      ).toBeNull();

      // Pass the selected source to the server even for a pasted ID.
      typeInto(fixture, 'test-build-input', '1AbCdEfGhIjKlMnOpQrStUvWxYz');
      expect(submitBtn(fixture).disabled).toBeFalse();
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({
          testBuild: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
          testSource: 'android_build',
        })
      );
    });

    it('uses server-provided branchLookupTargets and auto-opens branch picker when required', async () => {
      const makeAndroidRes = (
        required: boolean
      ): IPresetTestBuildResolution => ({
        presetId: 'p-cts',
        suite: 'cts',
        defaultBuild: {
          source: 'NONE',
          buildId: '',
          displayName: '',
          device: '',
          branch: '',
        },
        required,
        allowOverride: true,
        warnings: [],
        input: {
          kind: 'android_build',
          targets: ['test_suites_x86_64'],
          branchLookupTargets: ['aosp_x86_64', 'test_suites_x86_64'],
          defaultBranch: '',
          branchLocked: false,
        },
      });
      const reqFixture = await createDialog(
        {
          preset: makePreset({
            requiresOsBuild: false,
            osTarget: '',
            testBuild: 'REQUIRED',
          }),
          availablePools: ['pool-a'],
        },
        {
          configureSuggestions: spy => {
            spy.resolvePresetTestBuilds.and.returnValue(
              of([makeAndroidRes(true)])
            );
            spy.listBranches.and.returnValue(of(['git_main-cts']));
          },
        }
      );

      expect(suggestionsSpy.listBranches).toHaveBeenCalledOnceWith([
        'aosp_x86_64',
        'test_suites_x86_64',
      ]);
      const reqField = query(reqFixture, 'test-build-field')!;
      expect(
        reqField.querySelector('[data-testid="test-branch-select"]')
      ).not.toBeNull();

      TestBed.resetTestingModule();
      const optFixture = await createDialog(
        {
          preset: makePreset({
            requiresOsBuild: true,
            osTarget: '',
            testBuild: 'OPTIONAL',
          }),
          availablePools: ['pool-a'],
        },
        {
          configureSuggestions: spy => {
            spy.resolvePresetTestBuilds.and.returnValue(
              of([makeAndroidRes(false)])
            );
            spy.listBranches.and.returnValue(of(['git_main-cts']));
          },
        }
      );

      expect(suggestionsSpy.listBranches).not.toHaveBeenCalled();
      expect(query(optFixture, 'test-build-input')).toBeNull();
      query(optFixture, 'toggle-test-build')!.click();
      optFixture.detectChanges();
      const optField = query(optFixture, 'test-build-field')!;
      expect(
        optField.querySelector('[data-testid="test-branch-select"]')
      ).not.toBeNull();
      expect(suggestionsSpy.listBranches).toHaveBeenCalledOnceWith([
        'aosp_x86_64',
        'test_suites_x86_64',
      ]);
    });

    it('switches from Drive to Android and preserves the choices on a server rejection', async () => {
      const fixture = await createDialog(
        {
          availablePools: ['pool-a'],
          preset: makePreset({testBuild: 'OPTIONAL', requiresOsBuild: false}),
        },
        {
          configureSuggestions: spy => {
            spy.resolvePresetTestBuilds.and.returnValue(
              of([
                {
                  presetId: 'p-cts',
                  suite: '',
                  required: false,
                  allowOverride: true,
                  warnings: [],
                  defaultBuild: {
                    source: 'PINNED',
                    buildId: 'pinned',
                    displayName: 'default.zip',
                    branch: '',
                    device: '',
                  },
                  input: {
                    kind: 'drive_archive',
                    driveType: 'folder',
                    pinnedVariants: [],
                  },
                  alternativeInputs: [
                    {
                      kind: 'android_build',
                      targets: [],
                      branchLookupTargets: ['lookup'],
                      defaultBranch: 'main',
                      branchLocked: false,
                      targetSelectable: true,
                      defaultTarget: '',
                    },
                  ],
                },
              ])
            );
            spy.listTestTargets.and.returnValue(of(['test-target']));
          },
        }
      );
      const click = (id: string) => {
        query(fixture, id)!.click();
        fixture.detectChanges();
      };
      expect(suggestionsSpy.listDrive).not.toHaveBeenCalled();
      expect(suggestionsSpy.listTestTargets).not.toHaveBeenCalled();
      click('toggle-test-build');
      typeInto(fixture, 'test-build-input', 'previous-file');
      click('source-android_build');
      expect(internals(fixture).testBuild()).toBe('');
      expect(submitBtn(fixture).disabled).toBeTrue();
      typeInto(fixture, 'test-build-input', '123');
      expect(submitBtn(fixture).disabled).toBeTrue();
      const target = await TestbedHarnessEnvironment.loader(fixture).getHarness(
        MatAutocompleteHarness.with({
          selector: '[data-testid="test-target-input"]',
        })
      );
      await target.selectOption({text: 'test-target'});
      expect(internals(fixture).testBuild()).toBe('');
      typeInto(fixture, 'test-build-input', '15999999');
      click('toggle-test-build');
      expect(text(fixture)).toContain('Android: 15999999 · test-target');
      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => ({
          code: 3,
          message: 'Choose a build containing the requested archive.',
        }))
      );
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({
          testSource: 'android_build',
          testTarget: 'test-target',
          testBuild: '15999999',
        })
      );
      expect(text(fixture)).toContain(
        'Choose a build containing the requested archive.'
      );
      click('toggle-test-build');
      expect(query<HTMLInputElement>(fixture, 'test-build-input')?.value).toBe(
        '15999999'
      );
      click('source-drive_archive');
      expect(internals(fixture).testBuild()).toBe('');
      expect(submitBtn(fixture).disabled).toBeFalse();
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      const latest = dashboardSpy.launchPreset.calls.mostRecent().args[0];
      expect(latest.testBuild).toBe('');
      expect(latest.testTarget).toBeUndefined();
      expect(latest.testSource).toBeUndefined();
    });

    it('keeps the optional archive list lazy and preserves the file across Hide and Change', async () => {
      const fixture = await createDialog(
        {availablePools: ['pool-a']},
        {
          configureSuggestions: spy => {
            spy.resolvePresetTestBuilds.and.returnValue(
              of([
                {
                  presetId: 'p-cts',
                  suite: '',
                  required: false,
                  allowOverride: true,
                  warnings: [],
                  defaultBuild: {
                    source: 'PINNED',
                    buildId: 'pinned',
                    displayName: 'recommended.zip',
                    device: '',
                    branch: '',
                  },
                  input: {
                    kind: 'drive_archive',
                    driveType: 'folder',
                    pinnedVariants: [],
                  },
                },
              ])
            );
            spy.listDrive.and.returnValue(
              of([{id: 'file', name: 'custom.zip'}])
            );
          },
        }
      );
      const toggle = query(fixture, 'toggle-test-build')!;
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(visibleText(query(fixture, 'test-build-field'))).toContain(
        'recommended.zip'
      );
      expect(suggestionsSpy.listDrive).not.toHaveBeenCalled();
      toggle.click();
      fixture.detectChanges();
      expect(suggestionsSpy.listDrive).toHaveBeenCalledOnceWith('folder');
      typeInto(fixture, 'test-build-input', 'file');
      toggle.click();
      fixture.detectChanges();
      expect(query(fixture, 'test-build-input')).toBeNull();
      expect(visibleText(query(fixture, 'test-build-field'))).toContain(
        'custom.zip'
      );
      toggle.click();
      fixture.detectChanges();
      expect(query<HTMLInputElement>(fixture, 'test-build-input')?.value).toBe(
        'custom.zip'
      );
    });

    it('keeps build and choices across a failed OS refresh and blocks Launch until Retry succeeds (SRC-6)', fakeAsync(() => {
      const initial = {
        presetId: 'p-cts',
        suite: '',
        required: false,
        allowOverride: true,
        warnings: [],
        defaultBuild: {
          source: 'PINNED' as const,
          buildId: 'pinned',
          displayName: '',
          device: '',
          branch: 'main',
        },
        input: {
          kind: 'android_build' as const,
          targets: [],
          branchLookupTargets: ['lookup'],
          defaultBranch: 'main',
          branchLocked: false,
          targetSelectable: true,
          defaultTarget: 't1',
        },
        alternativeInputs: [
          {
            kind: 'drive_archive' as const,
            driveType: 'folder',
            pinnedVariants: [],
          },
        ],
      };
      const fixture = createDialogSync(
        {
          availablePools: ['pool-a'],
          preset: makePreset({testBuild: 'OPTIONAL'}),
        },
        {
          configureSuggestions: spy => {
            spy.resolvePresetTestBuilds.and.returnValues(
              of([initial]),
              throwError(() => new Error('unavailable')),
              of([initial])
            );
            spy.listTestTargets.and.returnValue(of(['t1', 't2']));
          },
        }
      );
      query(fixture, 'toggle-test-build')!.click();
      fixture.detectChanges();
      query(fixture, 'source-drive_archive')!.click();
      fixture.detectChanges();
      typeInto(fixture, 'test-build-input', 'file-123');
      expect(submitBtn(fixture).disabled).toBeFalse();

      typeInto(fixture, 'os-build-input', '15999999');
      tick(TEST_BUILD_DEBOUNCE_MS);
      fixture.detectChanges();

      expect(query(fixture, 'test-choice-cleared')).toBeNull();
      expect(query(fixture, 'test-build-resolve-error')).not.toBeNull();
      expect(query<HTMLInputElement>(fixture, 'test-build-input')?.value).toBe(
        'file-123'
      );
      expect(submitBtn(fixture).disabled).toBeTrue();

      query<HTMLButtonElement>(fixture, 'retry-resolve-btn')!.click();
      fixture.detectChanges();
      expect(query(fixture, 'test-build-resolve-error')).toBeNull();
      expect(submitBtn(fixture).disabled).toBeFalse();
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({
          testBuild: 'file-123',
          testSource: 'drive_archive',
        })
      );
      expect(
        dashboardSpy.launchPreset.calls.mostRecent().args[0].testTarget
      ).toBeUndefined();
    }));

    it('drops unchosen default targets when an OS refresh flips source and requires selecting a target (SRC-9)', fakeAsync(() => {
      const androidInput = {
        kind: 'android_build' as const,
        targets: [],
        branchLookupTargets: ['lookup'],
        defaultBranch: 'main',
        branchLocked: false,
        targetSelectable: true,
        defaultTarget: 't1',
      };
      const driveInput = {
        kind: 'drive_archive' as const,
        driveType: 'folder',
        pinnedVariants: [],
      };
      const baseRes = {
        presetId: 'p-cts',
        suite: '',
        required: false,
        allowOverride: true,
        warnings: [],
        defaultBuild: {
          source: 'PINNED' as const,
          buildId: 'pinned',
          displayName: '',
          device: '',
          branch: 'main',
        },
      };
      const fixture = createDialogSync(
        {
          availablePools: ['pool-a'],
          preset: makePreset({testBuild: 'OPTIONAL'}),
        },
        {
          configureSuggestions: spy => {
            spy.resolvePresetTestBuilds.and.returnValues(
              of([
                {
                  ...baseRes,
                  input: androidInput,
                  alternativeInputs: [driveInput],
                },
              ]),
              of([
                {
                  ...baseRes,
                  input: driveInput,
                  alternativeInputs: [{...androidInput, defaultTarget: ''}],
                },
              ])
            );
            spy.listTestTargets.and.returnValue(of(['t1', 't2']));
          },
        }
      );
      query(fixture, 'toggle-test-build')!.click();
      fixture.detectChanges();
      typeInto(fixture, 'test-build-input', '15555555');
      expect(submitBtn(fixture).disabled).toBeFalse();

      typeInto(fixture, 'os-build-input', '15999999');
      tick(TEST_BUILD_DEBOUNCE_MS);
      fixture.detectChanges();

      expect(query<HTMLInputElement>(fixture, 'test-build-input')?.value).toBe(
        '15555555'
      );
      expect(submitBtn(fixture).disabled).toBeTrue();
      const targetInput = query<HTMLInputElement>(
        fixture,
        'test-target-input'
      )!;
      targetInput.focus();
      targetInput.dispatchEvent(new Event('focusin'));
      fixture.detectChanges();
      const panel = document.getElementById(
        targetInput.getAttribute('aria-controls')!
      )!;
      const options = Array.from(
        panel.querySelectorAll<HTMLElement>(
          '[data-testid="test-target-option"]'
        )
      );
      options.find(opt => opt.textContent?.includes('t2'))!.click();
      fixture.detectChanges();
      typeInto(fixture, 'test-build-input', '15666666');

      expect(submitBtn(fixture).disabled).toBeFalse();
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({
          testBuild: '15666666',
          testSource: 'android_build',
          testTarget: 't2',
        })
      );
    }));

    it('updates canSubmit from dynamic server resolution and displays resolvedTestBuild in results and Technical details', async () => {
      const fixture = await createDialog(
        {
          preset: makePreset({
            presetId: 'p-gts',
            requiresOsBuild: false,
            osTarget: '',
            testBuild: 'REQUIRED',
          }),
          availablePools: ['pool-a'],
        },
        {
          configureSuggestions: spy => {
            spy.resolvePresetTestBuilds.and.returnValue(
              of([
                {
                  presetId: 'p-gts',
                  suite: 'gts',
                  defaultBuild: {
                    source: 'PINNED',
                    buildId: 'id-pin',
                    displayName: 'android-gts-12.zip',
                    device: 'brya',
                    branch: '',
                  },
                  required: false,
                  allowOverride: true,
                  warnings: [],
                  input: {
                    kind: 'drive_archive',
                    driveType: 'gts',
                    pinnedVariants: [],
                  },
                },
              ])
            );
          },
        }
      );
      fixture.detectChanges();

      // Static REQUIRED preset is dynamically unblocked once a pin resolves.
      expect(internals(fixture).testBuildRequired()).toBeFalse();
      expect(submitBtn(fixture).disabled).toBeFalse();

      dashboardSpy.launchPreset.and.returnValue(
        of(
          makeResult({
            presetId: 'p-gts',
            resolvedTestBuild: 'id-pin',
            resolvedTestBuildName: 'android-gts-12.zip',
          })
        )
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(
        visibleText(query(fixture, 'launch-resolved-test-build'))
      ).toContain('android-gts-12.zip (id-pin)');
    });

    it('does not prematurely submit LaunchPreset on Enter while OS autocomplete is open without active option', async () => {
      const fixture = await createDialog(
        {
          preset: makePreset({
            osTarget: 'brya-trunk_staging-userdebug',
            testBuild: 'NONE',
          }),
          availablePools: ['pool-a'],
        },
        {
          configureSuggestions: spy => {
            spy.getAndroidBuildBranch.and.returnValue(of('arsp-27Q1'));
            spy.listBuilds.and.returnValue(of(['15200248', '15200215']));
          },
        }
      );

      const osInput = query<HTMLInputElement>(fixture, 'os-build-input')!;
      osInput.focus();
      osInput.dispatchEvent(new Event('focusin'));
      typeInto(fixture, 'os-build-input', '00248');
      const enterEvt = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      });
      osInput.dispatchEvent(enterEvt);
      fixture.detectChanges();

      expect(enterEvt.defaultPrevented).toBeTrue();
      expect(dashboardSpy.launchPreset).not.toHaveBeenCalled();
    });
  });

  describe('LabQual firmware override wiring', () => {
    it('renders the firmware field only for LabQual and skips firmware suggestions for standard presets', async () => {
      const stdFixture = await createDialog({
        preset: makePreset({tab: 'SUITE'}),
        availablePools: ['pool-a'],
      });
      expect(query(stdFixture, 'firmware-field')).toBeNull();
      expect(
        firmwareSuggestionsSpy.listFirmwareMilestones
      ).not.toHaveBeenCalled();

      TestBed.resetTestingModule();
      const lqFixture = await createDialog({
        preset: makePreset({
          tab: 'LABQUAL',
          firmwareVersion: '15217.400.0',
          requiresOsBuild: false,
          testBuild: 'NONE',
        }),
        availableDuts: [makeDut('dut-1')],
      });
      expect(query(lqFixture, 'firmware-field')).not.toBeNull();
      expect(query<HTMLInputElement>(lqFixture, 'firmware-input')?.value).toBe(
        '15217.400.0'
      );
      expect(
        firmwareSuggestionsSpy.listFirmwareMilestones
      ).toHaveBeenCalledOnceWith('brya', 'vell');
    });

    it('omits firmwareVersion when untouched or cleared (D1/D3) and sends trimmed override when modified', async () => {
      const fixture = await createDialog({
        preset: makePreset({
          tab: 'LABQUAL',
          firmwareVersion: '15217.400.0',
          requiresOsBuild: false,
          testBuild: 'NONE',
        }),
        availableDuts: [makeDut('dut-1')],
      });
      dashboardSpy.launchPresetSequentially.and.returnValue(of([]));

      // Untouched prefill -> firmwareVersion omitted.
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPresetSequentially).toHaveBeenCalledWith(
        jasmine.objectContaining({assignmentId: 'a-1', presetId: 'p-cts'}),
        ['dut-1']
      );
      expect(
        dashboardSpy.launchPresetSequentially.calls.mostRecent().args[0]
          .firmwareVersion
      ).toBeUndefined();

      // Cleared to blank -> firmwareVersion omitted and Launch stays enabled.
      typeInto(fixture, 'firmware-input', '');
      expect(submitBtn(fixture).disabled).toBeFalse();
      submitBtn(fixture).click();
      expect(
        dashboardSpy.launchPresetSequentially.calls.mostRecent().args[0]
          .firmwareVersion
      ).toBeUndefined();

      // Valid override -> trimmed firmwareVersion sent and Technical details updated.
      typeInto(fixture, 'firmware-input', ' 15217.500.0 ');
      submitBtn(fixture).click();
      expect(
        dashboardSpy.launchPresetSequentially.calls.mostRecent().args[0]
          .firmwareVersion
      ).toBe('15217.500.0');
      expect(detailRows(fixture)).toContain([
        'Firmware',
        '15217.500.0 (overrides checklist firmware 15217.400.0)',
      ]);
    });

    it('disables Launch on invalid firmware, re-enables on Reset, and ignores suggestion RPC errors', async () => {
      const fixture = await createDialog(
        {
          preset: makePreset({
            tab: 'LABQUAL',
            firmwareVersion: '15217.400.0',
            requiresOsBuild: false,
            testBuild: 'NONE',
          }),
          availableDuts: [makeDut('dut-1')],
        },
        {
          configureFirmwareSuggestions: spy => {
            spy.listFirmwareMilestones.and.returnValue(
              throwError(() => new Error('creds missing'))
            );
          },
        }
      );

      // Suggestion error never blocks Launch.
      expect(submitBtn(fixture).disabled).toBeFalse();

      // Invalid value disables Launch.
      typeInto(fixture, 'firmware-input', 'Google_Brya.15217.500.0');
      expect(submitBtn(fixture).disabled).toBeTrue();

      // Reset restores checklist firmware, moves focus to input, and re-enables Launch.
      query<HTMLButtonElement>(fixture, 'firmware-reset-btn')!.click();
      fixture.detectChanges();
      await Promise.resolve();
      fixture.detectChanges();
      expect(submitBtn(fixture).disabled).toBeFalse();
      expect(query<HTMLInputElement>(fixture, 'firmware-input')?.value).toBe(
        '15217.400.0'
      );
      expect(document.activeElement).toBe(query(fixture, 'firmware-input'));
    });

    it('reuses the firmware override across Launch remaining and Retry after the form unmounts', async () => {
      const fixture = await createDialog({
        preset: makePreset({
          tab: 'LABQUAL',
          firmwareVersion: '',
          requiresOsBuild: false,
          testBuild: 'NONE',
        }),
        availableDuts: [makeDut('dut-1'), makeDut('dut-2'), makeDut('dut-3')],
      });
      internals(fixture).selectedDuts.set(['dut-1', 'dut-2', 'dut-3']);
      typeInto(fixture, 'firmware-input', '15217.555.0');

      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([
          {dutHostname: 'dut-1', state: 'launched', result: makeResult()},
          {
            dutHostname: 'dut-2',
            state: 'failed',
            error: EXTRA_RUN_NOTE,
            supplementalRequired: true,
          },
          {dutHostname: 'dut-3', state: 'pending'},
        ])
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      // Form is unmounted once results show.
      expect(query(fixture, 'firmware-field')).toBeNull();

      // Confirm supplemental and click Launch remaining -> keeps firmwareVersion.
      tickSupplemental(fixture);
      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([
          {dutHostname: 'dut-2', state: 'failed', error: DUT_OPAQUE_ERROR},
          {dutHostname: 'dut-3', state: 'launched', result: makeResult()},
        ])
      );
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(
        dashboardSpy.launchPresetSequentially.calls.mostRecent().args[0]
          .firmwareVersion
      ).toBe('15217.555.0');
      expect(
        dashboardSpy.launchPresetSequentially.calls.mostRecent().args[1]
      ).toEqual(['dut-2', 'dut-3']);

      // Retry failed dut-2 -> keeps firmwareVersion.
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!.click();
      fixture.detectChanges();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({
          dutHostname: 'dut-2',
          firmwareVersion: '15217.555.0',
        })
      );
    });

    it('blocks Retry when firmware state is invalid (defense in depth)', async () => {
      const fixture = await createDialog({
        preset: makePreset({
          tab: 'LABQUAL',
          firmwareVersion: '15217.400.0',
          requiresOsBuild: false,
          testBuild: 'NONE',
        }),
        availableDuts: [makeDut('dut-1')],
      });
      internals(fixture).selectedDuts.set(['dut-1']);
      dashboardSpy.launchPresetSequentially.and.returnValue(
        of([{dutHostname: 'dut-1', state: 'failed', error: DUT_OPAQUE_ERROR}])
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      const cmp = fixture.componentInstance as unknown as {
        firmware: {setValue: (v: string) => void};
        retryDisabled: () => boolean;
        retryLabqualDut: (dut: string) => void;
      };
      expect(cmp.retryDisabled()).toBeFalse();
      cmp.firmware.setValue('Google_Brya.15217.555.0');
      fixture.detectChanges();
      expect(cmp.retryDisabled()).toBeTrue();

      cmp.retryLabqualDut('dut-1');
      expect(dashboardSpy.launchPreset).not.toHaveBeenCalled();
    });
  });
});
