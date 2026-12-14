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

const LOAD_FALLBACK_ERROR = "Couldn't load checklists. Please try again.";
const LOAD_TIMEOUT_ERROR = 'Loading checklists timed out. Please try again.';
const REFRESH_FAILED =
  "Couldn't refresh checklists. Showing the last loaded data.";
const REFRESH_FAILED_WITH_DETAILS =
  "Couldn't refresh checklists. Showing the last loaded data. " +
  'See Technical details.';
const SUBTITLE =
  'Assigned validation checklists for devices connected to this Satlab.';
const NOT_LAUNCHABLE_REASON =
  "Can't be launched from this dashboard. Contact your Google support " +
  'team if you need to run it.';
const UNIMPLEMENTED_ERROR =
  "Satlab update required: this Satlab version doesn't support validation " +
  'checklists yet. Update Satlab and try again.';
const DUTS_ERROR = "Couldn't load DUTs right now.";
const DUTS_TIMEOUT_ERROR = "Couldn't load DUTs right now (request timed out).";
const DUTS_ERROR_SUFFIX = 'DUT readiness and launch options may be incomplete.';
const RAW_INTERNAL_ERROR =
  'rpc error: code = Internal desc = open gs://bucket/presets.json: denied';
const RAW_WRAPPED_ERROR =
  'load presets: rpc error: code = Unavailable desc = connection refused';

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
    presets: [makePreset()],
    ...overrides,
  };
}

/** Completed checklists named `Done <suffix>` with IDs `done-<suffix>`. */
function makeCompleted(
  suffixes: readonly string[],
  overrides: Partial<IAssignmentView> = {}
): IAssignmentView[] {
  return suffixes.map(suffix =>
    makeAssignment({
      assignmentId: `done-${suffix}`,
      displayName: `Done ${suffix}`,
      state: 'COMPLETED',
      ...overrides,
    })
  );
}

function presetsResponse(
  assignments: IAssignmentView[]
): IDevicePresetsResponse {
  return {assignments, lastUpdatedTime: null, stale: false};
}

/** Text of `node` with whitespace runs collapsed, as a reader sees it. */
function textOf(node: Element | null | undefined): string | undefined {
  return node?.textContent?.replace(/\s+/g, ' ').trim();
}

