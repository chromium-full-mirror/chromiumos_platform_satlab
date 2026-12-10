import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MatDialog} from '@angular/material/dialog';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {of, Subject, throwError} from 'rxjs';
import {IDut} from '../../models/dut';
import {
  IAssignmentView,
  IDevicePresetsResponse,
  IPresetView,
} from '../../models/presets';
import {PresetsDashboardService} from '../../services/presets-dashboard.service';
import {LaunchPresetDialogComponent} from '../launch-preset-dialog/launch-preset-dialog.component';
import {RunAllDialogComponent} from '../run-all-dialog/run-all-dialog.component';
import {DashboardPageComponent} from './dashboard-page.component';

function makeDut(hostname: string, status = 'READY'): IDut {
  return {
    address: '192.168.1.2',
    name: hostname,
    hostname,
    board: 'brya',
    model: 'vell',
    pools: ['partner-dvt-pool'],
    poolString: 'partner-dvt-pool',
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
    presetId: 'p-1',
    presetVersion: 1,
    displayName: 'CTS',
    description: 'Core CTS',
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
    presets: [makePreset()],
    ...overrides,
  };
}

describe('DashboardPageComponent', () => {
  interface DashboardPageInternals {
    refresh(forceRefresh: boolean): void;
    onTabKeydown(event: KeyboardEvent, currentIndex: number): void;
    getReadyDutCount(assignment: IAssignmentView): number | null;
    getTotalDutCount(assignment: IAssignmentView): number | null;
    selectedTab(): string;
    selectedDevice(): string;
    hasLoaded(): boolean;
    isLoading(): boolean;
    assignments(): readonly IAssignmentView[];
    dutsLoaded(): boolean;
    deviceOptions(): ReadonlyArray<{key: string; label: string}>;
  }

  let fixture: ComponentFixture<DashboardPageComponent>;
  let dashboardSpy: jasmine.SpyObj<PresetsDashboardService>;
  let dialogSpy: jasmine.SpyObj<MatDialog>;

  function page(): DashboardPageInternals {
    return fixture.componentInstance as unknown as DashboardPageInternals;
  }

  function createPage(): HTMLElement {
    fixture = TestBed.createComponent(DashboardPageComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function byTestId<T extends HTMLElement = HTMLElement>(
    testId: string
  ): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(
      `[data-testid="${testId}"]`
    );
  }

  function presetsResponse(
    assignments: IAssignmentView[]
  ): IDevicePresetsResponse {
    return {assignments, lastUpdatedTime: null, stale: false};
  }

  function tabCount(state: string): string | undefined {
    return byTestId(`tab-${state}`)
      ?.querySelector('.tab-count')
      ?.textContent?.trim();
  }

  function renderedCardTitles(): string[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        'app-assignment-card .card-title'
      )
    ).map(title => title.textContent?.trim() ?? '');
  }

  function openDeviceOptions(): HTMLElement[] {
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLElement>('.mat-mdc-select-trigger')
      ?.click();
    fixture.detectChanges();
    const panels = document.querySelectorAll('.dashboard-select-panel');
    const panel = panels[panels.length - 1];
    return Array.from(panel?.querySelectorAll<HTMLElement>('mat-option') ?? []);
  }

  function selectDevice(label: string): void {
    const option = openDeviceOptions().find(
      opt => opt.textContent?.trim() === label
    );
    expect(option).withContext(`device option "${label}"`).toBeDefined();
    option?.click();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    dashboardSpy = jasmine.createSpyObj<PresetsDashboardService>(
      'PresetsDashboardService',
      [
        'getDevicePresets',
        'listEnrolledDuts',
        'getPoolsForDevice',
        'getDutsForDevice',
      ]
    );
    dashboardSpy.listEnrolledDuts.and.returnValue(of([]));
    dashboardSpy.getPoolsForDevice.and.returnValue(['pool-1']);
    dashboardSpy.getDutsForDevice.and.returnValue([]);

    dialogSpy = jasmine.createSpyObj<MatDialog>('MatDialog', ['open']);

    await TestBed.configureTestingModule({
      imports: [DashboardPageComponent, NoopAnimationsModule],
      providers: [
        {provide: PresetsDashboardService, useValue: dashboardSpy},
        {provide: MatDialog, useValue: dialogSpy},
      ],
    })
      .overrideComponent(DashboardPageComponent, {
        set: {
          providers: [{provide: MatDialog, useValue: dialogSpy}],
        },
      })
      .compileComponents();
  });

  it('loads assignments and passes live DUT readiness', () => {
    dashboardSpy.listEnrolledDuts.and.returnValue(
      of([makeDut('dut-1', 'READY'), makeDut('dut-2', 'NEEDS_REPAIR')])
    );
    const resp: IDevicePresetsResponse = {
      assignments: [
        makeAssignment({
          assignmentId: 'a-active',
          displayName: 'Active DVT',
          state: 'ACTIVE',
        }),
        makeAssignment({
          assignmentId: 'a-done',
          displayName: 'Completed EVT',
          state: 'COMPLETED',
        }),
        makeAssignment({
          assignmentId: 'a-next',
          displayName: 'Upcoming PVT',
          state: 'UPCOMING',
        }),
      ],
      lastUpdatedTime: new Date('2026-12-01T15:00:00Z'),
      stale: false,
    };
    dashboardSpy.getDevicePresets.and.returnValue(of(resp));

    const el = createPage();
    expect(dashboardSpy.getDevicePresets).toHaveBeenCalledWith(false);
    expect(el.textContent).toContain('Active DVT');
    expect(el.textContent).not.toContain('Completed EVT');
    expect(byTestId('stale-banner')).toBeNull();
    expect(byTestId('last-updated')).not.toBeNull();
    expect(byTestId('dut-readiness')?.textContent?.trim()).toBe(
      '1/2 DUTs ready'
    );
    expect(byTestId('tab-active')?.getAttribute('aria-controls')).toBe(
      'assignments-tabpanel'
    );
  });

  it('displays sleek stale banner, hides duplicate header timestamp, and refreshes with forceRefresh=true', () => {
    const resp: IDevicePresetsResponse = {
      assignments: [makeAssignment()],
      lastUpdatedTime: new Date('2026-12-01T15:00:00Z'),
      stale: true,
    };
    dashboardSpy.getDevicePresets.and.returnValue(of(resp));

    createPage();

    const staleBanner = byTestId('stale-banner');
    expect(staleBanner).not.toBeNull();
    expect(staleBanner?.textContent).toContain(
      'Unable to refresh checklists. Showing saved data'
    );
    expect(staleBanner?.textContent).not.toContain('MoblabAPI');
    expect(byTestId('last-updated')).toBeNull();

    byTestId<HTMLButtonElement>('refresh-btn')?.click();
    expect(dashboardSpy.getDevicePresets).toHaveBeenCalledWith(true);
    expect(dashboardSpy.listEnrolledDuts).toHaveBeenCalledTimes(2);
  });

  it('opens LaunchPresetDialog and RunAllDialog when buttons are clicked', () => {
    const assignment = makeAssignment({
      presets: [
        makePreset(),
        makePreset({presetId: 'p-b', displayName: 'GTS'}),
      ],
    });
    dashboardSpy.getDevicePresets.and.returnValue(
      of({assignments: [assignment], lastUpdatedTime: null, stale: false})
    );

    createPage();

    byTestId<HTMLButtonElement>('run-preset-btn')?.click();
    expect(dialogSpy.open).toHaveBeenCalledWith(
      LaunchPresetDialogComponent,
      jasmine.objectContaining({
        panelClass: 'dashboard-dialog',
        data: jasmine.objectContaining({
          assignment,
          preset: assignment.presets[0],
          availablePools: ['pool-1'],
        }),
      })
    );

    byTestId<HTMLButtonElement>('run-all-btn')?.click();
    expect(dialogSpy.open).toHaveBeenCalledWith(
      RunAllDialogComponent,
      jasmine.objectContaining({
        panelClass: 'dashboard-dialog',
        data: jasmine.objectContaining({
          assignment,
          availablePools: ['pool-1'],
          availableDuts: [],
        }),
      })
    );
  });

  it('shows loading spinner while initial fetch is pending', () => {
    const pending$ = new Subject<IDevicePresetsResponse>();
    dashboardSpy.getDevicePresets.and.returnValue(pending$.asObservable());

    createPage();
    expect(byTestId('loading-state')).not.toBeNull();

    pending$.next({assignments: [], lastUpdatedTime: null, stale: false});
    pending$.complete();
    fixture.detectChanges();

    expect(byTestId('loading-state')).toBeNull();
    expect(byTestId('empty-state')).not.toBeNull();
  });

  it('shows the loading state, not the empty state, while retrying a failed initial load', () => {
    const retry$ = new Subject<IDevicePresetsResponse>();
    dashboardSpy.getDevicePresets.and.returnValues(
      throwError(() => new Error('Checklist server unavailable')),
      retry$.asObservable()
    );

    const el = createPage();
    expect(byTestId('error-state-card')?.textContent).toContain(
      'Unable to load checklists'
    );
    expect(byTestId('error-state-card')?.textContent).toContain(
      'Checklist server unavailable'
    );
    expect(byTestId('error-banner')).toBeNull();
    expect(byTestId('loading-state')).toBeNull();
    expect(byTestId('empty-state')).toBeNull();
    expect(page().hasLoaded()).toBeFalse();

    byTestId<HTMLButtonElement>('error-state-retry-btn')?.click();
    fixture.detectChanges();

    expect(dashboardSpy.getDevicePresets).toHaveBeenCalledWith(true);
    expect(byTestId('loading-state')).not.toBeNull();
    expect(byTestId('empty-state')).toBeNull();
    expect(byTestId('error-state-card')).toBeNull();
    expect(el.textContent).not.toContain('No checklists assigned');
    expect(page().hasLoaded()).toBeFalse();

    retry$.next(presetsResponse([makeAssignment()]));
    retry$.complete();
    fixture.detectChanges();

    expect(page().hasLoaded()).toBeTrue();
    expect(byTestId('loading-state')).toBeNull();
    expect(byTestId('error-state-card')).toBeNull();
    expect(byTestId('assignments-list')?.textContent).toContain(
      'DVT Checklist'
    );
  });

  it('keeps loaded assignments with an error banner when a later refresh fails, and clears it on retry', () => {
    dashboardSpy.getDevicePresets.and.returnValues(
      of(presetsResponse([makeAssignment()])),
      throwError(() => ({message: '  Refresh failed  '})),
      of(
        presetsResponse([
          makeAssignment(),
          makeAssignment({assignmentId: 'a-2', displayName: 'EVT Checklist'}),
        ])
      )
    );

    const el = createPage();
    byTestId<HTMLButtonElement>('refresh-btn')?.click();
    fixture.detectChanges();

    const banner = byTestId('error-banner');
    expect(banner?.textContent).toContain('Refresh failed');
    expect(byTestId('error-state-card')).toBeNull();
    expect(byTestId('empty-state')).toBeNull();
    expect(page().hasLoaded()).toBeTrue();
    expect(renderedCardTitles()).toEqual(['DVT Checklist']);

    banner?.querySelector<HTMLButtonElement>('button')?.click();
    fixture.detectChanges();

    expect(dashboardSpy.getDevicePresets).toHaveBeenCalledTimes(3);
    expect(byTestId('error-banner')).toBeNull();
    expect(el.textContent).not.toContain('Refresh failed');
    expect(renderedCardTitles()).toEqual(['DVT Checklist', 'EVT Checklist']);
  });

  it('shows a DUT error notice that stays visible during retry while presets still load', () => {
    const firstRetry$ = new Subject<IDut[]>();
    const secondRetry$ = new Subject<IDut[]>();
    dashboardSpy.listEnrolledDuts.and.returnValues(
      throwError(() => new Error('boom.')),
      firstRetry$.asObservable(),
      secondRetry$.asObservable()
    );
    dashboardSpy.getDevicePresets.and.returnValue(
      of(presetsResponse([makeAssignment()]))
    );

    createPage();

    const notice = byTestId('duts-error-notice');
    expect(notice?.textContent).toContain("Couldn't load enrolled DUTs: boom.");
    expect(notice?.textContent).not.toContain('boom..');
    expect(notice?.textContent).toContain(
      'DUT readiness and DUT/pool choices may be incomplete.'
    );
    expect(byTestId('assignments-list')?.textContent).toContain(
      'DVT Checklist'
    );
    expect(byTestId('dut-readiness')).toBeNull();
    expect(page().dutsLoaded()).toBeFalse();
    const retryBtn = () => byTestId<HTMLButtonElement>('duts-retry-btn');
    expect(retryBtn()?.disabled).toBeFalse();
    expect(retryBtn()?.textContent?.trim()).toBe('Retry');

    retryBtn()?.click();
    fixture.detectChanges();

    // The previous error stays visible with a disabled Retry while pending.
    expect(dashboardSpy.listEnrolledDuts).toHaveBeenCalledTimes(2);
    expect(byTestId('duts-error-notice')?.textContent).toContain(
      "Couldn't load enrolled DUTs: boom."
    );
    expect(retryBtn()?.disabled).toBeTrue();
    expect(retryBtn()?.textContent?.trim()).toBe('Retrying...');

    // A failed retry replaces the message and re-enables Retry.
    firstRetry$.error({code: 4});
    fixture.detectChanges();
    expect(byTestId('duts-error-notice')?.textContent).toContain(
      "Couldn't load enrolled DUTs: request timed out."
    );
    expect(byTestId('duts-error-notice')?.textContent).not.toContain('boom');
    expect(retryBtn()?.disabled).toBeFalse();
    expect(retryBtn()?.textContent?.trim()).toBe('Retry');
    expect(page().dutsLoaded()).toBeFalse();

    retryBtn()?.click();
    fixture.detectChanges();
    expect(dashboardSpy.listEnrolledDuts).toHaveBeenCalledTimes(3);
    expect(retryBtn()?.disabled).toBeTrue();

    secondRetry$.next([makeDut('dut-1', 'READY')]);
    secondRetry$.complete();
    fixture.detectChanges();

    expect(page().dutsLoaded()).toBeTrue();
    expect(byTestId('duts-error-notice')).toBeNull();
    expect(byTestId('dut-readiness')?.textContent?.trim()).toBe(
      '1/1 DUT ready'
    );
    // Presets are not re-fetched by a DUT retry.
    expect(dashboardSpy.getDevicePresets).toHaveBeenCalledTimes(1);
  });

  it('keeps the DUT error notice during a forced refresh until DUTs load', () => {
    const refreshDuts$ = new Subject<IDut[]>();
    dashboardSpy.listEnrolledDuts.and.returnValues(
      throwError(() => new Error('offline')),
      refreshDuts$.asObservable()
    );
    dashboardSpy.getDevicePresets.and.returnValue(
      of(presetsResponse([makeAssignment()]))
    );

    createPage();
    expect(byTestId('duts-error-notice')?.textContent).toContain(
      "Couldn't load enrolled DUTs: offline."
    );

    byTestId<HTMLButtonElement>('refresh-btn')?.click();
    fixture.detectChanges();
    expect(dashboardSpy.listEnrolledDuts).toHaveBeenCalledTimes(2);
    expect(byTestId('duts-error-notice')).not.toBeNull();
    expect(byTestId<HTMLButtonElement>('duts-retry-btn')?.disabled).toBeTrue();

    refreshDuts$.next([]);
    refreshDuts$.complete();
    fixture.detectChanges();
    expect(byTestId('duts-error-notice')).toBeNull();
    expect(page().dutsLoaded()).toBeTrue();
  });

  it('maps DUT fetch timeouts and message-less errors to readable notices', () => {
    dashboardSpy.getDevicePresets.and.returnValue(
      of(presetsResponse([makeAssignment()]))
    );
    const cases: Array<{error: unknown; expected: string}> = [
      {
        error: {code: 4, message: 'deadline'},
        expected: "Couldn't load enrolled DUTs: request timed out.",
      },
      {error: {}, expected: "Couldn't load enrolled DUTs: unknown error."},
      {
        error: 'not an object',
        expected: "Couldn't load enrolled DUTs: unknown error.",
      },
      {
        error: new Error('Lost connection...'),
        expected: "Couldn't load enrolled DUTs: Lost connection.",
      },
    ];

    for (const {error, expected} of cases) {
      dashboardSpy.listEnrolledDuts.and.returnValue(throwError(() => error));
      createPage();
      expect(byTestId('duts-error-notice')?.textContent)
        .withContext(JSON.stringify(error))
        .toContain(expected);
      expect(byTestId('assignments-list')).not.toBeNull();
      fixture.destroy();
    }
  });

  it('maps checklist load error codes to user-facing error card messages', () => {
    const cases: Array<{error: unknown; expected: string}> = [
      {
        error: {code: 12, message: 'unimplemented'},
        expected: 'Satlab RPC server update required',
      },
      {
        error: {code: 4, message: 'deadline exceeded'},
        expected: 'Timed out loading checklists',
      },
      {
        error: {},
        expected: 'Failed to load preset assignments from Satlab RPC server.',
      },
      {
        error: {message: '   '},
        expected: 'Failed to load preset assignments from Satlab RPC server.',
      },
    ];

    for (const {error, expected} of cases) {
      dashboardSpy.getDevicePresets.and.returnValue(throwError(() => error));
      createPage();
      const card = byTestId('error-state-card');
      expect(card?.textContent)
        .withContext(JSON.stringify(error))
        .toContain(expected);
      expect(byTestId('error-banner')).toBeNull();
      expect(byTestId('empty-state')).toBeNull();
      expect(page().hasLoaded()).toBeFalse();
      fixture.destroy();
    }
  });

  it('dedupes device options case-insensitively and filters assignments and counts by device', () => {
    dashboardSpy.getDevicePresets.and.returnValue(
      of(
        presetsResponse([
          makeAssignment({
            assignmentId: 'a-1',
            displayName: 'Brya Active',
            board: 'Brya',
            model: 'Model',
          }),
          makeAssignment({
            assignmentId: 'a-2',
            displayName: 'brya Completed',
            state: 'COMPLETED',
            board: 'brya ',
            model: 'model',
          }),
          makeAssignment({
            assignmentId: 'a-3',
            displayName: 'Octopus Active',
            board: 'octopus',
            model: 'Kracko',
          }),
          makeAssignment({
            assignmentId: 'a-4',
            displayName: 'Atlas Active',
            board: 'atlas',
            model: 'atlas',
          }),
        ])
      )
    );

    createPage();
    expect(page().deviceOptions()).toEqual([
      {key: 'atlas / atlas', label: 'atlas / atlas'},
      {key: 'brya / model', label: 'Brya / Model'},
      {key: 'octopus / kracko', label: 'octopus / Kracko'},
    ]);
    expect(openDeviceOptions().map(opt => opt.textContent?.trim())).toEqual([
      'All devices',
      'atlas / atlas',
      'Brya / Model',
      'octopus / Kracko',
    ]);
    expect(tabCount('active')).toBe('3');
    expect(tabCount('completed')).toBe('1');

    // Close the open panel by picking the device.
    const bryaOption = Array.from(
      document.querySelectorAll<HTMLElement>(
        '.dashboard-select-panel mat-option'
      )
    ).find(opt => opt.textContent?.trim() === 'Brya / Model');
    bryaOption?.click();
    fixture.detectChanges();

    expect(page().selectedDevice()).toBe('brya / model');
    expect(tabCount('active')).toBe('1');
    expect(tabCount('completed')).toBe('1');
    expect(tabCount('upcoming')).toBe('0');
    expect(renderedCardTitles()).toEqual(['Brya Active']);

    byTestId<HTMLButtonElement>('tab-completed')?.click();
    fixture.detectChanges();
    expect(page().selectedTab()).toBe('COMPLETED');
    expect(renderedCardTitles()).toEqual(['brya Completed']);

    byTestId<HTMLButtonElement>('tab-upcoming')?.click();
    fixture.detectChanges();
    expect(byTestId('empty-state')?.textContent).toContain(
      'No upcoming checklists'
    );

    byTestId<HTMLButtonElement>('tab-active')?.click();
    selectDevice('octopus / Kracko');
    expect(renderedCardTitles()).toEqual(['Octopus Active']);
    expect(tabCount('active')).toBe('1');
    expect(tabCount('completed')).toBe('0');

    selectDevice('All devices');
    expect(page().selectedDevice()).toBe('');
    expect(renderedCardTitles()).toEqual([
      'Brya Active',
      'Octopus Active',
      'Atlas Active',
    ]);
  });

  it('keeps the device filter across refreshes while the selected device is still present', () => {
    const brya = makeAssignment({
      assignmentId: 'a-brya',
      displayName: 'Brya DVT',
    });
    const octopus = makeAssignment({
      assignmentId: 'a-octopus',
      displayName: 'Octopus DVT',
      board: 'octopus',
      model: 'kracko',
    });
    dashboardSpy.getDevicePresets.and.returnValues(
      of(presetsResponse([brya, octopus])),
      of(
        presetsResponse([
          makeAssignment({
            assignmentId: 'a-brya-2',
            displayName: 'Brya EVT',
            board: 'BRYA',
            model: ' Vell ',
          }),
          octopus,
        ])
      ),
      of(presetsResponse([brya]))
    );

    createPage();
    selectDevice('octopus / kracko');
    expect(page().selectedDevice()).toBe('octopus / kracko');

    // Still present after refresh: selection is kept.
    page().refresh(true);
    fixture.detectChanges();
    expect(page().selectedDevice()).toBe('octopus / kracko');
    expect(renderedCardTitles()).toEqual(['Octopus DVT']);

    selectDevice('BRYA /  Vell');
    expect(page().selectedDevice()).toBe('brya / vell');
    expect(renderedCardTitles()).toEqual(['Brya EVT']);

    // Same device with different casing remains selected.
    page().refresh(true);
    fixture.detectChanges();
    expect(page().selectedDevice()).toBe('brya / vell');
    expect(renderedCardTitles()).toEqual(['Brya DVT']);

    expect(dashboardSpy.getDevicePresets.calls.allArgs()).toEqual([
      [false],
      [true],
      [true],
    ]);
  });

  it('resets the device filter when the selected device is gone after refresh', () => {
    dashboardSpy.getDevicePresets.and.returnValues(
      of(
        presetsResponse([
          makeAssignment({assignmentId: 'a-brya', displayName: 'Brya DVT'}),
          makeAssignment({
            assignmentId: 'a-octopus',
            displayName: 'Octopus DVT',
            board: 'octopus',
            model: 'kracko',
          }),
        ])
      ),
      of(
        presetsResponse([
          makeAssignment({assignmentId: 'a-brya', displayName: 'Brya DVT'}),
        ])
      )
    );

    createPage();
    selectDevice('octopus / kracko');
    expect(renderedCardTitles()).toEqual(['Octopus DVT']);

    page().refresh(true);
    fixture.detectChanges();

    expect(page().selectedDevice()).toBe('');
    expect(renderedCardTitles()).toEqual(['Brya DVT']);
    expect(
      page()
        .deviceOptions()
        .map(opt => opt.key)
    ).toEqual(['brya / vell']);
  });

  it('moves tab selection and focus with arrow, Home, and End keys', () => {
    dashboardSpy.getDevicePresets.and.returnValue(
      of(presetsResponse([makeAssignment()]))
    );
    createPage();

    const tabs = ['active', 'completed', 'upcoming'].map(state =>
      byTestId<HTMLButtonElement>(`tab-${state}`)
    );
    const press = (index: number, key: string): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
      });
      tabs[index]?.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    };

    let event = press(0, 'ArrowLeft');
    expect(event.defaultPrevented).toBeTrue();
    expect(page().selectedTab()).toBe('UPCOMING');
    expect(document.activeElement).toBe(tabs[2]);
    expect(tabs[2]?.getAttribute('aria-selected')).toBe('true');
    expect(tabs[2]?.tabIndex).toBe(0);
    expect(tabs[0]?.tabIndex).toBe(-1);

    event = press(2, 'ArrowRight');
    expect(event.defaultPrevented).toBeTrue();
    expect(page().selectedTab()).toBe('ACTIVE');
    expect(document.activeElement).toBe(tabs[0]);

    event = press(0, 'ArrowRight');
    expect(event.defaultPrevented).toBeTrue();
    expect(page().selectedTab()).toBe('COMPLETED');
    expect(document.activeElement).toBe(tabs[1]);

    event = press(1, 'ArrowLeft');
    expect(page().selectedTab()).toBe('ACTIVE');
    expect(document.activeElement).toBe(tabs[0]);

    event = press(0, 'End');
    expect(event.defaultPrevented).toBeTrue();
    expect(page().selectedTab()).toBe('UPCOMING');
    expect(document.activeElement).toBe(tabs[2]);

    event = press(2, 'Home');
    expect(event.defaultPrevented).toBeTrue();
    expect(page().selectedTab()).toBe('ACTIVE');
    expect(document.activeElement).toBe(tabs[0]);

    event = press(0, 'a');
    expect(event.defaultPrevented).toBeFalse();
    expect(page().selectedTab()).toBe('ACTIVE');
    expect(
      (fixture.nativeElement as HTMLElement)
        .querySelector('#assignments-tabpanel')
        ?.getAttribute('aria-labelledby')
    ).toBe('tab-active');
  });

  it('handles tab keys before the tab buttons are rendered', () => {
    dashboardSpy.getDevicePresets.and.returnValue(of(presetsResponse([])));
    fixture = TestBed.createComponent(DashboardPageComponent);

    const event = new KeyboardEvent('keydown', {key: 'End', cancelable: true});
    page().onTabKeydown(event, 0);

    expect(event.defaultPrevented).toBeTrue();
    expect(page().selectedTab()).toBe('UPCOMING');
  });

  it('ignores an out-of-order response from a superseded refresh', () => {
    const first$ = new Subject<IDevicePresetsResponse>();
    const second$ = new Subject<IDevicePresetsResponse>();
    dashboardSpy.getDevicePresets.and.returnValues(
      first$.asObservable(),
      second$.asObservable()
    );

    createPage();
    expect(page().isLoading()).toBeTrue();
    page().refresh(true);
    fixture.detectChanges();

    // The superseded request is unsubscribed (switchMap) without flashing empty.
    expect(first$.observed).toBeFalse();
    expect(page().isLoading()).toBeTrue();
    expect(byTestId('loading-state')).not.toBeNull();
    expect(byTestId('empty-state')).toBeNull();
    expect(byTestId<HTMLButtonElement>('refresh-btn')?.disabled).toBeTrue();
    expect(byTestId('refresh-btn')?.textContent).toContain('Refreshing...');

    second$.next(
      presetsResponse([makeAssignment({displayName: 'Newest Checklist'})])
    );
    second$.complete();
    fixture.detectChanges();

    first$.next(
      presetsResponse([makeAssignment({displayName: 'Outdated Checklist'})])
    );
    first$.complete();
    fixture.detectChanges();

    expect(page().isLoading()).toBeFalse();
    expect(byTestId('loading-state')).toBeNull();
    expect(byTestId<HTMLButtonElement>('refresh-btn')?.disabled).toBeFalse();
    expect(renderedCardTitles()).toEqual(['Newest Checklist']);
  });

  it('groups unknown assignment states under Active with a non-launchable unknown badge', () => {
    dashboardSpy.getDevicePresets.and.returnValue(
      of(
        presetsResponse([
          makeAssignment({
            assignmentId: 'a-active',
            displayName: 'Active',
            presets: [
              makePreset({presetId: 'p-a'}),
              makePreset({presetId: 'p-b', displayName: 'GTS'}),
            ],
          }),
          makeAssignment({
            assignmentId: 'a-paused',
            displayName: 'Paused',
            state: 'PAUSED',
          }),
          makeAssignment({
            assignmentId: 'a-blank',
            displayName: 'Blank',
            state: '',
          }),
          makeAssignment({
            assignmentId: 'a-done',
            displayName: 'Done',
            state: 'COMPLETED',
          }),
        ])
      )
    );

    const el = createPage();

    expect(tabCount('active')).toBe('3');
    expect(tabCount('completed')).toBe('1');
    expect(tabCount('upcoming')).toBe('0');
    expect(renderedCardTitles()).toEqual(['Active', 'Paused', 'Blank']);

    const cards = Array.from(el.querySelectorAll('app-assignment-card'));
    const unknownCards = cards.filter(
      card =>
        card
          .querySelector('[data-testid="assignment-state-badge"]')
          ?.classList.contains('state-unknown')
    );
    expect(unknownCards.length).toBe(2);
    expect(
      unknownCards.map(
        card =>
          card
            .querySelector('[data-testid="assignment-state-badge"]')
            ?.textContent?.trim()
      )
    ).toEqual(['PAUSED', 'Unknown']);
    for (const card of unknownCards) {
      expect(card.querySelector('[data-testid="run-all-btn"]')).toBeNull();
    }
    expect(
      cards[0].querySelector<HTMLButtonElement>('[data-testid="run-all-btn"]')
        ?.disabled
    ).toBeFalse();
  });

  it('reports DUT counts only after DUTs load, normalizing devices and ignoring hostless DUTs', () => {
    const duts$ = new Subject<IDut[]>();
    dashboardSpy.listEnrolledDuts.and.returnValue(duts$.asObservable());
    const brya = makeAssignment({board: 'Brya', model: 'VELL '});
    const octopus = makeAssignment({
      assignmentId: 'a-octopus',
      board: 'octopus',
      model: 'kracko',
    });
    const missingDevice = makeAssignment({
      board: null as unknown as string,
      model: undefined as unknown as string,
    });
    dashboardSpy.getDevicePresets.and.returnValue(
      of(presetsResponse([brya, octopus]))
    );

    createPage();
    expect(page().getReadyDutCount(brya)).toBeNull();
    expect(page().getTotalDutCount(brya)).toBeNull();
    expect(byTestId('dut-readiness')).toBeNull();

    duts$.next([
      {...makeDut('dut-1', 'Ready '), board: ' BRYA'},
      makeDut('dut-2', 'NEEDS_REPAIR'),
      {...makeDut('dut-3'), status: undefined as unknown as string},
      makeDut('', 'READY'),
      {
        ...makeDut('dut-4', 'READY'),
        board: null as unknown as string,
        model: null as unknown as string,
      },
    ]);
    duts$.complete();
    fixture.detectChanges();

    expect(page().getReadyDutCount(brya)).toBe(1);
    expect(page().getTotalDutCount(brya)).toBe(3);
    expect(page().getReadyDutCount(octopus)).toBe(0);
    expect(page().getTotalDutCount(octopus)).toBe(0);
    expect(page().getReadyDutCount(missingDevice)).toBe(1);
    expect(page().getTotalDutCount(missingDevice)).toBe(1);
    expect(
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll(
          '[data-testid="dut-readiness"]'
        )
      ).map(node => node.textContent?.trim())
    ).toEqual(['1/3 DUTs ready', '0/0 DUTs ready']);
  });

  it('reports no DUT counts when the enrolled DUT list is empty', () => {
    const assignment = makeAssignment();
    dashboardSpy.listEnrolledDuts.and.returnValue(of([]));
    dashboardSpy.getDevicePresets.and.returnValue(
      of(presetsResponse([assignment]))
    );

    createPage();

    expect(page().dutsLoaded()).toBeTrue();
    expect(page().getReadyDutCount(assignment)).toBeNull();
    expect(page().getTotalDutCount(assignment)).toBeNull();
    expect(byTestId('dut-readiness')).toBeNull();
  });

  it('stops processing preset and DUT responses after destroy', () => {
    const presets$ = new Subject<IDevicePresetsResponse>();
    const duts$ = new Subject<IDut[]>();
    dashboardSpy.getDevicePresets.and.returnValue(presets$.asObservable());
    dashboardSpy.listEnrolledDuts.and.returnValue(duts$.asObservable());

    createPage();
    const instance = page();
    expect(presets$.observed).toBeTrue();
    expect(duts$.observed).toBeTrue();

    fixture.destroy();

    expect(presets$.observed).toBeFalse();
    expect(duts$.observed).toBeFalse();
    expect(() => {
      presets$.next(presetsResponse([makeAssignment()]));
      duts$.next([makeDut('dut-1')]);
      presets$.error(new Error('late'));
      duts$.error(new Error('late'));
    }).not.toThrow();
    expect(instance.assignments()).toEqual([]);
    expect(instance.hasLoaded()).toBeFalse();
    expect(instance.dutsLoaded()).toBeFalse();
  });

  it('loads presets with forceRefresh=false on init and re-fetches DUTs only on forced refresh', () => {
    const updated = new Date('2026-12-02T10:00:00Z');
    dashboardSpy.getDevicePresets.and.returnValues(
      of(presetsResponse([makeAssignment()])),
      of({
        assignments: [makeAssignment()],
        lastUpdatedTime: updated,
        stale: false,
      })
    );

    createPage();
    expect(dashboardSpy.getDevicePresets.calls.allArgs()).toEqual([[false]]);
    expect(dashboardSpy.listEnrolledDuts).toHaveBeenCalledTimes(1);
    expect(byTestId('last-updated')).toBeNull();

    byTestId<HTMLButtonElement>('refresh-btn')?.click();
    fixture.detectChanges();

    expect(dashboardSpy.getDevicePresets.calls.allArgs()).toEqual([
      [false],
      [true],
    ]);
    expect(dashboardSpy.listEnrolledDuts).toHaveBeenCalledTimes(2);
    expect(byTestId('last-updated')).not.toBeNull();
  });

  it('passes DUT loading and error context to LaunchPresetDialog', () => {
    const duts$ = new Subject<IDut[]>();
    const assignment = makeAssignment();
    const dut = makeDut('dut-1');
    dashboardSpy.listEnrolledDuts.and.returnValue(duts$.asObservable());
    dashboardSpy.getDutsForDevice.and.returnValue([dut]);
    dashboardSpy.getDevicePresets.and.returnValue(
      of({assignments: [assignment], lastUpdatedTime: null, stale: false})
    );

    fixture = TestBed.createComponent(DashboardPageComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const clickRunPreset = () =>
      el
        .querySelector<HTMLButtonElement>('[data-testid="run-preset-btn"]')
        ?.click();

    clickRunPreset();
    expect(dialogSpy.open).toHaveBeenCalledOnceWith(
      LaunchPresetDialogComponent,
      jasmine.objectContaining({
        data: {
          assignment,
          preset: assignment.presets[0],
          availablePools: ['pool-1'],
          availableDuts: [dut],
          dutsLoading: true,
          dutsError: null,
        },
      })
    );
    expect(dashboardSpy.getPoolsForDevice).toHaveBeenCalledWith(
      [],
      'brya',
      'vell'
    );

    duts$.error(new Error('boom'));
    fixture.detectChanges();
    clickRunPreset();

    expect(dialogSpy.open).toHaveBeenCalledTimes(2);
    expect(dialogSpy.open.calls.mostRecent().args).toEqual([
      LaunchPresetDialogComponent,
      jasmine.objectContaining({
        data: jasmine.objectContaining({
          availablePools: ['pool-1'],
          availableDuts: [dut],
          dutsLoading: false,
          dutsError: "Couldn't load enrolled DUTs: boom.",
        }),
      }),
    ]);
  });

  it('passes DUT loading and error context to RunAllDialog', () => {
    const duts$ = new Subject<IDut[]>();
    const assignment = makeAssignment({
      presets: [
        makePreset(),
        makePreset({presetId: 'p-b', displayName: 'GTS'}),
      ],
    });
    const dut = makeDut('dut-1');
    const retry$ = new Subject<IDut[]>();
    dashboardSpy.listEnrolledDuts.and.returnValues(
      duts$.asObservable(),
      retry$.asObservable()
    );
    dashboardSpy.getDutsForDevice.and.returnValue([dut]);
    dashboardSpy.getDevicePresets.and.returnValue(
      of({assignments: [assignment], lastUpdatedTime: null, stale: false})
    );

    fixture = TestBed.createComponent(DashboardPageComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const clickRunAll = () =>
      el
        .querySelector<HTMLButtonElement>('[data-testid="run-all-btn"]')
        ?.click();

    clickRunAll();
    expect(dialogSpy.open).toHaveBeenCalledOnceWith(
      RunAllDialogComponent,
      jasmine.objectContaining({
        data: {
          assignment,
          availablePools: ['pool-1'],
          availableDuts: [dut],
          dutsLoading: true,
          dutsError: null,
        },
      })
    );

    duts$.error({code: 4});
    fixture.detectChanges();
    clickRunAll();
    expect(dialogSpy.open.calls.mostRecent().args).toEqual([
      RunAllDialogComponent,
      jasmine.objectContaining({
        data: jasmine.objectContaining({
          assignment,
          dutsLoading: false,
          dutsError: "Couldn't load enrolled DUTs: request timed out.",
        }),
      }),
    ]);

    el
      .querySelector<HTMLButtonElement>('[data-testid="duts-retry-btn"]')
      ?.click();
    fixture.detectChanges();
    clickRunAll();
    // While the retry is pending the previous error is still reported.
    expect(dialogSpy.open.calls.mostRecent().args).toEqual([
      RunAllDialogComponent,
      jasmine.objectContaining({
        data: jasmine.objectContaining({
          dutsLoading: true,
          dutsError: "Couldn't load enrolled DUTs: request timed out.",
        }),
      }),
    ]);

    retry$.next([dut]);
    retry$.complete();
    fixture.detectChanges();
    clickRunAll();
    expect(dashboardSpy.getPoolsForDevice).toHaveBeenCalledWith(
      [dut],
      'brya',
      'vell'
    );
    expect(dialogSpy.open.calls.mostRecent().args).toEqual([
      RunAllDialogComponent,
      jasmine.objectContaining({
        data: jasmine.objectContaining({
          availablePools: ['pool-1'],
          availableDuts: [dut],
          dutsLoading: false,
          dutsError: null,
        }),
      }),
    ]);
  });

  it('forwards checklist-selected preset IDs to RunAllDialog only for an explicit selection', () => {
    const assignment = makeAssignment({
      presets: [
        makePreset({presetId: 'p-a'}),
        makePreset({presetId: 'p-b', displayName: 'GTS'}),
        makePreset({presetId: 'p-c', displayName: 'VTS'}),
      ],
    });
    dashboardSpy.getDevicePresets.and.returnValue(
      of({assignments: [assignment], lastUpdatedTime: null, stale: false})
    );
    fixture = TestBed.createComponent(DashboardPageComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const runAllBtn = () =>
      el.querySelector<HTMLButtonElement>('[data-testid="run-all-btn"]');

    runAllBtn()?.click();
    const allData = dialogSpy.open.calls.mostRecent().args[1]?.data as object;
    expect(allData).toEqual(jasmine.objectContaining({assignment}));
    expect('selectedPresetIds' in allData).toBeFalse();

    // Every bulk-eligible preset starts checked; unchecking GTS leaves 2.
    el.querySelectorAll<HTMLInputElement>(
      '[data-testid="preset-select-checkbox"] input[type="checkbox"]'
    )[1].click();
    fixture.detectChanges();
    expect(runAllBtn()?.textContent).toContain('Run 2 presets');
    runAllBtn()?.click();

    expect(dialogSpy.open.calls.mostRecent().args).toEqual([
      RunAllDialogComponent,
      jasmine.objectContaining({
        data: jasmine.objectContaining({
          assignment,
          selectedPresetIds: ['p-a', 'p-c'],
          availablePools: ['pool-1'],
        }),
      }),
    ]);
  });
});
