import {Clipboard} from '@angular/cdk/clipboard';
import {Signal, WritableSignal} from '@angular/core';
import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import {MAT_DIALOG_DATA, MatDialogRef} from '@angular/material/dialog';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {provideRouter} from '@angular/router';
import {Observable, of, Subject, throwError} from 'rxjs';
import {IDut} from '../../models/dut';
import {
  IAssignmentView,
  IDutLaunchProgress,
  ILaunchPresetResult,
  IPresetView,
  PresetTab,
  toSafeHttpsUrl,
} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {PresetsDashboardService} from '../../services/presets-dashboard.service';
import {
  IBuildLinkResolution,
  SchedukeBuildLinkService,
} from '../../services/scheduke-build-link.service';
import {isSchedukeTaskURL} from '../../utils/scheduke_task_link';
import {
  COPY_FEEDBACK_MS,
  ILaunchPresetDialogData,
  LaunchPresetDialogComponent,
} from './launch-preset-dialog.component';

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
    ...overrides,
  };
}

function createHermeticResolver(): Pick<SchedukeBuildLinkService, 'resolve$'> {
  return {
    resolve$(url: string): Observable<IBuildLinkResolution> {
      const rawUrl = url ?? '';
      const safeUrl = toSafeHttpsUrl(rawUrl);
      if (!safeUrl) {
        return of({status: 'unsafe', rawUrl});
      }
      if (isSchedukeTaskURL(safeUrl)) {
        return of({status: 'resolving'});
      }
      return of({status: 'ready', href: safeUrl});
    },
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
  readonly copiedCli: WritableSignal<boolean>;
  readonly copyFailed: WritableSignal<boolean>;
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
  readonly testBuildRequired: boolean;
  readonly tabLabel: string;
  readonly copyResetTimer: unknown;
  submit(): void;
  retryLabqualDut(dutHostname: string): void;
  copyCliPreview(): void;
  resetOsBuild(): void;
  onSingleDutChange(hostname: string): void;
  onManualLabqualDutsChange(value: string): void;
  cliPreviewTokens(preview: string): string[];
  safeLink(url: string): string | null;
  formatBuildLink(safeUrl: string): string;
  poolOptionLabel(pool: string): string;
  dutOptionLabel(dut: IDut): string;
}

describe('LaunchPresetDialogComponent', () => {
  let dashboardSpy: jasmine.SpyObj<PresetsDashboardService>;
  let suggestionsSpy: jasmine.SpyObj<PresetBuildSuggestionsService>;
  let clipboardSpy: jasmine.SpyObj<Clipboard>;
  let dialogRefStub: {disableClose: boolean; close: jasmine.Spy};

  function createDialogSync(
    data: Partial<ILaunchPresetDialogData> = {},
    options: {
      withDialogRef?: boolean;
      configureSuggestions?: (
        spy: jasmine.SpyObj<PresetBuildSuggestionsService>
      ) => void;
    } = {}
  ): ComponentFixture<LaunchPresetDialogComponent> {
    dashboardSpy = jasmine.createSpyObj<PresetsDashboardService>(
      'PresetsDashboardService',
      ['launchPreset', 'launchPresetSequentially']
    );
    suggestionsSpy = jasmine.createSpyObj<PresetBuildSuggestionsService>(
      'PresetBuildSuggestionsService',
      ['getAndroidBuildBranch', 'listBranches', 'listBuilds']
    );
    suggestionsSpy.getAndroidBuildBranch.and.returnValue(of(''));
    suggestionsSpy.listBranches.and.returnValue(of([]));
    suggestionsSpy.listBuilds.and.returnValue(of([]));
    options.configureSuggestions?.(suggestionsSpy);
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
        {provide: SchedukeBuildLinkService, useValue: createHermeticResolver()},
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
      expect(text(fixture)).toContain('1 DUT');
      expect(text(fixture)).toContain('Pool of the selected DUT');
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
      expect(text(fixture)).toContain(
        'Enter the pool the selected DUT belongs to'
      );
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
      expect(text(fixture)).toContain('No enrolled brya');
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
      expect(labels).toEqual(['dut-2 (READY)', 'dut-1']);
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
    });

    it('falls back to a manual pool input when no pools are known', async () => {
      const fixture = await createDialog({availablePools: []});
      expect(query(fixture, 'pool-select')).toBeNull();
      expect(text(fixture)).toContain('No enrolled pools detected for brya');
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
        expect(text(fixture)).not.toContain('No enrolled pools detected');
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
      expect(query(fixture, 'skip-provision-note')).not.toBeNull();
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

    it('requires an OS build when the preset provisions an OS', async () => {
      const fixture = await createDialog({
        assignment: makeAssignment({osBuild: ''}),
        preset: makePreset({requiresOsBuild: true}),
        availablePools: ['pool-a'],
      });
      const api = internals(fixture);
      expect(api.osBuildRequired).toBeTrue();
      const input = query<HTMLInputElement>(fixture, 'os-build-input')!;
      expect(input.required).toBeTrue();
      expect(query(fixture, 'os-build-hint')?.textContent).toContain(
        'Required. Enter the Android Desktop OS build ID.'
      );
      expect(submitBtn(fixture).disabled).toBeTrue();

      typeInto(fixture, 'os-build-input', '   ');
      expect(submitBtn(fixture).disabled).toBeTrue();
      typeInto(fixture, 'os-build-input', '15209999');
      expect(submitBtn(fixture).disabled).toBeFalse();
      // No cycle build means nothing to override.
      expect(query(fixture, 'os-build-override-cue')).toBeNull();
    });

    it('shows the cycle build hint for non-LabQual presets', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      expect(query(fixture, 'os-build-hint')?.textContent).toContain(
        'Pre-filled from cycle (15200215). Edit to override.'
      );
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
        'Overrides cycle build 15200215'
      );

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
  });

  describe('test build', () => {
    it('sends a trimmed OPTIONAL test build', async () => {
      const fixture = await createDialog({
        preset: makePreset({testBuild: 'OPTIONAL'}),
        availablePools: ['pool-a'],
      });
      const input = query<HTMLInputElement>(fixture, 'test-build-input')!;
      expect(input.required).toBeFalse();
      expect(text(fixture)).toContain('Optional override for devices');
      expect(submitBtn(fixture).disabled).toBeFalse();

      typeInto(fixture, 'test-build-input', ' 99887766 ');
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({testBuild: '99887766'})
      );
    });

    it('suppresses the test build for NONE presets', async () => {
      const fixture = await createDialog({
        preset: makePreset({testBuild: 'NONE'}),
        availablePools: ['pool-a'],
      });
      const api = internals(fixture);
      expect(api.showTestBuildInput).toBeFalse();
      expect(query(fixture, 'test-build-input')).toBeNull();
      api.testBuild.set('stray');

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({testBuild: ''})
      );
    });

    it('enforces a REQUIRED test build', async () => {
      const fixture = await createDialog({
        preset: makePreset({testBuild: 'REQUIRED', requiresOsBuild: false}),
        availablePools: ['pool-a'],
      });
      expect(internals(fixture).testBuildRequired).toBeTrue();
      expect(
        query<HTMLInputElement>(fixture, 'test-build-input')?.required
      ).toBe(true);
      expect(text(fixture)).toContain('Required because this preset skips');
      expect(query(fixture, 'os-build-input')).toBeNull();
      expect(query(fixture, 'skip-provision-note')).not.toBeNull();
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
      expect(api.tabLabel).toBe('LabQual');
      expect(query(fixture, 'pool-select')).toBeNull();
      expect(query(fixture, 'pool-input')).toBeNull();
      expect(query(fixture, 'os-build-hint')?.textContent).toContain(
        'Satlab stable OS version'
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

    it('shows the cycle OS build hint when assignment.osBuild is set', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [makeDut('dut-labqual-1')],
      });
      const hint = query(fixture, 'os-build-hint')?.textContent ?? '';
      expect(hint).toContain('Pre-filled from cycle (15200215)');
      expect(hint).toContain('use the cycle build');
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
      expect(optionTexts(options)).toEqual(['dut-2 (READY)', 'dut-1 (FAILED)']);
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
      expect(query(fixture, 'labqual-summary')?.textContent).toContain(
        'Launched on 1 of 2 DUTs'
      );
      // View jobs stays hidden while sequential calls are still running.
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
      expect(query(fixture, 'labqual-summary')?.textContent).toContain(
        'Launched on 2 of 2 DUTs'
      );
      expect(query(fixture, 'result-view-jobs-link')).not.toBeNull();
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
      expect(query(fixture, 'labqual-summary')?.textContent).toContain(
        'Launched on 1 of 2 DUTs'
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
      expect(query(fixture, 'labqual-summary')?.textContent).toContain(
        'Launched on 2 of 2 DUTs'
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
      expect(query(fixture, 'result-view-jobs-link')).toBeNull();

      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => new Error('still offline'))
      );
      query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!.click();
      fixture.detectChanges();
      await Promise.resolve();

      expect(query(fixture, 'labqual-row-error')?.textContent).toContain(
        'still offline'
      );
      const retryBtn = query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!;
      expect(retryBtn.disabled).toBeFalse();
      expect(document.activeElement).toBe(retryBtn);
    });

    it('prompts and gates Retry when a retry hits the first supplemental error', async () => {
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

      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => ({message: 'supplemental confirmation required'}))
      );
      query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!.click();
      fixture.detectChanges();
      await Promise.resolve();

      expect(api.requiresSupplementalConfirm()).toBeTrue();
      expect(query(fixture, 'supplemental-box')).not.toBeNull();
      expect(query(fixture, 'submit-launch-btn')).toBeNull();
      expect(
        query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!.disabled
      ).toBeTrue();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));

      // Unchecked retry call is blocked even if invoked directly.
      dashboardSpy.launchPreset.calls.reset();
      api.retryLabqualDut('dut-2');
      expect(dashboardSpy.launchPreset).not.toHaveBeenCalled();

      query<HTMLInputElement>(fixture, 'supplemental-checkbox')!
        .querySelector<HTMLInputElement>('input')!
        .click();
      fixture.detectChanges();
      expect(
        query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!.disabled
      ).toBeFalse();

      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      query<HTMLButtonElement>(fixture, 'labqual-retry-btn')!.click();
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
            error: 'supplemental confirmation required',
            supplementalRequired: true,
          },
          {dutHostname: 'dut-2', state: 'pending'},
          {dutHostname: 'dut-3', state: 'pending'},
        ])
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(api.labqualRows()).toEqual([]);
      expect(query(fixture, 'supplemental-box')).not.toBeNull();
      expect(query(fixture, 'launch-error')?.textContent).toContain(
        'completed while this dialog was open'
      );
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
            error: 'supplemental confirmation required',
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
      expect(query(fixture, 'labqual-summary')?.textContent).toContain(
        'Launched on 1 of 3 DUTs'
      );
      expect(query(fixture, 'supplemental-box')).not.toBeNull();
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
      expect(query(fixture, 'labqual-summary')?.textContent).toContain(
        'Launched on 3 of 3 DUTs'
      );
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));
    });

    it('parses manually entered hostnames when no DUTs are available', async () => {
      const fixture = await createDialog({
        preset: labqualPreset,
        availableDuts: [],
      });
      expect(query(fixture, 'labqual-duts-select')).toBeNull();
      expect(query(fixture, 'labqual-duts-hint')?.textContent).toContain(
        'Enroll a DUT first'
      );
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
      expect(query(fixture, 'duts-loading-note')).not.toBeNull();
      const hint = query(fixture, 'labqual-duts-hint')?.textContent ?? '';
      expect(hint).toContain('DUT list unavailable');
      expect(text(fixture)).not.toContain('Enroll a DUT first');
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
      expect(text(fixture)).not.toContain('Enroll a DUT first');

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
      expect(query(fixture, 'duts-loading-note')).not.toBeNull();
      expect(query(fixture, 'duts-error-warning')).toBeNull();
    });
  });

  describe('labels', () => {
    it('falls back to Unsupported for unknown tabs', async () => {
      const fixture = await createDialog({
        preset: makePreset({tab: 'BOGUS' as PresetTab}),
        availablePools: ['pool-a'],
      });
      expect(internals(fixture).tabLabel).toBe('Unsupported');
      expect(query(fixture, 'dialog-subtitle')?.textContent).toContain(
        'Unsupported v2'
      );
    });

    it('renders the subtitle and preset notes', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      const subtitle = query(fixture, 'dialog-subtitle')?.textContent ?? '';
      expect(subtitle).toContain('DVT Checklist');
      expect(subtitle).toContain('Suite v2');
      expect(subtitle).not.toContain('1 DUT');
      expect(subtitle.replace(/\s+/g, ' ').trim()).toBe(
        'DVT Checklist·brya / vell·Suite v2'
      );
      expect(query(fixture, 'dialog-title')?.textContent?.trim()).toBe(
        'Run CTS Core'
      );
      expect(query(fixture, 'preset-notes')?.textContent).toContain(
        'Run CTS on partner pool'
      );
      expect(internals(fixture).dutOptionLabel(makeDut('d', ' ok '))).toBe(
        'd (ok)'
      );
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
          cliPreview: '  satlab run   -desktop=true -pool=pool-only ',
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
      expect(safeLinks[0].textContent).toContain('LUCI build b8723419901');
      expect(safeLinks[0].getAttribute('rel')).toBe('noopener noreferrer');
      expect(query(fixture, 'unsafe-link')?.textContent).toContain(
        'Blocked non-HTTPS link: javascript:alert(1)'
      );
      expect(query(fixture, 'result-view-jobs-link')).not.toBeNull();
      expect(query(fixture, 'submit-launch-btn')).toBeNull();
      expect(el.querySelector('.cancel-btn')?.textContent).toContain('Close');
      const cliTokens = Array.from(
        el.querySelectorAll('[data-testid="cli-preview"] .cli-token')
      ).map(node => node.textContent);
      expect(cliTokens).toEqual([
        'satlab',
        'run',
        '-desktop=true',
        '-pool=pool-only',
      ]);
      expect(query(fixture, 'cli-preview')?.textContent).toBe(
        'satlab run -desktop=true -pool=pool-only'
      );
      await Promise.resolve();
      expect(document.activeElement).toBe(query(fixture, 'dialog-title'));
    });

    it('exposes link and CLI helpers', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      const api = internals(fixture);
      expect(api.safeLink(' https://ci.chromium.org/ui/b/55 ')).toBe(
        'https://ci.chromium.org/ui/b/55'
      );
      expect(api.safeLink('http://insecure.example.com')).toBeNull();
      expect(api.formatBuildLink('https://ci.chromium.org/ui/b/55')).toBe(
        'LUCI build b55'
      );
      expect(api.cliPreviewTokens('  a  b\tc ')).toEqual(['a', 'b', 'c']);
      expect(api.cliPreviewTokens('   ')).toEqual([]);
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
      expect(query(fixture, 'launch-error')?.textContent).toContain(
        'Invalid OS build target'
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

    const errorCases: Array<{name: string; err: unknown; expected: string}> = [
      {
        name: 'a DEADLINE_EXCEEDED timeout',
        err: {code: 4, message: 'deadline exceeded'},
        expected: 'View jobs',
      },
      {
        name: 'an UNIMPLEMENTED server',
        err: {code: 12, message: 'unknown method'},
        expected: 'Satlab RPC server update required',
      },
      {
        name: 'a plain message',
        err: {code: 2, message: '  pool not found  '},
        expected: 'pool not found',
      },
      {
        name: 'an empty error',
        err: {},
        expected: 'Failed to launch preset.',
      },
      {
        name: 'a null error',
        err: null,
        expected: 'Failed to launch preset.',
      },
    ];
    for (const {name, err, expected} of errorCases) {
      it(`renders ${name}`, async () => {
        const fixture = await createDialog({availablePools: ['pool-a']});
        dashboardSpy.launchPreset.and.returnValue(throwError(() => err));
        submitBtn(fixture).click();
        fixture.detectChanges();
        expect(query(fixture, 'launch-error')?.textContent).toContain(expected);
        expect(query(fixture, 'supplemental-box')).toBeNull();
        expect(dialogRefStub.disableClose).toBeFalse();
      });
    }
  });

  describe('supplemental confirmation', () => {
    const supplementalError = {
      message:
        'rpc error: supplemental confirmation required for completed assignment',
    };

    function checkSupplemental(
      fixture: ComponentFixture<LaunchPresetDialogComponent>
    ): void {
      query<HTMLInputElement>(fixture, 'supplemental-checkbox')!
        .querySelector<HTMLInputElement>('input')!
        .click();
      fixture.detectChanges();
    }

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
      expect(query(fixture, 'supplemental-box')).not.toBeNull();
      expect(query(fixture, 'launch-error')?.textContent).toContain(
        'completed while this dialog was open'
      );
      expect(dialogRefStub.disableClose).toBeFalse();
      expect(api.canSubmit()).toBeFalse();
      expect(submitBtn(fixture).disabled).toBeTrue();

      checkSupplemental(fixture);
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

    it('requires the checkbox for COMPLETED assignments and sends confirmation', async () => {
      const fixture = await createDialog({
        assignment: makeAssignment({state: 'COMPLETED'}),
        availablePools: ['pool-a'],
      });
      expect(query(fixture, 'supplemental-box')).not.toBeNull();
      expect(submitBtn(fixture).disabled).toBeTrue();

      checkSupplemental(fixture);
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

    it('reports a repeated supplemental error verbatim once confirmation is shown', async () => {
      const fixture = await createDialog({
        assignment: makeAssignment({state: 'COMPLETED'}),
        availablePools: ['pool-a'],
      });
      checkSupplemental(fixture);
      dashboardSpy.launchPreset.and.returnValue(
        throwError(() => supplementalError)
      );
      submitBtn(fixture).click();
      fixture.detectChanges();

      expect(internals(fixture).confirmSupplemental()).toBeTrue();
      expect(query(fixture, 'launch-error')?.textContent).toContain(
        supplementalError.message
      );
      expect(query(fixture, 'launch-error')?.textContent).not.toContain(
        'completed while this dialog was open'
      );
    });
  });

  describe('copy CLI preview', () => {
    function launched(
      cliPreview = 'satlab run -pool=pool-a'
    ): ComponentFixture<LaunchPresetDialogComponent> {
      const fixture = createDialogSync({availablePools: ['pool-a']});
      dashboardSpy.launchPreset.and.returnValue(of(makeResult({cliPreview})));
      submitBtn(fixture).click();
      fixture.detectChanges();
      return fixture;
    }

    function copyBtn(
      fixture: ComponentFixture<LaunchPresetDialogComponent>
    ): HTMLButtonElement {
      return query<HTMLButtonElement>(fixture, 'copy-cli-btn')!;
    }

    it('confirms a successful copy and resets after the feedback delay', fakeAsync(() => {
      const fixture = launched();
      clipboardSpy.copy.and.returnValue(true);
      expect(copyBtn(fixture).textContent).toContain('Copy');

      copyBtn(fixture).click();
      fixture.detectChanges();
      expect(clipboardSpy.copy).toHaveBeenCalledOnceWith(
        'satlab run -pool=pool-a'
      );
      expect(internals(fixture).copiedCli()).toBeTrue();
      expect(copyBtn(fixture).textContent).toContain('Copied');
      expect(copyBtn(fixture).textContent).toContain('check');
      expect(copyBtn(fixture).classList).toContain('copy-btn-copied');

      tick(COPY_FEEDBACK_MS - 1);
      fixture.detectChanges();
      expect(internals(fixture).copiedCli()).toBeTrue();

      tick(1);
      fixture.detectChanges();
      expect(internals(fixture).copiedCli()).toBeFalse();
      expect(internals(fixture).copyResetTimer).toBeNull();
      expect(copyBtn(fixture).textContent).toContain('Copy');
      expect(copyBtn(fixture).textContent).not.toContain('Copied');
      expect(copyBtn(fixture).classList).not.toContain('copy-btn-copied');
    }));

    it('reports a failed copy and resets it too', fakeAsync(() => {
      const fixture = launched();
      clipboardSpy.copy.and.returnValue(false);

      copyBtn(fixture).click();
      fixture.detectChanges();
      expect(internals(fixture).copiedCli()).toBeFalse();
      expect(internals(fixture).copyFailed()).toBeTrue();
      expect(copyBtn(fixture).textContent).toContain('Copy failed');
      expect(copyBtn(fixture).textContent).toContain('error_outline');

      tick(COPY_FEEDBACK_MS);
      fixture.detectChanges();
      expect(internals(fixture).copyFailed()).toBeFalse();
      expect(copyBtn(fixture).textContent).not.toContain('Copy failed');
      expect(copyBtn(fixture).textContent).toContain('content_copy');
    }));

    it('restarts the feedback timer on repeated copies', fakeAsync(() => {
      const fixture = launched();
      clipboardSpy.copy.and.returnValue(true);

      copyBtn(fixture).click();
      tick(2000);
      copyBtn(fixture).click();
      tick(2000);
      fixture.detectChanges();
      expect(clipboardSpy.copy).toHaveBeenCalledTimes(2);
      expect(internals(fixture).copiedCli()).toBeTrue();

      tick(COPY_FEEDBACK_MS - 2000);
      fixture.detectChanges();
      expect(internals(fixture).copiedCli()).toBeFalse();
    }));

    it('clears a pending reset timer on destroy', fakeAsync(() => {
      const fixture = launched();
      clipboardSpy.copy.and.returnValue(true);
      copyBtn(fixture).click();
      const api = internals(fixture);
      expect(api.copyResetTimer).not.toBeNull();

      fixture.destroy();
      expect(api.copyResetTimer).toBeNull();
      expect(() => tick(COPY_FEEDBACK_MS)).not.toThrow();
      // The cleared timer never fired.
      expect(api.copiedCli()).toBeTrue();
    }));

    it('destroys cleanly without a pending timer', async () => {
      const fixture = await createDialog({availablePools: ['pool-a']});
      expect(() => fixture.destroy()).not.toThrow();
    });

    it('is a no-op without a CLI preview', fakeAsync(() => {
      const fixture = createDialogSync({availablePools: ['pool-a']});
      const api = internals(fixture);
      api.copyCliPreview();
      expect(clipboardSpy.copy).not.toHaveBeenCalled();

      dashboardSpy.launchPreset.and.returnValue(
        of(makeResult({cliPreview: ''}))
      );
      submitBtn(fixture).click();
      fixture.detectChanges();
      expect(query(fixture, 'launch-success')).not.toBeNull();
      expect(query(fixture, 'copy-cli-btn')).toBeNull();
      expect(query(fixture, 'cli-preview')).toBeNull();
      api.copyCliPreview();
      expect(clipboardSpy.copy).not.toHaveBeenCalled();
      expect(api.copyResetTimer).toBeNull();
      expect(api.copiedCli()).toBeFalse();
    }));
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
      const panelId = osInput.getAttribute('aria-controls');
      const panel = panelId ? document.getElementById(panelId) : null;
      const options = Array.from(
        (panel ?? document).querySelectorAll<HTMLElement>(
          '[data-testid="build-suggestion-option"]'
        )
      );
      expect(options.length).toBe(3);
      expect(options[1].textContent).toContain('(cycle)');

      // Pick another build -> override cue appears; Reset restores & focuses input.
      options[0].click();
      fixture.detectChanges();
      expect(internals(fixture).osBuild()).toBe('15200225');
      expect(query(fixture, 'os-build-override-cue')).not.toBeNull();

      const resetBtn = query<HTMLButtonElement>(fixture, 'os-build-reset-btn')!;
      resetBtn.focus();
      resetBtn.click();
      fixture.detectChanges();
      expect(internals(fixture).osBuild()).toBe('15200215');
      expect(document.activeElement).toBe(osInput);
    });

    it('loads test build suggestions from fixed testBranch and testTarget without a branch switcher', async () => {
      const fixture = await createDialog(
        {
          preset: makePreset({
            requiresOsBuild: false,
            osTarget: '',
            testBuild: 'REQUIRED',
            testBranch: 'git_main-cts',
            testTarget: 'test_suites_x86_64',
          }),
          availablePools: ['pool-a'],
        },
        {
          configureSuggestions: spy => {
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

      // Pasting an arbitrary Drive file ID remains 100% submittable.
      typeInto(fixture, 'test-build-input', '1AbCdEfGhIjKlMnOpQrStUvWxYz');
      expect(submitBtn(fixture).disabled).toBeFalse();
      dashboardSpy.launchPreset.and.returnValue(of(makeResult()));
      submitBtn(fixture).click();
      expect(dashboardSpy.launchPreset).toHaveBeenCalledWith(
        jasmine.objectContaining({testBuild: '1AbCdEfGhIjKlMnOpQrStUvWxYz'})
      );
    });

    it('auto-opens branch browsing for REQUIRED testTarget without testBranch and keeps OPTIONAL compact', async () => {
      const reqFixture = await createDialog(
        {
          preset: makePreset({
            requiresOsBuild: false,
            osTarget: '',
            testBuild: 'REQUIRED',
            testBranch: '',
            testTarget: 'test_suites_x86_64-trunk_staging',
          }),
          availablePools: ['pool-a'],
        },
        {
          configureSuggestions: spy => {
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
        reqField.querySelector('[data-testid="branch-picker"]')
      ).not.toBeNull();

      TestBed.resetTestingModule();
      const optFixture = await createDialog(
        {
          preset: makePreset({
            requiresOsBuild: true,
            osTarget: '',
            testBuild: 'OPTIONAL',
            testBranch: '',
            testTarget: 'test_suites_x86_64',
          }),
          availablePools: ['pool-a'],
        },
        {
          configureSuggestions: spy => {
            spy.listBranches.and.returnValue(of(['git_main-cts']));
          },
        }
      );

      expect(suggestionsSpy.listBranches).not.toHaveBeenCalled();
      const optField = query(optFixture, 'test-build-field')!;
      expect(
        optField.querySelector('[data-testid="branch-picker"]')
      ).toBeNull();
      optField
        .querySelector<HTMLButtonElement>(
          '[data-testid="toggle-branch-picker-btn"]'
        )!
        .click();
      optFixture.detectChanges();
      expect(suggestionsSpy.listBranches).toHaveBeenCalledOnceWith([
        'aosp_x86_64',
        'test_suites_x86_64',
      ]);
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
});