describe('DashboardPageComponent', () => {
  interface DashboardPageInternals {
    refresh(forceRefresh: boolean): void;
    showEveryCompleted(): void;
    getReadyDutCount(assignment: IAssignmentView): number | null;
    getTotalDutCount(assignment: IAssignmentView): number | null;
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

  function click(testId: string): void {
    byTestId<HTMLButtonElement>(testId)?.click();
    fixture.detectChanges();
  }

  function refreshPage(): void {
    page().refresh(true);
    fixture.detectChanges();
  }

  /** Titles of the cards inside `root` (the whole page by default). */
  function cardTitles(root: Element | null = fixture.nativeElement): string[] {
    return Array.from(
      root?.querySelectorAll('app-assignment-card .card-title') ?? []
    ).map(title => title.textContent?.trim() ?? '');
  }

  function activeTitles(): string[] {
    return cardTitles(byTestId('assignments-list'));
  }

  function completedTitles(): string[] {
    return cardTitles(byTestId('completed-list'));
  }

  /** `[title, "Cycle N" or null]` for every card in the list `listTestId`. */
  function cardCycles(listTestId: string): Array<[string, string | null]> {
    return Array.from(
      byTestId(listTestId)?.querySelectorAll('app-assignment-card') ?? []
    ).map(card => [
      card.querySelector('.card-title')?.textContent?.trim() ?? '',
      card
        .querySelector('[data-testid="assignment-cycle"]')
        ?.textContent?.trim() ?? null,
    ]);
  }

  /** The title of the completed card at `index`, in DOM order. */
  function completedCardTitle(index: number): HTMLElement | null {
    const card = byTestId('completed-list')?.querySelectorAll(
      'app-assignment-card'
    )[index];
    return card?.querySelector<HTMLElement>('.card-title') ?? null;
  }

  /** `[tag, aria-level or null]` of every card title in `listTestId`. */
  function titleHeadings(listTestId: string): Array<[string, string | null]> {
    return Array.from(
      byTestId(listTestId)?.querySelectorAll(
        'app-assignment-card .card-title'
      ) ?? []
    ).map(title => [title.tagName, title.getAttribute('aria-level')]);
  }

  function completedToggle(): HTMLButtonElement | null {
    return byTestId<HTMLButtonElement>('completed-toggle');
  }

  /** The `Completed (N)` label of the section toggle, without its chevron. */
  function completedLabel(): string | undefined {
    return textOf(completedToggle()?.querySelector('span'));
  }

  function isCompletedOpen(): boolean {
    const expanded = completedToggle()?.getAttribute('aria-expanded');
    expect(byTestId('completed-list') !== null)
      .withContext('completed-list rendered iff aria-expanded is true')
      .toBe(expanded === 'true');
    return expanded === 'true';
  }

  /** Expands the Technical details inside `root` and returns its rows. */
  function technicalDetailRows(root: Element | null): string[][] {
    root
      ?.querySelector<HTMLButtonElement>(
        '[data-testid="technical-details-toggle"]'
      )
      ?.click();
    fixture.detectChanges();
    return Array.from(
      root?.querySelectorAll('[data-testid="technical-details-row"]') ?? []
    ).map(row => [
      row.querySelector('dt')?.textContent ?? '',
      row.querySelector('dd')?.textContent ?? '',
    ]);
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

  it('loads checklists into an Active list and a collapsed Completed section without tabs, and passes live DUT readiness', () => {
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
      lastUpdatedTime: new Date(2026, 11, 1, 15, 0),
      stale: false,
    };
    dashboardSpy.getDevicePresets.and.returnValue(of(resp));

    const el = createPage();
    expect(dashboardSpy.getDevicePresets).toHaveBeenCalledWith(false);
    expect(activeTitles()).toEqual(['Active DVT']);
    expect(cardTitles()).toEqual(['Active DVT']);
    expect(el.textContent).not.toContain('Completed EVT');
    expect(el.textContent).not.toContain('Upcoming PVT');
    expect(completedLabel()).toBe('Completed (1)');
    expect(isCompletedOpen()).toBeFalse();
    expect(byTestId('stale-banner')).toBeNull();
    expect(textOf(byTestId('last-updated'))).toBe('Updated Dec 1, 3:00 PM');
    expect(byTestId('dut-readiness')?.textContent?.trim()).toBe(
      '1/2 DUTs ready'
    );

    expect(el.querySelector('[role="tablist"]')).toBeNull();
    expect(el.querySelector('[role="tab"]')).toBeNull();
    expect(el.querySelector('[role="tabpanel"]')).toBeNull();
    expect(el.querySelector('#assignments-tabpanel')).toBeNull();
    for (const state of ['active', 'completed', 'upcoming']) {
      expect(byTestId(`tab-${state}`))
        .withContext(state)
        .toBeNull();
    }
  });

  it('shows no tab label, Active pill, preset count, version, override or unlock text', () => {
    const noisy = makePreset({presetVersion: 7, overridden: true});
    const notLaunchable = makePreset({
      presetId: 'p-future',
      displayName: 'Future Telemetry',
      presetVersion: 7,
      overridden: true,
      launchable: false,
      tab: 'UNKNOWN',
    });
    dashboardSpy.getDevicePresets.and.returnValue(
      of(
        presetsResponse([
          makeAssignment({presets: [noisy, notLaunchable]}),
          makeAssignment({
            assignmentId: 'a-next',
            displayName: 'PVT Checklist',
            state: 'UPCOMING',
            presets: [noisy],
          }),
          ...makeCompleted(['EVT'], {presets: [noisy]}),
        ])
      )
    );

    const el = createPage();
    click('completed-toggle');

    expect(cardTitles()).toEqual(['DVT Checklist', 'Done EVT']);
    expect(el.querySelectorAll('app-preset-row').length).toBe(3);
    const text = el.textContent ?? '';
    expect(text).not.toContain('Active');
    expect(text).not.toMatch(/upcoming/i);
    expect(text).not.toContain('PVT Checklist');
    expect(text).not.toContain('Overridden');
    expect(text).not.toMatch(/unlock/i);
    expect(text).not.toMatch(/\d+ presets?/);
    expect(text).not.toMatch(/\bv\d/);
    // Only the section toggle and the card badge say "Completed".
    expect(text.match(/Completed/g)?.length).toBe(2);
    expect(
      Array.from(
        el.querySelectorAll('[data-testid="non-launchable-reason"] span')
      ).map(reason => textOf(reason))
    ).toEqual([NOT_LAUNCHABLE_REASON]);
  });

  describe('UPCOMING checklists', () => {
    it('are not rendered, not counted in Completed (N) and add no device option', () => {
      dashboardSpy.getDevicePresets.and.returnValue(
        of(
          presetsResponse([
            makeAssignment({
              assignmentId: 'a-next-octopus',
              displayName: 'Upcoming Octopus',
              state: 'UPCOMING',
              board: 'octopus',
              model: 'kracko',
            }),
            makeAssignment({assignmentId: 'a-active', displayName: 'Active'}),
            makeAssignment({
              assignmentId: 'a-next-brya',
              displayName: 'Upcoming Brya',
              state: 'UPCOMING',
            }),
            ...makeCompleted(['EVT']),
          ])
        )
      );

      const el = createPage();

      expect(
        page()
          .assignments()
          .map(a => a.assignmentId)
      ).toEqual(['a-active', 'done-EVT']);
      expect(activeTitles()).toEqual(['Active']);
      expect(completedLabel()).toBe('Completed (1)');
      expect(page().deviceOptions()).toEqual([
        {key: 'brya / vell', label: 'brya / vell'},
      ]);
      expect(byTestId('device-select')).toBeNull();

      click('completed-toggle');
      expect(completedTitles()).toEqual(['Done EVT']);
      expect(cardTitles()).toEqual(['Active', 'Done EVT']);
      expect(el.textContent).not.toContain('Upcoming');
      expect(el.textContent).not.toContain('UPCOMING');
      expect(
        Array.from(
          el.querySelectorAll('[data-testid="assignment-state-badge"]')
        ).map(badge => badge.classList.contains('state-completed'))
      ).toEqual([true]);
    });

    it('do not fall back into the Active list or keep the Completed section alive', () => {
      dashboardSpy.getDevicePresets.and.returnValue(
        of(
          presetsResponse([
            makeAssignment({state: 'UPCOMING', displayName: 'Upcoming PVT'}),
            makeAssignment({assignmentId: 'a-active', displayName: 'Active'}),
          ])
        )
      );

      createPage();

      expect(activeTitles()).toEqual(['Active']);
      expect(byTestId('completed-section')).toBeNull();
      expect(byTestId('empty-state')).toBeNull();
    });

    it('leave the host-level empty state when nothing else is assigned', () => {
      dashboardSpy.getDevicePresets.and.returnValue(
        of(
          presetsResponse([
            makeAssignment({state: 'UPCOMING', displayName: 'Upcoming PVT'}),
          ])
        )
      );

      const el = createPage();

      expect(page().assignments()).toEqual([]);
      expect(byTestId('empty-state')).not.toBeNull();
      expect(textOf(byTestId('page-subtitle'))).toBe(SUBTITLE);
      expect(byTestId('assignments-list')).toBeNull();
      expect(byTestId('completed-section')).toBeNull();
      expect(byTestId('device-select')).toBeNull();
      expect(el.querySelector('app-assignment-card')).toBeNull();
      expect(el.textContent).not.toContain('Upcoming PVT');
    });
  });

  describe('Completed section', () => {
    function respondWith(...responses: IAssignmentView[][]): void {
      dashboardSpy.getDevicePresets.and.returnValues(
        ...responses.map(assignments => of(presetsResponse(assignments)))
      );
    }

    const active = makeAssignment({
      assignmentId: 'a-active',
      displayName: 'Active DVT',
    });

    it('is not rendered without completed checklists', () => {
      respondWith([active]);

      createPage();

      expect(activeTitles()).toEqual(['Active DVT']);
      expect(byTestId('completed-section')).toBeNull();
      expect(completedToggle()).toBeNull();
      expect(byTestId('no-active-note')).toBeNull();
    });

    it('is collapsed by default while at least one active card is shown', () => {
      respondWith([active, ...makeCompleted(['A', 'B'])]);

      const el = createPage();

      const toggle = completedToggle();
      expect(byTestId('completed-section')?.getAttribute('aria-label')).toBe(
        'Completed checklists'
      );
      expect(completedLabel()).toBe('Completed (2)');
      expect(toggle?.getAttribute('aria-expanded')).toBe('false');
      expect(toggle?.hasAttribute('aria-controls')).toBeFalse();
      expect(textOf(toggle?.querySelector('mat-icon'))).toBe('chevron_right');
      expect(byTestId('completed-list')).toBeNull();
      expect(el.querySelector('#completed-checklists')).toBeNull();
      expect(byTestId('no-active-note')).toBeNull();
      expect(cardTitles()).toEqual(['Active DVT']);
      expect(byTestId('page-subtitle')).toBeNull();
    });

    it('wraps the Active list in a labelled section and puts completed card titles one level below the Completed heading', () => {
      respondWith([
        active,
        makeAssignment({assignmentId: 'a-2', displayName: 'Active EVT'}),
        ...makeCompleted(['A', 'B', 'C', 'D', 'E', 'F']),
      ]);
      createPage();
      click('completed-toggle');

      const activeList = byTestId('assignments-list');
      expect(activeList?.tagName).toBe('SECTION');
      expect(activeList?.getAttribute('aria-label')).toBe('Active checklists');
      expect(titleHeadings('assignments-list')).toEqual([
        ['H2', null],
        ['H2', null],
      ]);
      const completedHeading = completedToggle()?.parentElement;
      expect(completedHeading?.tagName).toBe('H2');
      expect(completedHeading?.hasAttribute('aria-level')).toBeFalse();
      expect(titleHeadings('completed-list')).toEqual(
        Array(5).fill(['H2', '3'])
      );

      click('show-all-completed-btn');

      expect(titleHeadings('completed-list')).toEqual(
        Array(6).fill(['H2', '3'])
      );
      expect(titleHeadings('assignments-list')).toEqual([
        ['H2', null],
        ['H2', null],
      ]);
    });

    it('expands and collapses when its header is clicked', () => {
      respondWith([active, ...makeCompleted(['A', 'B'])]);
      createPage();

      click('completed-toggle');

      const toggle = completedToggle();
      expect(toggle?.getAttribute('aria-expanded')).toBe('true');
      expect(toggle?.getAttribute('aria-controls')).toBe(
        'completed-checklists'
      );
      expect(textOf(toggle?.querySelector('mat-icon'))).toBe('expand_more');
      expect(byTestId('completed-list')?.id).toBe('completed-checklists');
      expect(completedTitles()).toEqual(['Done A', 'Done B']);
      expect(activeTitles()).toEqual(['Active DVT']);
      expect(completedLabel()).toBe('Completed (2)');
      expect(byTestId('no-active-note')).toBeNull();

      click('completed-toggle');

      expect(completedToggle()?.getAttribute('aria-expanded')).toBe('false');
      expect(completedToggle()?.hasAttribute('aria-controls')).toBeFalse();
      expect(byTestId('completed-list')).toBeNull();
      expect(cardTitles()).toEqual(['Active DVT']);
    });

    it('is expanded by default with a quiet note when there is no active card', () => {
      respondWith(makeCompleted(['A', 'B']));

      createPage();

      expect(byTestId('assignments-list')).toBeNull();
      expect(textOf(byTestId('no-active-note'))).toBe(
        'No active checklists right now.'
      );
      expect(completedLabel()).toBe('Completed (2)');
      expect(isCompletedOpen()).toBeTrue();
      expect(completedToggle()?.getAttribute('aria-controls')).toBe(
        'completed-checklists'
      );
      expect(completedTitles()).toEqual(['Done A', 'Done B']);
      expect(byTestId('empty-state')).toBeNull();
      expect(byTestId('page-subtitle')).toBeNull();
    });

    it('follows the default across refreshes until the user makes a choice', () => {
      const completed = makeCompleted(['A']);
      respondWith([active, ...completed], completed, [active, ...completed]);

      createPage();
      expect(isCompletedOpen()).toBeFalse();

      refreshPage();
      expect(isCompletedOpen()).toBeTrue();
      expect(textOf(byTestId('no-active-note'))).toBe(
        'No active checklists right now.'
      );

      refreshPage();
      expect(isCompletedOpen()).toBeFalse();
      expect(byTestId('no-active-note')).toBeNull();
    });

    it('stays expanded after a refresh once the user expanded it', () => {
      const completed = makeCompleted(['A']);
      respondWith(
        [active, ...completed],
        [active, ...completed, ...makeCompleted(['B'])],
        completed,
        [active, ...completed]
      );
      createPage();
      click('completed-toggle');
      expect(isCompletedOpen()).toBeTrue();

      // The default for a page with an active card would be collapsed.
      refreshPage();
      expect(isCompletedOpen()).toBeTrue();
      expect(completedLabel()).toBe('Completed (2)');
      expect(completedTitles()).toEqual(['Done A', 'Done B']);

      refreshPage();
      expect(isCompletedOpen()).toBeTrue();
      refreshPage();
      expect(isCompletedOpen()).toBeTrue();
      expect(dashboardSpy.getDevicePresets).toHaveBeenCalledTimes(4);
    });

    it('stays collapsed after a refresh once the user collapsed it', () => {
      const completed = makeCompleted(['A']);
      respondWith(completed, completed, [active, ...completed], completed);
      createPage();
      expect(isCompletedOpen()).toBeTrue();
      click('completed-toggle');
      expect(isCompletedOpen()).toBeFalse();

      // The default for a page without active cards would be expanded.
      refreshPage();
      expect(isCompletedOpen()).toBeFalse();
      expect(completedLabel()).toBe('Completed (1)');
      expect(textOf(byTestId('no-active-note'))).toBe(
        'No active checklists right now.'
      );
      expect(cardTitles()).toEqual([]);
      expect(textOf(byTestId('page-subtitle'))).toBe(SUBTITLE);

      refreshPage();
      expect(isCompletedOpen()).toBeFalse();
      refreshPage();
      expect(isCompletedOpen()).toBeFalse();
      expect(dashboardSpy.getDevicePresets).toHaveBeenCalledTimes(4);
    });

    it("keeps the user's last choice when it was toggled back to the default", () => {
      const completed = makeCompleted(['A']);
      respondWith([active, ...completed], completed);
      createPage();
      click('completed-toggle');
      click('completed-toggle');
      expect(isCompletedOpen()).toBeFalse();

      // Explicitly collapsed: losing the active card must not re-expand it.
      refreshPage();

      expect(byTestId('assignments-list')).toBeNull();
      expect(isCompletedOpen()).toBeFalse();
    });

    it('shows the first 5 completed checklists in server order plus "Show all (N)" when there are more', () => {
      const completed = makeCompleted(['C', 'A', 'F', 'B', 'E', 'D']);
      respondWith([completed[0], active, ...completed.slice(1)]);
      createPage();
      expect(completedLabel()).toBe('Completed (6)');
      expect(byTestId('show-all-completed-btn')).toBeNull();

      click('completed-toggle');

      expect(completedTitles()).toEqual([
        'Done C',
        'Done A',
        'Done F',
        'Done B',
        'Done E',
      ]);
      const showAll = byTestId<HTMLButtonElement>('show-all-completed-btn');
      expect(textOf(showAll)).toBe('Show all (6)');
      expect(showAll?.closest('[data-testid="completed-list"]')).not.toBeNull();
      expect(document.activeElement).not.toBe(completedCardTitle(4));

      click('show-all-completed-btn');

      expect(completedTitles()).toEqual([
        'Done C',
        'Done A',
        'Done F',
        'Done B',
        'Done E',
        'Done D',
      ]);
      expect(byTestId('show-all-completed-btn')).toBeNull();
      expect(completedLabel()).toBe('Completed (6)');
      expect(isCompletedOpen()).toBeTrue();
      expect(textOf(completedCardTitle(5))).toBe('Done D');
      expect(document.activeElement).toBe(completedCardTitle(5));
      expect(document.activeElement).not.toBe(completedToggle());
    });

    it('"Show all (N)" moves focus once to the title of the first newly revealed card, without scrolling', () => {
      const completed = makeCompleted(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
      respondWith(
        [active, ...completed],
        [active, ...makeCompleted(['New']), ...completed]
      );
      createPage();
      click('completed-toggle');
      expect(textOf(byTestId('show-all-completed-btn'))).toBe('Show all (8)');
      const focusSpy = spyOn(HTMLElement.prototype, 'focus').and.callThrough();
      const scrollBefore = [window.scrollX, window.scrollY];

      click('show-all-completed-btn');

      const sixthTitle = completedCardTitle(5);
      expect(completedTitles().length).toBe(8);
      expect(textOf(sixthTitle)).toBe('Done F');
      expect(sixthTitle?.getAttribute('tabindex')).toBe('-1');
      expect(focusSpy).toHaveBeenCalledTimes(1);
      expect(focusSpy.calls.mostRecent().object).toBe(sixthTitle);
      expect(focusSpy.calls.mostRecent().args).toEqual([{preventScroll: true}]);
      expect(document.activeElement).toBe(sixthTitle);
      expect(document.activeElement).not.toBe(completedToggle());
      expect([window.scrollX, window.scrollY]).toEqual(scrollBefore);

      // A later change of the list must not move focus again.
      refreshPage();

      expect(completedTitles().length).toBe(9);
      expect(focusSpy).toHaveBeenCalledTimes(1);
    });

    it('shows exactly 5 completed checklists without a "Show all" button', () => {
      respondWith(makeCompleted(['C', 'A', 'E', 'B', 'D']));

      createPage();

      expect(completedLabel()).toBe('Completed (5)');
      expect(completedTitles()).toEqual([
        'Done C',
        'Done A',
        'Done E',
        'Done B',
        'Done D',
      ]);
      expect(byTestId('show-all-completed-btn')).toBeNull();
    });

    it('keeps "show all" requested before the section exists', () => {
      respondWith([active], makeCompleted(['A', 'B', 'C', 'D', 'E', 'F']));
      createPage();
      expect(completedToggle()).toBeNull();

      expect(() => page().showEveryCompleted()).not.toThrow();
      refreshPage();

      expect(completedTitles().length).toBe(6);
      expect(byTestId('show-all-completed-btn')).toBeNull();
    });

    it('opens the launch dialogs from completed cards', () => {
      const done = makeAssignment({
        assignmentId: 'a-done',
        state: 'COMPLETED',
        presets: [
          makePreset(),
          makePreset({presetId: 'p-b', displayName: 'GTS'}),
        ],
      });
      respondWith([done]);
      createPage();

      click('run-preset-btn');
      expect(dialogSpy.open).toHaveBeenCalledOnceWith(
        LaunchPresetDialogComponent,
        jasmine.objectContaining({
          data: jasmine.objectContaining({
            assignment: done,
            preset: done.presets[0],
          }),
        })
      );

      click('run-all-btn');
      expect(dialogSpy.open.calls.mostRecent().args).toEqual([
        RunAllDialogComponent,
        jasmine.objectContaining({
          data: jasmine.objectContaining({assignment: done}),
        }),
      ]);
    });
  });

  describe('Cycle on cards', () => {
    const lookalikeA = makeAssignment({assignmentId: 'a-1', cycle: 1});
    const lookalikeB = makeAssignment({
      assignmentId: 'a-2',
      board: ' BRYA ',
      model: 'Vell',
      cycle: 2,
    });
    const otherDevice = makeAssignment({
      assignmentId: 'a-3',
      board: 'octopus',
      model: 'kracko',
      cycle: 3,
    });
    const otherName = makeAssignment({
      assignmentId: 'a-4',
      displayName: 'EVT Checklist',
      cycle: 4,
    });
    const completedTwin = makeAssignment({
      assignmentId: 'a-5',
      displayName: 'EVT Checklist',
      state: 'COMPLETED',
      cycle: 5,
    });

    it('is shown only on active cards that share name, board and model with another active card', () => {
      dashboardSpy.getDevicePresets.and.returnValue(
        of(
          presetsResponse([
            lookalikeA,
            lookalikeB,
            otherDevice,
            otherName,
            completedTwin,
          ])
        )
      );

      createPage();

      expect(cardCycles('assignments-list')).toEqual([
        ['DVT Checklist', 'Cycle 1'],
        ['DVT Checklist', 'Cycle 2'],
        ['DVT Checklist', null],
        ['EVT Checklist', null],
      ]);
    });

    it('is always shown on completed cards', () => {
      dashboardSpy.getDevicePresets.and.returnValue(
        of(
          presetsResponse([
            otherName,
            completedTwin,
            ...makeCompleted(['A'], {cycle: 7}),
          ])
        )
      );
      createPage();

      click('completed-toggle');

      expect(cardCycles('assignments-list')).toEqual([['EVT Checklist', null]]);
      expect(cardCycles('completed-list')).toEqual([
        ['EVT Checklist', 'Cycle 5'],
        ['Done A', 'Cycle 7'],
      ]);
    });

    it('disappears from an active card when its lookalike is gone after a refresh', () => {
      dashboardSpy.getDevicePresets.and.returnValues(
        of(presetsResponse([lookalikeA, lookalikeB])),
        of(presetsResponse([lookalikeA, {...lookalikeB, state: 'COMPLETED'}])),
        of(presetsResponse([lookalikeA, {...lookalikeB, state: 'UPCOMING'}]))
      );
      createPage();
      expect(cardCycles('assignments-list')).toEqual([
        ['DVT Checklist', 'Cycle 1'],
        ['DVT Checklist', 'Cycle 2'],
      ]);

      // A completed twin does not make the remaining active card a lookalike.
      refreshPage();
      expect(cardCycles('assignments-list')).toEqual([['DVT Checklist', null]]);

      // Neither does an UPCOMING one, which is dropped altogether.
      refreshPage();
      expect(cardCycles('assignments-list')).toEqual([['DVT Checklist', null]]);
    });
  });

  it('shows the stale banner with the saved-data time, hides the duplicate header timestamp, and refreshes with forceRefresh=true', () => {
    const resp: IDevicePresetsResponse = {
      assignments: [makeAssignment()],
      lastUpdatedTime: new Date(2026, 11, 1, 15, 0),
      stale: true,
    };
    dashboardSpy.getDevicePresets.and.returnValue(of(resp));

    createPage();

    const staleBanner = byTestId('stale-banner');
    expect(textOf(staleBanner?.querySelector('span'))).toBe(
      "Couldn't refresh checklists. Showing saved data from Dec 1, 3:00 PM."
    );
    expect(staleBanner?.getAttribute('role')).toBe('status');
    expect(staleBanner?.textContent).not.toContain('MoblabAPI');
    expect(byTestId('last-updated')).toBeNull();
    expect(activeTitles()).toEqual(['DVT Checklist']);

    byTestId<HTMLButtonElement>('refresh-btn')?.click();
    expect(dashboardSpy.getDevicePresets).toHaveBeenCalledWith(true);
    expect(dashboardSpy.listEnrolledDuts).toHaveBeenCalledTimes(2);
  });

  it('shows the stale banner without a time when the saved data has none, and retries from it', () => {
    dashboardSpy.getDevicePresets.and.returnValues(
      of({assignments: [makeAssignment()], lastUpdatedTime: null, stale: true}),
      of(presetsResponse([makeAssignment()]))
    );

    createPage();

    expect(textOf(byTestId('stale-banner')?.querySelector('span'))).toBe(
      "Couldn't refresh checklists. Showing saved data."
    );

    click('stale-retry-btn');

    expect(dashboardSpy.getDevicePresets.calls.allArgs()).toEqual([
      [false],
      [true],
    ]);
    expect(byTestId('stale-banner')).toBeNull();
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

  it('shows the loading state while the initial fetch is pending, then the host-level empty state', () => {
    const pending$ = new Subject<IDevicePresetsResponse>();
    dashboardSpy.getDevicePresets.and.returnValue(pending$.asObservable());

    createPage();
    expect(textOf(byTestId('loading-state'))).toBe('Loading checklists...');
    expect(byTestId('empty-state')).toBeNull();

    pending$.next({assignments: [], lastUpdatedTime: null, stale: false});
    pending$.complete();
    fixture.detectChanges();

    expect(byTestId('loading-state')).toBeNull();
    const empty = byTestId('empty-state');
    expect(textOf(empty?.querySelector('.empty-title'))).toBe(
      'No validation checklists yet'
    );
    expect(textOf(empty?.querySelector('.empty-desc'))).toBe(
      'Checklists for devices connected to this Satlab appear here ' +
        'automatically. Check Manage DUTs or click Refresh.'
    );
    expect(empty?.textContent).not.toContain('assignments');
    expect(empty?.textContent).not.toContain('filter');
    expect(empty?.querySelector('button')).toBeNull();
    expect(byTestId('assignments-list')).toBeNull();
    expect(byTestId('completed-section')).toBeNull();
    expect(byTestId('no-active-note')).toBeNull();
    expect(byTestId('error-state-card')).toBeNull();
  });

  describe('page subtitle', () => {
    it('is hidden while an active card is shown, whether Completed is collapsed or expanded', () => {
      dashboardSpy.getDevicePresets.and.returnValue(
        of(presetsResponse([makeAssignment(), ...makeCompleted(['A'])]))
      );

      const el = createPage();
      expect(isCompletedOpen()).toBeFalse();
      expect(byTestId('page-subtitle')).toBeNull();

      click('completed-toggle');
      expect(isCompletedOpen()).toBeTrue();
      expect(byTestId('page-subtitle')).toBeNull();

      click('completed-toggle');
      expect(isCompletedOpen()).toBeFalse();
      expect(byTestId('page-subtitle')).toBeNull();
      expect(el.textContent).not.toContain(SUBTITLE);
    });

    it('returns when the user collapses Completed with no active card, and goes away when it is expanded again', () => {
      dashboardSpy.getDevicePresets.and.returnValue(
        of(presetsResponse(makeCompleted(['A', 'B'])))
      );

      const el = createPage();
      expect(isCompletedOpen()).toBeTrue();
      expect(byTestId('page-subtitle')).toBeNull();
      expect(el.textContent).not.toContain(SUBTITLE);

      click('completed-toggle');
      expect(isCompletedOpen()).toBeFalse();
      expect(cardTitles()).toEqual([]);
      expect(textOf(byTestId('page-subtitle'))).toBe(SUBTITLE);
      expect(byTestId('page-subtitle')?.previousElementSibling).toBe(
        el.querySelector('.page-title')
      );

      click('completed-toggle');
      expect(completedTitles()).toEqual(['Done A', 'Done B']);
      expect(byTestId('page-subtitle')).toBeNull();
    });

    it('follows the cards on screen across refreshes', () => {
      dashboardSpy.getDevicePresets.and.returnValues(
        of(presetsResponse([makeAssignment()])),
        of(presetsResponse([])),
        of(presetsResponse(makeCompleted(['A'])))
      );

      createPage();
      expect(byTestId('page-subtitle')).toBeNull();

      refreshPage();
      expect(byTestId('empty-state')).not.toBeNull();
      expect(textOf(byTestId('page-subtitle'))).toBe(SUBTITLE);

      refreshPage();
      expect(completedTitles()).toEqual(['Done A']);
      expect(byTestId('page-subtitle')).toBeNull();
    });

    it('is shown while loading and when there are no checklists', () => {
      const pending$ = new Subject<IDevicePresetsResponse>();
      dashboardSpy.getDevicePresets.and.returnValue(pending$.asObservable());

      const el = createPage();
      expect(textOf(el.querySelector('.page-title'))).toBe(
        'Test Execution Dashboard'
      );
      expect(textOf(byTestId('page-subtitle'))).toBe(SUBTITLE);

      pending$.next(presetsResponse([]));
      fixture.detectChanges();
      expect(textOf(byTestId('page-subtitle'))).toBe(SUBTITLE);
    });

    it('is shown with the error card of a failed initial load', () => {
      dashboardSpy.getDevicePresets.and.returnValue(throwError(() => ({})));

      createPage();

      expect(byTestId('error-state-card')).not.toBeNull();
      expect(textOf(byTestId('page-subtitle'))).toBe(SUBTITLE);
    });

    for (const state of ['ACTIVE', 'COMPLETED', 'PAUSED']) {
      it(`is removed when a ${state} checklist is shown`, () => {
        dashboardSpy.getDevicePresets.and.returnValue(
          of(presetsResponse([makeAssignment({state})]))
        );

        const el = createPage();

        expect(byTestId('page-subtitle')).toBeNull();
        expect(el.textContent).not.toContain(SUBTITLE);
        expect(textOf(el.querySelector('.page-title'))).toBe(
          'Test Execution Dashboard'
        );
        expect(textOf(byTestId('refresh-btn'))).toBe('refresh Refresh');
      });
    }
  });

  it('shows the loading state, not the empty state, while retrying a failed initial load', () => {
    const retry$ = new Subject<IDevicePresetsResponse>();
    dashboardSpy.getDevicePresets.and.returnValues(
      throwError(() => new Error('Checklist server unavailable')),
      retry$.asObservable()
    );

    const el = createPage();
    const card = byTestId('error-state-card');
    expect(textOf(card?.querySelector('[role="alert"]'))).toBe(
      'Checklist server unavailable.'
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
    expect(byTestId('technical-details-toggle')).toBeNull();
    expect(el.textContent).not.toContain('No validation checklists yet');
    expect(el.textContent).not.toContain('Checklist server unavailable');
    expect(page().hasLoaded()).toBeFalse();

    retry$.next(presetsResponse([makeAssignment()]));
    retry$.complete();
    fixture.detectChanges();

    expect(page().hasLoaded()).toBeTrue();
    expect(byTestId('loading-state')).toBeNull();
    expect(byTestId('error-state-card')).toBeNull();
    expect(activeTitles()).toEqual(['DVT Checklist']);
  });

  it('keeps loaded checklists with an error banner when a later refresh fails, and clears it on retry', () => {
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
    expect(textOf(banner?.querySelector('span'))).toBe(
      "Couldn't refresh checklists. Showing the last loaded data. " +
        'See Technical details.'
    );
    expect(el.textContent).not.toContain('Refresh failed');
    expect(el.textContent).not.toContain("Couldn't load checklists");
    expect(banner?.getAttribute('role')).toBe('alert');
    expect(byTestId('page-subtitle')).toBeNull();
    expect(byTestId('error-state-card')).toBeNull();
    expect(byTestId('empty-state')).toBeNull();
    expect(page().hasLoaded()).toBeTrue();
    expect(cardTitles()).toEqual(['DVT Checklist']);
    expect(technicalDetailRows(banner?.parentElement ?? null)).toEqual([
      ['Error', 'Refresh failed'],
    ]);

    banner?.querySelector<HTMLButtonElement>('button')?.click();
    fixture.detectChanges();

    expect(dashboardSpy.getDevicePresets).toHaveBeenCalledTimes(3);
    expect(byTestId('error-banner')).toBeNull();
    expect(byTestId('technical-details-toggle')).toBeNull();
    expect(el.textContent).not.toContain('Refresh failed');
    expect(el.textContent).not.toContain("Couldn't refresh checklists");
    expect(cardTitles()).toEqual(['DVT Checklist', 'EVT Checklist']);
  });

  describe('checklist load errors', () => {
    interface LoadErrorCase {
      readonly name: string;
      readonly error: unknown;
      /** Text of the error-state card, shown when nothing is on screen. */
      readonly summary: string;
      /** Text of the banner, shown above checklists that stay on screen. */
      readonly banner: string;
      /** Rows of Technical details; empty when no panel must be rendered. */
      readonly rows: string[][];
    }

    const cases: readonly LoadErrorCase[] = [
      {
        name: 'a timeout with a raw message',
        error: {code: 4, message: 'deadline exceeded'},
        summary: 'Loading checklists timed out. Please try again.',
        banner: REFRESH_FAILED_WITH_DETAILS,
        rows: [['Error', 'deadline exceeded']],
      },
      {
        name: 'a timeout without a message',
        error: {code: 4},
        summary: 'Loading checklists timed out. Please try again.',
        banner: REFRESH_FAILED,
        rows: [],
      },
      {
        name: 'a timeout named only in the RPC prefix',
        error: {
          message: 'rpc error: code = DeadlineExceeded desc = context deadline',
        },
        summary: 'Loading checklists timed out. Please try again.',
        banner: REFRESH_FAILED_WITH_DETAILS,
        rows: [
          [
            'Error',
            'rpc error: code = DeadlineExceeded desc = context deadline',
          ],
        ],
      },
      {
        name: 'an outdated Satlab',
        error: {code: 12, message: 'unimplemented'},
        summary: UNIMPLEMENTED_ERROR,
        banner: REFRESH_FAILED_WITH_DETAILS,
        rows: [['Error', 'unimplemented']],
      },
      {
        name: 'an outdated Satlab without a message',
        error: {code: 12},
        summary: UNIMPLEMENTED_ERROR,
        banner: REFRESH_FAILED,
        rows: [],
      },
      {
        name: 'an error without a message',
        error: {},
        summary: "Couldn't load checklists. Please try again.",
        banner: REFRESH_FAILED,
        rows: [],
      },
      {
        name: 'an error with a blank message',
        error: {message: '   '},
        summary: "Couldn't load checklists. Please try again.",
        banner: REFRESH_FAILED,
        rows: [],
      },
      {
        name: 'a thrown string',
        error: 'not an object',
        summary:
          "Couldn't load checklists. Please try again. See Technical details.",
        banner: REFRESH_FAILED_WITH_DETAILS,
        rows: [['Error', 'not an object']],
      },
      {
        name: 'an internal error with a raw RPC message',
        error: {code: 13, message: `  ${RAW_INTERNAL_ERROR}  `},
        summary:
          "Couldn't load checklists. Please try again. See Technical details.",
        banner: REFRESH_FAILED_WITH_DETAILS,
        rows: [['Error', RAW_INTERNAL_ERROR]],
      },
      {
        name: 'a message that wraps an RPC error',
        error: {message: RAW_WRAPPED_ERROR},
        summary:
          "Couldn't load checklists. Please try again. See Technical details.",
        banner: REFRESH_FAILED_WITH_DETAILS,
        rows: [['Error', RAW_WRAPPED_ERROR]],
      },
      {
        name: 'a short plain message',
        error: {message: 'checklists are being updated'},
        summary: 'Checklists are being updated.',
        banner: REFRESH_FAILED_WITH_DETAILS,
        rows: [['Error', 'checklists are being updated']],
      },
      {
        name: 'a short plain message that is already a sentence',
        error: new Error('Checklist server unavailable.'),
        summary: 'Checklist server unavailable.',
        banner: REFRESH_FAILED_WITH_DETAILS,
        rows: [['Error', 'Checklist server unavailable.']],
      },
    ];

    /** Asserts the collapsed Technical details in `root`, then its rows. */
    function expectTechnicalDetails(
      root: Element | null,
      rows: string[][]
    ): void {
      const toggle = root?.querySelector(
        '[data-testid="technical-details-toggle"]'
      );
      expect(root?.querySelectorAll('app-technical-details').length).toBe(1);
      if (rows.length === 0) {
        expect(toggle).toBeNull();
        expect(root?.textContent).not.toContain('Technical details');
        return;
      }
      expect(textOf(toggle?.querySelector('span'))).toBe('Technical details');
      expect(toggle?.getAttribute('aria-expanded')).toBe('false');
      expect(
        root?.querySelector('[data-testid="technical-details-panel"]')
      ).toBeNull();
      expect(technicalDetailRows(root)).toEqual(rows);
    }

    for (const {name, error, summary, banner, rows} of cases) {
      it(`shows the error card with a friendly summary for ${name} when no checklists are loaded`, () => {
        dashboardSpy.getDevicePresets.and.returnValue(throwError(() => error));

        const el = createPage();

        const card = byTestId('error-state-card');
        expect(textOf(card?.querySelector('[role="alert"]'))).toBe(summary);
        expect(el.textContent).not.toContain('gs://');
        expect(el.textContent).not.toContain('rpc error');
        expect(el.textContent).not.toContain("Couldn't refresh checklists");
        expect(el.textContent).not.toContain('last loaded data');
        expect(byTestId('error-banner')).toBeNull();
        expect(byTestId('empty-state')).toBeNull();
        expect(page().hasLoaded()).toBeFalse();
        expectTechnicalDetails(card, rows);
      });

      it(`shows the refresh-failure banner for ${name} above loaded checklists`, () => {
        dashboardSpy.getDevicePresets.and.returnValues(
          of(presetsResponse([makeAssignment()])),
          throwError(() => error)
        );
        const el = createPage();

        refreshPage();

        const bannerEl = byTestId('error-banner');
        expect(textOf(bannerEl?.querySelector('span'))).toBe(banner);
        expect(el.textContent).not.toContain('gs://');
        expect(el.textContent).not.toContain('rpc error');
        expect(el.textContent).not.toContain("Couldn't load checklists");
        expect(el.textContent).not.toContain('timed out');
        expect(el.textContent).not.toContain('Satlab update required');
        expect(el.textContent?.toLowerCase()).not.toContain(
          'checklists are being updated'
        );
        expect(el.textContent).not.toContain('Checklist server unavailable');
        expect(byTestId('error-state-card')).toBeNull();
        expect(activeTitles()).toEqual(['DVT Checklist']);
        expect(bannerEl?.nextElementSibling?.tagName).toBe(
          'APP-TECHNICAL-DETAILS'
        );
        expectTechnicalDetails(bannerEl?.parentElement ?? null, rows);
      });
    }

    it('keeps the refresh-failure banner while only a collapsed Completed section is left on screen', () => {
      dashboardSpy.getDevicePresets.and.returnValues(
        of(presetsResponse(makeCompleted(['A']))),
        throwError(() => ({code: 4, message: 'deadline exceeded'}))
      );
      createPage();
      click('completed-toggle');

      refreshPage();

      expect(cardTitles()).toEqual([]);
      expect(textOf(byTestId('error-banner')?.querySelector('span'))).toBe(
        "Couldn't refresh checklists. Showing the last loaded data. " +
          'See Technical details.'
      );
      expect(byTestId('error-state-card')).toBeNull();
      expect(completedLabel()).toBe('Completed (1)');
      expect(textOf(byTestId('page-subtitle'))).toBe(SUBTITLE);
    });

    it('uses partner wording without internal names in every fallback', () => {
      for (const text of [LOAD_FALLBACK_ERROR, LOAD_TIMEOUT_ERROR]) {
        expect(text).not.toContain('Satlab RPC server');
        expect(text).not.toContain('preset assignments');
      }
    });
  });

  it('shows a fixed DUT error notice that stays visible during retry while checklists still load', () => {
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

    const noticeText = () =>
      textOf(byTestId('duts-error-notice')?.querySelector('span'));
    expect(noticeText()).toBe(`${DUTS_ERROR} ${DUTS_ERROR_SUFFIX}`);
    expect(byTestId('duts-error-notice')?.textContent).not.toContain('boom');
    expect(byTestId('duts-error-notice')?.getAttribute('role')).toBe('status');
    expect(activeTitles()).toEqual(['DVT Checklist']);
    expect(byTestId('dut-readiness')).toBeNull();
    expect(page().dutsLoaded()).toBeFalse();
    const retryBtn = () => byTestId<HTMLButtonElement>('duts-retry-btn');
    expect(retryBtn()?.disabled).toBeFalse();
    expect(retryBtn()?.textContent?.trim()).toBe('Retry');

    retryBtn()?.click();
    fixture.detectChanges();

    // The previous error stays visible with a disabled Retry while pending.
    expect(dashboardSpy.listEnrolledDuts).toHaveBeenCalledTimes(2);
    expect(noticeText()).toBe(`${DUTS_ERROR} ${DUTS_ERROR_SUFFIX}`);
    expect(retryBtn()?.disabled).toBeTrue();
    expect(retryBtn()?.textContent?.trim()).toBe('Retrying...');

    // A failed retry replaces the message and re-enables Retry.
    firstRetry$.error({code: 4});
    fixture.detectChanges();
    expect(noticeText()).toBe(`${DUTS_TIMEOUT_ERROR} ${DUTS_ERROR_SUFFIX}`);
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
    // Checklists are not re-fetched by a DUT retry.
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
    expect(textOf(byTestId('duts-error-notice')?.querySelector('span'))).toBe(
      `${DUTS_ERROR} ${DUTS_ERROR_SUFFIX}`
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

  it('names only a timeout in the DUT notice and never prints a raw RPC message or a details panel', () => {
    dashboardSpy.getDevicePresets.and.returnValue(
      of(presetsResponse([makeAssignment()]))
    );
    const cases: Array<{error: unknown; expected: string}> = [
      {error: {code: 4, message: 'deadline'}, expected: DUTS_TIMEOUT_ERROR},
      {error: {code: 4}, expected: DUTS_TIMEOUT_ERROR},
      {error: {}, expected: DUTS_ERROR},
      {error: 'not an object', expected: DUTS_ERROR},
      {error: new Error('Lost connection...'), expected: DUTS_ERROR},
      {error: {code: 13, message: RAW_INTERNAL_ERROR}, expected: DUTS_ERROR},
      {error: {code: 12, message: 'unimplemented'}, expected: DUTS_ERROR},
    ];

    for (const {error, expected} of cases) {
      dashboardSpy.listEnrolledDuts.and.returnValue(throwError(() => error));
      const el = createPage();
      const notice = byTestId('duts-error-notice');
      const context = JSON.stringify(error);
      expect(textOf(notice?.querySelector('span')))
        .withContext(context)
        .toBe(`${expected} ${DUTS_ERROR_SUFFIX}`);
      expect(el.textContent).withContext(context).not.toContain('unknown');
      expect(el.textContent).withContext(context).not.toContain('gs://');
      expect(el.textContent).withContext(context).not.toContain('deadline');
      expect(el.textContent).withContext(context).not.toContain('Lost');
      expect(el.textContent)
        .withContext(context)
        .not.toContain('Technical details');
      expect(el.querySelector('app-technical-details'))
        .withContext(context)
        .toBeNull();
      expect(byTestId('assignments-list')).not.toBeNull();
      fixture.destroy();
    }
  });

  describe('device selector', () => {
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
    const atlas = makeAssignment({
      assignmentId: 'a-atlas',
      displayName: 'Atlas DVT',
      board: 'atlas',
      model: 'atlas',
    });

    function filtersSection(): Element | null {
      return (fixture.nativeElement as HTMLElement).querySelector(
        '[aria-label="Checklist filters"]'
      );
    }

    it('is hidden when every checklist is for the same device', () => {
      dashboardSpy.getDevicePresets.and.returnValue(
        of(
          presetsResponse([
            brya,
            makeAssignment({
              assignmentId: 'a-brya-2',
              displayName: 'Brya EVT',
              board: ' BRYA',
              model: 'Vell ',
              state: 'COMPLETED',
            }),
          ])
        )
      );

      const el = createPage();

      expect(page().deviceOptions().length).toBe(1);
      expect(byTestId('device-select')).toBeNull();
      expect(filtersSection()).toBeNull();
      expect(el.querySelector('mat-select')).toBeNull();
      expect(el.textContent).not.toContain('Device:');
      expect(activeTitles()).toEqual(['Brya DVT']);
    });

    it('is shown with two devices, and an UPCOMING third device adds no option', () => {
      dashboardSpy.getDevicePresets.and.returnValue(
        of(presetsResponse([brya, octopus, {...atlas, state: 'UPCOMING'}]))
      );

      createPage();

      expect(byTestId('device-select')).not.toBeNull();
      expect(textOf(filtersSection()?.querySelector('.device-prefix'))).toBe(
        'Device:'
      );
      expect(openDeviceOptions().map(opt => opt.textContent?.trim())).toEqual([
        'All devices',
        'brya / vell',
        'octopus / kracko',
      ]);
    });

    it('appears and disappears as the number of devices changes across refreshes', () => {
      dashboardSpy.getDevicePresets.and.returnValues(
        of(presetsResponse([brya])),
        of(presetsResponse([brya, octopus])),
        of(presetsResponse([octopus]))
      );

      createPage();
      expect(byTestId('device-select')).toBeNull();

      refreshPage();
      expect(byTestId('device-select')).not.toBeNull();

      refreshPage();
      expect(byTestId('device-select')).toBeNull();
      expect(filtersSection()).toBeNull();
    });

    it('dedupes device options case-insensitively and filters both lists and the Completed count by device', () => {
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
            makeAssignment({
              assignmentId: 'a-5',
              displayName: 'Atlas Completed',
              state: 'COMPLETED',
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
      expect(activeTitles()).toEqual([
        'Brya Active',
        'Octopus Active',
        'Atlas Active',
      ]);
      expect(completedLabel()).toBe('Completed (2)');

      // Close the open panel by picking the device.
      const bryaOption = Array.from(
        document.querySelectorAll<HTMLElement>(
          '.dashboard-select-panel mat-option'
        )
      ).find(opt => opt.textContent?.trim() === 'Brya / Model');
      bryaOption?.click();
      fixture.detectChanges();

      expect(page().selectedDevice()).toBe('brya / model');
      expect(activeTitles()).toEqual(['Brya Active']);
      expect(completedLabel()).toBe('Completed (1)');
      expect(isCompletedOpen()).toBeFalse();

      click('completed-toggle');
      expect(completedTitles()).toEqual(['brya Completed']);

      selectDevice('octopus / Kracko');
      expect(cardTitles()).toEqual(['Octopus Active']);
      expect(byTestId('completed-section')).toBeNull();
      expect(byTestId('empty-state')).toBeNull();

      selectDevice('All devices');
      expect(page().selectedDevice()).toBe('');
      expect(activeTitles()).toEqual([
        'Brya Active',
        'Octopus Active',
        'Atlas Active',
      ]);
      expect(completedLabel()).toBe('Completed (2)');
      expect(completedTitles()).toEqual(['brya Completed', 'Atlas Completed']);
    });

    it('applies the Completed defaults and the "Show all" limit to the selected device', () => {
      dashboardSpy.getDevicePresets.and.returnValue(
        of(
          presetsResponse([
            octopus,
            ...makeCompleted(['A', 'B', 'C', 'D', 'E', 'F']),
            ...makeCompleted(['Octopus'], {board: 'octopus', model: 'kracko'}),
          ])
        )
      );

      createPage();
      expect(completedLabel()).toBe('Completed (7)');
      expect(isCompletedOpen()).toBeFalse();

      // brya has no active checklist: its Completed list opens by default.
      selectDevice('brya / vell');
      expect(byTestId('assignments-list')).toBeNull();
      expect(textOf(byTestId('no-active-note'))).toBe(
        'No active checklists right now.'
      );
      expect(completedLabel()).toBe('Completed (6)');
      expect(isCompletedOpen()).toBeTrue();
      expect(completedTitles().length).toBe(5);
      expect(textOf(byTestId('show-all-completed-btn'))).toBe('Show all (6)');

      selectDevice('octopus / kracko');
      expect(activeTitles()).toEqual(['Octopus DVT']);
      expect(byTestId('no-active-note')).toBeNull();
      expect(completedLabel()).toBe('Completed (1)');
      expect(isCompletedOpen()).toBeFalse();

      click('completed-toggle');
      expect(completedTitles()).toEqual(['Done Octopus']);
      expect(byTestId('show-all-completed-btn')).toBeNull();
    });

    it('keeps the device filter across refreshes while the selected device is still present', () => {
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
        of(presetsResponse([brya, atlas]))
      );

      createPage();
      selectDevice('octopus / kracko');
      expect(page().selectedDevice()).toBe('octopus / kracko');

      // Still present after refresh: selection is kept.
      refreshPage();
      expect(page().selectedDevice()).toBe('octopus / kracko');
      expect(cardTitles()).toEqual(['Octopus DVT']);

      selectDevice('BRYA /  Vell');
      expect(page().selectedDevice()).toBe('brya / vell');
      expect(cardTitles()).toEqual(['Brya EVT']);

      // Same device with different casing remains selected.
      refreshPage();
      expect(page().selectedDevice()).toBe('brya / vell');
      expect(cardTitles()).toEqual(['Brya DVT']);

      expect(dashboardSpy.getDevicePresets.calls.allArgs()).toEqual([
        [false],
        [true],
        [true],
      ]);
    });

    it('resets the device filter when the selected device is gone after refresh', () => {
      dashboardSpy.getDevicePresets.and.returnValues(
        of(presetsResponse([brya, octopus])),
        of(presetsResponse([brya, atlas])),
        of(presetsResponse([brya]))
      );

      createPage();
      selectDevice('octopus / kracko');
      expect(cardTitles()).toEqual(['Octopus DVT']);

      refreshPage();

      expect(page().selectedDevice()).toBe('');
      expect(cardTitles()).toEqual(['Brya DVT', 'Atlas DVT']);
      expect(byTestId('device-select')).not.toBeNull();
      expect(byTestId('empty-state')).toBeNull();

      selectDevice('atlas / atlas');
      refreshPage();

      expect(page().selectedDevice()).toBe('');
      expect(cardTitles()).toEqual(['Brya DVT']);
      expect(
        page()
          .deviceOptions()
          .map(opt => opt.key)
      ).toEqual(['brya / vell']);
      expect(byTestId('device-select')).toBeNull();
    });

    it('resets the device filter when the only checklist of the selected device becomes UPCOMING', () => {
      dashboardSpy.getDevicePresets.and.returnValues(
        of(presetsResponse([brya, octopus, atlas])),
        of(presetsResponse([brya, {...octopus, state: 'UPCOMING'}, atlas]))
      );
      createPage();
      selectDevice('octopus / kracko');
      expect(page().selectedDevice()).toBe('octopus / kracko');

      refreshPage();

      expect(page().selectedDevice()).toBe('');
      expect(cardTitles()).toEqual(['Brya DVT', 'Atlas DVT']);
      expect(
        page()
          .deviceOptions()
          .map(opt => opt.key)
      ).toEqual(['atlas / atlas', 'brya / vell']);
      expect(byTestId('empty-state')).toBeNull();
    });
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
    expect(cardTitles()).toEqual(['Newest Checklist']);
  });

  it('keeps unknown checklist states in the Active list with a non-launchable unknown badge', () => {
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

    createPage();

    expect(activeTitles()).toEqual(['Active', 'Paused', 'Blank']);
    expect(completedLabel()).toBe('Completed (1)');
    expect(isCompletedOpen()).toBeFalse();

    const cards = Array.from(
      byTestId('assignments-list')?.querySelectorAll('app-assignment-card') ??
        []
    );
    const badges = cards.map(card =>
      card.querySelector('[data-testid="assignment-state-badge"]')
    );
    expect(badges[0]).toBeNull();
    expect(badges.slice(1).map(badge => badge?.textContent?.trim())).toEqual([
      'PAUSED',
      'Unknown',
    ]);
    for (const [index, card] of cards.entries()) {
      if (index === 0) {
        continue;
      }
      expect(badges[index]?.classList.contains('state-unknown')).toBeTrue();
      expect(card.querySelector('[data-testid="run-all-btn"]')).toBeNull();
      expect(
        card.querySelector<HTMLButtonElement>('[data-testid="run-preset-btn"]')
          ?.disabled
      ).toBeTrue();
      expect(
        textOf(card.querySelector('[data-testid="non-launchable-reason"] span'))
      ).toBe("This checklist can't be launched right now.");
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

  it('passes DUT readiness to completed cards as well', () => {
    dashboardSpy.listEnrolledDuts.and.returnValue(
      of([makeDut('dut-1', 'READY'), makeDut('dut-2', 'NEEDS_REPAIR')])
    );
    dashboardSpy.getDevicePresets.and.returnValue(
      of(presetsResponse(makeCompleted(['A'])))
    );

    createPage();

    expect(
      byTestId('completed-list')
        ?.querySelector('[data-testid="dut-readiness"]')
        ?.textContent?.trim()
    ).toBe('1/2 DUTs ready');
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
    const updated = new Date(2026, 11, 2, 10, 5);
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
    expect(textOf(byTestId('last-updated'))).toBe('Updated Dec 2, 10:05 AM');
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
          dutsError: DUTS_ERROR,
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
          dutsError: DUTS_TIMEOUT_ERROR,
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
          dutsError: DUTS_TIMEOUT_ERROR,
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
