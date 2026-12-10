import {ComponentFixture, TestBed} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {IAssignmentView, IPresetView} from '../../models/presets';
import {
  AssignmentCardComponent,
  IRunAssignmentEvent,
} from './assignment-card.component';

function makePreset(overrides: Partial<IPresetView> = {}): IPresetView {
  return {
    presetId: 'p-1',
    presetVersion: 1,
    displayName: 'CTS',
    description: 'CTS suite',
    signoffRequired: true,
    overridden: false,
    launchable: true,
    tab: 'SUITE',
    singleDut: false,
    testBuild: 'NONE',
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
    displayName: 'DVT Validation',
    state: 'ACTIVE',
    board: 'brya',
    model: 'vell',
    cycle: 2,
    osBuild: '15200215',
    presets: [
      makePreset({presetId: 'p-cts', displayName: 'CTS'}),
      makePreset({
        presetId: 'p-labqual',
        displayName: 'LabQual',
        tab: 'LABQUAL',
      }),
      makePreset({
        presetId: 'p-unsupported',
        displayName: 'Future Telemetry',
        tab: 'UNKNOWN',
        launchable: false,
      }),
    ],
    ...overrides,
  };
}

/** N bulk-eligible presets with distinct ids. */
function eligiblePresets(count: number): IPresetView[] {
  return Array.from({length: count}, (_, i) =>
    makePreset({presetId: `p-bulk-${i}`, displayName: `Bulk ${i}`})
  );
}

const INDIVIDUAL_PRESET = makePreset({
  presetId: 'p-single',
  displayName: 'Single DUT',
  singleDut: true,
});
const UNSUPPORTED_PRESET = makePreset({
  presetId: 'p-unsupported',
  displayName: 'Future Telemetry',
  tab: 'UNKNOWN',
  launchable: false,
});

describe('AssignmentCardComponent', () => {
  let fixture: ComponentFixture<AssignmentCardComponent>;
  let component: AssignmentCardComponent;

  /** Creates a fresh fixture (OnPush) with the given inputs and renders it. */
  function render(
    assignment: IAssignmentView,
    readyDutCount: number | null = null,
    totalDutCount: number | null = null
  ): HTMLElement {
    fixture = TestBed.createComponent(AssignmentCardComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('assignment', assignment);
    fixture.componentRef.setInput('readyDutCount', readyDutCount);
    fixture.componentRef.setInput('totalDutCount', totalDutCount);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function query(el: HTMLElement, testId: string): HTMLElement | null {
    return el.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  function runAllBtn(el: HTMLElement): HTMLButtonElement | null {
    return query(el, 'run-all-btn') as HTMLButtonElement | null;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AssignmentCardComponent, NoopAnimationsModule],
    }).compileComponents();
  });

  it('renders checklist metadata, live DUT readiness, and flat rows without a bulk CTA below 2 eligible presets', () => {
    const assignment = makeAssignment();
    const el = render(assignment, 2, 2);

    expect(el.textContent).toContain('DVT Validation');
    expect(query(el, 'assignment-state-badge')?.textContent?.trim()).toBe(
      'Active'
    );
    const meta = query(el, 'assignment-metadata')?.textContent ?? '';
    expect(meta).toContain('brya / vell');
    expect(meta).toContain('2/2 DUTs ready');
    expect(meta).toContain('Cycle 2');
    expect(meta).toContain('15200215');
    expect(meta).toContain('3 presets');

    expect(runAllBtn(el)).toBeNull();
    expect(query(el, 'run-all-tooltip')).toBeNull();
    expect(query(el, 'bulk-group-header')).toBeNull();
    expect(query(el, 'individual-group-header')).toBeNull();
    expect(query(el, 'select-all-checkbox')).toBeNull();
    expect(query(el, 'preset-select-checkbox')).toBeNull();
    expect(
      Array.from(el.querySelectorAll('.preset-title')).map(
        t => t.textContent?.trim()
      )
    ).toEqual(['CTS', 'LabQual', 'Future Telemetry']);
    // The first row leads its list, so it adds no second header divider.
    expect(
      el.querySelector('app-preset-row')?.previousElementSibling
    ).toBeNull();
  });

  describe('state badge', () => {
    const cases: ReadonlyArray<[string, string, string]> = [
      ['ACTIVE', 'Active', 'state-active'],
      ['COMPLETED', 'Completed', 'state-completed'],
      ['UPCOMING', 'Upcoming', 'state-upcoming'],
      ['PAUSED', 'PAUSED', 'state-unknown'],
      ['', 'Unknown', 'state-unknown'],
    ];

    for (const [state, label, cssClass] of cases) {
      it(`renders label "${label}" and class ${cssClass} for state "${state}"`, () => {
        const el = render(makeAssignment({state}));

        expect(component.stateLabel).toBe(label);
        expect(component.stateBadgeClass).toBe(cssClass);
        const badge = query(el, 'assignment-state-badge');
        expect(badge?.textContent?.trim()).toContain(label);
        expect(badge?.classList.contains(cssClass)).toBeTrue();
      });
    }

    it('shows check icon for COMPLETED and status dot otherwise', () => {
      let el = render(makeAssignment({state: 'COMPLETED'}));
      let badge = query(el, 'assignment-state-badge');
      expect(badge?.querySelector('.status-check')).not.toBeNull();
      expect(badge?.querySelector('.status-dot')).toBeNull();
      expect(
        el
          .querySelector('.assignment-card')
          ?.classList.contains('assignment-card-completed')
      ).toBeTrue();

      el = render(makeAssignment({state: 'ACTIVE'}));
      badge = query(el, 'assignment-state-badge');
      expect(badge?.querySelector('.status-check')).toBeNull();
      expect(badge?.querySelector('.status-dot')).not.toBeNull();
    });

    for (const state of ['toString', 'constructor', '__proto__']) {
      it(`treats Object.prototype key "${state}" as an unknown, non-launchable state`, () => {
        const el = render(makeAssignment({state, presets: eligiblePresets(2)}));

        expect(component.stateLabel).toBe(state);
        expect(component.stateBadgeClass).toBe('state-unknown');
        const badge = query(el, 'assignment-state-badge');
        expect(badge?.textContent?.trim()).toBe(state);
        expect(badge?.classList.contains('state-unknown')).toBeTrue();
        expect(component.canRunAll).toBeFalse();
        expect(runAllBtn(el)).toBeNull();
        expect(query(el, 'select-all-checkbox')).toBeNull();
      });
    }
  });

  describe('runPreset', () => {
    it('re-emits a preset row run as {assignment, preset}', () => {
      const preset = makePreset({presetId: 'p-only'});
      const assignment = makeAssignment({presets: [preset]});
      const el = render(assignment);
      const emitted: Array<{assignment: IAssignmentView; preset: IPresetView}> =
        [];
      component.runPreset.subscribe(e => emitted.push(e));

      const rowBtn = el.querySelector<HTMLButtonElement>(
        'app-preset-row [data-testid="run-preset-btn"]'
      );
      expect(rowBtn?.disabled).toBeFalse();
      rowBtn?.click();

      expect(emitted).toEqual([{assignment, preset}]);
    });

    it('emits {assignment, preset} when onPresetRun is called directly', () => {
      const assignment = makeAssignment();
      render(assignment);
      const emitted: Array<{assignment: IAssignmentView; preset: IPresetView}> =
        [];
      component.runPreset.subscribe(e => emitted.push(e));

      component.onPresetRun(assignment.presets[1]);

      expect(emitted).toEqual([{assignment, preset: assignment.presets[1]}]);
    });

    it('renders one preset row per preset and tracks rows by presetId', () => {
      const assignment = makeAssignment();
      const el = render(assignment);

      expect(el.querySelectorAll('app-preset-row').length).toBe(3);
      expect(component.trackPreset(0, assignment.presets[2])).toBe(
        'p-unsupported'
      );
    });
  });

  describe('DUT readiness', () => {
    it('hides readiness when totalDutCount is null', () => {
      const el = render(makeAssignment(), 3, null);
      expect(component.hasDutReadiness).toBeFalse();
      expect(query(el, 'dut-readiness')).toBeNull();
      // The label getter still degrades safely without a total.
      expect(component.dutReadinessLabel).toBe('3/0 DUTs ready');
    });

    it('warns when 0 DUTs are ready', () => {
      const el = render(makeAssignment({presets: eligiblePresets(2)}), 0, 2);
      const readiness = query(el, 'dut-readiness');
      expect(readiness?.textContent?.trim()).toBe('0/2 DUTs ready');
      expect(readiness?.classList.contains('dut-readiness-warn')).toBeTrue();
      expect(runAllBtn(el)?.textContent).toContain('Run 2 presets');
    });

    it('treats null readyDutCount as 0 ready', () => {
      const el = render(makeAssignment(), null, 3);
      expect(component.resolvedReadyDutCount).toBe(0);
      const readiness = query(el, 'dut-readiness');
      expect(readiness?.textContent?.trim()).toBe('0/3 DUTs ready');
      expect(readiness?.classList.contains('dut-readiness-warn')).toBeTrue();
    });

    it('shows partial readiness without warning', () => {
      const el = render(makeAssignment(), 1, 3);
      const readiness = query(el, 'dut-readiness');
      expect(readiness?.textContent?.trim()).toBe('1/3 DUTs ready');
      expect(readiness?.classList.contains('dut-readiness-warn')).toBeFalse();
    });

    it('shows full readiness without warning', () => {
      const el = render(makeAssignment(), 4, 4);
      const readiness = query(el, 'dut-readiness');
      expect(readiness?.textContent?.trim()).toBe('4/4 DUTs ready');
      expect(readiness?.classList.contains('dut-readiness-warn')).toBeFalse();
    });

    it('uses singular "DUT" when the total is 1', () => {
      const el = render(makeAssignment(), 1, 1);
      expect(query(el, 'dut-readiness')?.textContent?.trim()).toBe(
        '1/1 DUT ready'
      );
    });

    it('uses plural "DUTs" when the total is 0', () => {
      render(makeAssignment(), 0, 0);
      expect(component.dutReadinessLabel).toBe('0/0 DUTs ready');
    });
  });

  describe('osBuildLabel', () => {
    it('shows the OS build when present', () => {
      const el = render(makeAssignment({osBuild: 'R120-1234'}));
      expect(component.osBuildLabel).toBe('R120-1234');
      expect(query(el, 'assignment-metadata')?.textContent).toContain(
        'OS build R120-1234'
      );
    });

    it('shows TBD for UPCOMING assignments without an OS build', () => {
      render(makeAssignment({state: 'UPCOMING', osBuild: ''}));
      expect(component.osBuildLabel).toBe('TBD');
    });

    it('shows "Entered at launch" for non-upcoming assignments without an OS build', () => {
      const el = render(makeAssignment({state: 'ACTIVE', osBuild: ''}));
      expect(component.osBuildLabel).toBe('Entered at launch');
      expect(query(el, 'assignment-metadata')?.textContent).toContain(
        'OS build Entered at launch'
      );
    });
  });

  it('demotes COMPLETED cards to a quiet stroked "Run N supplemental" CTA', () => {
    const el = render(
      makeAssignment({
        state: 'COMPLETED',
        presets: [...eligiblePresets(2), INDIVIDUAL_PRESET],
      })
    );

    const btn = runAllBtn(el);
    expect(btn?.disabled).toBeFalse();
    expect(btn?.textContent).toContain('Run 2 supplemental');
    expect(btn?.classList.contains('run-all-btn-supplemental')).toBeTrue();
    expect(component.runAllTooltip).toBe(
      'Launch 2 supplemental presets on a shared pool and OS build.'
    );
  });

  it('hides the bulk CTA on COMPLETED cards with a single eligible preset', () => {
    const el = render(
      makeAssignment({
        state: 'COMPLETED',
        presets: [...eligiblePresets(1), INDIVIDUAL_PRESET],
      })
    );

    expect(runAllBtn(el)).toBeNull();
    expect(query(el, 'upcoming-notice')).toBeNull();
    expect(el.querySelectorAll('app-preset-row').length).toBe(2);
  });

  it('hides Run all, shows card-level upcoming notice, and uses TBD for empty OS build on UPCOMING assignments', () => {
    const el = render(
      makeAssignment({
        state: 'UPCOMING',
        osBuild: '',
        presets: [makePreset({launchable: false})],
      })
    );

    expect(query(el, 'assignment-state-badge')?.textContent?.trim()).toBe(
      'Upcoming'
    );
    expect(query(el, 'assignment-metadata')?.textContent).toContain(
      'OS build TBD'
    );
    expect(query(el, 'assignment-metadata')?.textContent).toContain('1 preset');
    expect(query(el, 'upcoming-notice')?.textContent).toContain(
      'Runs unlock when active'
    );
    expect(runAllBtn(el)).toBeNull();
    expect(query(el, 'run-all-tooltip')).toBeNull();
  });

  it('renders empty state when checklist has no presets', () => {
    const el = render(makeAssignment({presets: []}));

    expect(el.textContent).toContain('No presets in this checklist.');
    expect(el.querySelectorAll('app-preset-row').length).toBe(0);
    expect(query(el, 'assignment-metadata')?.textContent).toContain(
      '0 presets'
    );
    expect(runAllBtn(el)).toBeNull();
  });

  describe('multi-select', () => {
    function checkboxes(el: HTMLElement): HTMLInputElement[] {
      return Array.from(
        el.querySelectorAll<HTMLInputElement>(
          '[data-testid="preset-select-checkbox"] input[type="checkbox"]'
        )
      );
    }

    function masterInput(el: HTMLElement): HTMLInputElement {
      return el.querySelector<HTMLInputElement>(
        '[data-testid="select-all-checkbox"] input[type="checkbox"]'
      )!;
    }

    function clickCheckbox(el: HTMLElement, index: number): void {
      checkboxes(el)[index].click();
      fixture.detectChanges();
    }

    function clickMaster(el: HTMLElement): void {
      masterInput(el).click();
      fixture.detectChanges();
    }

    function selectedRows(el: HTMLElement): number {
      return checkboxes(el).filter(input => input.checked).length;
    }

    function rowTitles(el: HTMLElement): string[] {
      return Array.from(el.querySelectorAll('.preset-title')).map(
        t => t.textContent?.trim() ?? ''
      );
    }

    function collectRunAll(): IRunAssignmentEvent[] {
      const emitted: IRunAssignmentEvent[] = [];
      component.runAll.subscribe(e => emitted.push(e));
      return emitted;
    }

    function mixedAssignment(
      overrides: Partial<IAssignmentView> = {}
    ): IAssignmentView {
      return makeAssignment({
        presets: [INDIVIDUAL_PRESET, ...eligiblePresets(3), UNSUPPORTED_PRESET],
        ...overrides,
      });
    }

    function headerParts(header: HTMLElement | null): string[] {
      return Array.from(
        header?.querySelectorAll('.group-label > span') ?? []
      ).map(part => part.textContent?.trim() ?? '');
    }

    it('groups presets into labelled "Run together" and "Run individually" sections', () => {
      const el = render(mixedAssignment());

      expect(headerParts(query(el, 'bulk-group-header'))).toEqual([
        'Run together',
        '·',
        '3',
        '·',
        'Shared pool & OS build',
      ]);
      expect(headerParts(query(el, 'individual-group-header'))).toEqual([
        'Run individually',
        '·',
        '2',
        '·',
        'Each needs its own DUT or test build',
      ]);
      expect(rowTitles(el)).toEqual([
        'Bulk 0',
        'Bulk 1',
        'Bulk 2',
        'Single DUT',
        'Future Telemetry',
      ]);
      expect(checkboxes(el).length).toBe(3);
    });

    it('hides group-header separators from screen readers', () => {
      const el = render(mixedAssignment());

      const separators = Array.from(
        el.querySelectorAll('.group-header .meta-sep')
      );
      expect(separators.length).toBe(4);
      expect(
        separators.every(sep => sep.getAttribute('aria-hidden') === 'true')
      ).toBeTrue();
    });

    it('toggles the master checkbox once when its label is clicked', () => {
      const el = render(mixedAssignment());
      const label = query(el, 'select-all-label') as HTMLLabelElement;

      expect(label.htmlFor).toBe(masterInput(el).id);
      label.click();
      fixture.detectChanges();
      expect(selectedRows(el)).toBe(0);
      expect(masterInput(el).checked).toBeFalse();

      label.click();
      fixture.detectChanges();
      expect(selectedRows(el)).toBe(3);
      expect(masterInput(el).checked).toBeTrue();
    });

    it('checks every bulk-eligible preset by default and runs them all', () => {
      const assignment = mixedAssignment();
      const el = render(assignment, 2, 2);
      const emitted = collectRunAll();

      expect(checkboxes(el).every(input => input.checked)).toBeTrue();
      expect(masterInput(el).checked).toBeTrue();
      expect(masterInput(el).indeterminate).toBeFalse();
      expect(selectedRows(el)).toBe(3);
      expect(runAllBtn(el)?.textContent?.trim()).toContain('Run 3 presets');
      expect(component.runAllTooltip).toBe(
        'Launch 3 presets on a shared pool and OS build.'
      );
      expect(
        query(el, 'run-all-tooltip')?.hasAttribute('tabindex')
      ).toBeFalse();

      runAllBtn(el)?.click();
      expect(emitted).toEqual([{assignment}]);
      expect('presetIds' in emitted[0]).toBeFalse();
    });

    it('shows an indeterminate master checkbox and emits the subset in checklist order', () => {
      const assignment = mixedAssignment();
      const el = render(assignment);
      const emitted = collectRunAll();

      clickCheckbox(el, 1);
      expect(masterInput(el).checked).toBeFalse();
      expect(masterInput(el).indeterminate).toBeTrue();
      expect(selectedRows(el)).toBe(2);
      expect(runAllBtn(el)?.textContent).toContain('Run 2 presets');
      expect(checkboxes(el).map(input => input.checked)).toEqual([
        true,
        false,
        true,
      ]);

      runAllBtn(el)?.click();
      expect(emitted).toEqual([
        {assignment, presetIds: ['p-bulk-0', 'p-bulk-2']},
      ]);
    });

    it('uses singular copy for one selected preset and re-checks rows', () => {
      const el = render(mixedAssignment());

      clickCheckbox(el, 0);
      clickCheckbox(el, 1);
      expect(runAllBtn(el)?.textContent).toContain('Run 1 preset');
      expect(component.runAllTooltip).toBe(
        'Launch 1 preset on a shared pool and OS build.'
      );

      clickCheckbox(el, 1);
      expect(runAllBtn(el)?.textContent).toContain('Run 2 presets');
    });

    it('master checkbox clears all, then selects all again', () => {
      const assignment = mixedAssignment();
      const el = render(assignment);
      const emitted = collectRunAll();

      clickMaster(el);
      expect(checkboxes(el).some(input => input.checked)).toBeFalse();
      expect(masterInput(el).checked).toBeFalse();
      expect(masterInput(el).indeterminate).toBeFalse();
      expect(selectedRows(el)).toBe(0);
      expect(runAllBtn(el)?.disabled).toBeTrue();
      expect(runAllBtn(el)?.textContent).toContain('Run presets');
      expect(component.runAllTooltip).toBe('Select at least 1 preset to run');
      expect(query(el, 'run-all-tooltip')?.getAttribute('tabindex')).toBe('0');
      component.onRunAllClick();
      expect(emitted).toEqual([]);

      clickMaster(el);
      expect(checkboxes(el).every(input => input.checked)).toBeTrue();
      expect(runAllBtn(el)?.textContent).toContain('Run 3 presets');
    });

    it('master checkbox selects all from a partial selection', () => {
      const el = render(mixedAssignment());

      clickCheckbox(el, 2);
      clickMaster(el);

      expect(checkboxes(el).every(input => input.checked)).toBeTrue();
      expect(masterInput(el).indeterminate).toBeFalse();
    });

    it('uses "Run K supplemental" copy on COMPLETED checklists', () => {
      const el = render(mixedAssignment({state: 'COMPLETED'}));

      clickCheckbox(el, 0);
      expect(runAllBtn(el)?.textContent).toContain('Run 2 supplemental');
      expect(component.runAllTooltip).toBe(
        'Launch 2 supplemental presets on a shared pool and OS build.'
      );

      clickCheckbox(el, 1);
      expect(runAllBtn(el)?.textContent).toContain('Run 1 supplemental');
      expect(component.runAllTooltip).toBe(
        'Launch 1 supplemental preset on a shared pool and OS build.'
      );

      clickCheckbox(el, 2);
      expect(runAllBtn(el)?.disabled).toBeTrue();
      expect(runAllBtn(el)?.textContent).toContain('Run supplemental');
    });

    it('renders only the "Run together" group when every preset is bulk-eligible', () => {
      const el = render(makeAssignment({presets: eligiblePresets(2)}));

      expect(query(el, 'bulk-group-header')).not.toBeNull();
      expect(query(el, 'individual-group-header')).toBeNull();
      expect(checkboxes(el).length).toBe(2);
    });

    it('asks to update Satlab when every individual preset is unsupported', () => {
      const el = render(
        makeAssignment({presets: [...eligiblePresets(2), UNSUPPORTED_PRESET]})
      );

      expect(headerParts(query(el, 'individual-group-header'))).toEqual([
        'Run individually',
        '·',
        '1',
        '·',
        'Update Satlab to run',
      ]);
      expect(component.individualGroupHint).toBe('Update Satlab to run');
    });

    it('keeps unchecked presets and selects newly added ones when the assignment refreshes', () => {
      const el = render(mixedAssignment());
      clickCheckbox(el, 0);
      const emitted = collectRunAll();

      // p-bulk-1 becomes non-bulk-eligible, p-bulk-2 is removed, p-new added.
      const refreshed = makeAssignment({
        presets: [
          makePreset({presetId: 'p-bulk-0', displayName: 'Bulk 0'}),
          makePreset({
            presetId: 'p-bulk-1',
            displayName: 'Bulk 1',
            singleDut: true,
          }),
          makePreset({presetId: 'p-bulk-3', displayName: 'Bulk 3'}),
          makePreset({presetId: 'p-new', displayName: 'New'}),
        ],
      });
      fixture.componentRef.setInput('assignment', refreshed);
      fixture.detectChanges();

      expect(checkboxes(el).map(input => input.checked)).toEqual([
        false,
        true,
        true,
      ]);
      expect(runAllBtn(el)?.textContent).toContain('Run 2 presets');
      runAllBtn(el)?.click();
      expect(emitted).toEqual([
        {assignment: refreshed, presetIds: ['p-bulk-3', 'p-new']},
      ]);
    });

    it('resets to all selected when the card shows a different assignment', () => {
      const el = render(mixedAssignment());
      clickCheckbox(el, 0);

      fixture.componentRef.setInput(
        'assignment',
        mixedAssignment({assignmentId: 'a-2'})
      );
      fixture.detectChanges();

      expect(checkboxes(el).every(input => input.checked)).toBeTrue();
      expect(runAllBtn(el)?.textContent).toContain('Run 3 presets');
    });

    const hiddenCases: ReadonlyArray<[string, Partial<IAssignmentView>]> = [
      ['UPCOMING checklists', {state: 'UPCOMING', presets: eligiblePresets(3)}],
      ['unknown states', {state: 'PAUSED', presets: eligiblePresets(3)}],
      [
        'fewer than 2 bulk-eligible presets',
        {presets: [INDIVIDUAL_PRESET, ...eligiblePresets(1)]},
      ],
      ['checklists without presets', {presets: []}],
    ];
    for (const [label, overrides] of hiddenCases) {
      it(`shows no groups, checkboxes, or bulk CTA for ${label}`, () => {
        const el = render(makeAssignment(overrides));

        expect(checkboxes(el).length).toBe(0);
        expect(query(el, 'select-all-checkbox')).toBeNull();
        expect(query(el, 'bulk-group-header')).toBeNull();
        expect(runAllBtn(el)).toBeNull();
        expect(selectedRows(el)).toBe(0);
      });
    }

    it('keeps original checklist order in the flat layout', () => {
      const el = render(
        makeAssignment({presets: [INDIVIDUAL_PRESET, ...eligiblePresets(1)]})
      );

      expect(rowTitles(el)).toEqual(['Single DUT', 'Bulk 0']);
    });

    it('ignores toggles for presets that cannot be selected', () => {
      render(mixedAssignment());

      component.onTogglePresetSelection(INDIVIDUAL_PRESET);
      expect(component.isPresetSelected(INDIVIDUAL_PRESET)).toBeFalse();

      render(makeAssignment({state: 'PAUSED', presets: eligiblePresets(2)}));
      const [first] = component.assignment.presets;
      component.onTogglePresetSelection(first);
      expect(component.isPresetSelected(first)).toBeFalse();
    });

    it('drops the selection when the checklist leaves a launchable state', () => {
      const el = render(mixedAssignment());

      fixture.componentRef.setInput(
        'assignment',
        mixedAssignment({state: 'PAUSED'})
      );
      fixture.detectChanges();

      expect(checkboxes(el).length).toBe(0);
      expect(component.canRunAll).toBeFalse();
      expect(runAllBtn(el)).toBeNull();
    });
  });
});
