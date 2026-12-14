import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MatTooltip} from '@angular/material/tooltip';
import {By} from '@angular/platform-browser';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {IAssignmentView, IPresetView} from '../../models/presets';
import {
  AssignmentCardComponent,
  IRunAssignmentEvent,
} from './assignment-card.component';

const SELECT_TO_RUN_REASON = 'Select at least 1 preset to run';
const SELECT_FOR_EXTRA_RUN_REASON = 'Select at least 1 preset for an extra run';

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
    firmwareVersion: '',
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

  /**
   * Creates a fresh fixture (OnPush) with the given inputs and renders it.
   * `showCycle` is bound only when given, so its default stays observable.
   */
  function render(
    assignment: IAssignmentView,
    readyDutCount: number | null = null,
    totalDutCount: number | null = null,
    showCycle?: boolean
  ): HTMLElement {
    fixture = TestBed.createComponent(AssignmentCardComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('assignment', assignment);
    fixture.componentRef.setInput('readyDutCount', readyDutCount);
    fixture.componentRef.setInput('totalDutCount', totalDutCount);
    if (showCycle !== undefined) {
      fixture.componentRef.setInput('showCycle', showCycle);
    }
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function query(el: HTMLElement, testId: string): HTMLElement | null {
    return el.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  function runAllBtn(el: HTMLElement): HTMLButtonElement | null {
    return query(el, 'run-all-btn') as HTMLButtonElement | null;
  }

  /** Text of `node` without its icon ligatures, whitespace-normalized. */
  function labelOf(node: Element | null): string | undefined {
    if (!node) {
      return undefined;
    }
    const copy = node.cloneNode(true) as Element;
    copy.querySelectorAll('mat-icon').forEach(icon => icon.remove());
    return copy.textContent?.replace(/\s+/g, ' ').trim();
  }

  /** Metadata items of the card header in DOM order, without separators. */
  function metaItems(el: HTMLElement): string[] {
    return Array.from(
      query(el, 'assignment-metadata')?.querySelectorAll(
        ':scope > span:not(.meta-sep)'
      ) ?? []
    ).map(item => item.textContent?.trim() ?? '');
  }

  /** The tooltip directive wrapping the bulk action. */
  function runAllTooltip(): MatTooltip {
    return fixture.debugElement
      .query(By.css('[data-testid="run-all-tooltip"]'))
      .injector.get(MatTooltip);
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AssignmentCardComponent, NoopAnimationsModule],
    }).compileComponents();
  });

  it('renders a decluttered ACTIVE header and flat rows without a bulk CTA below 2 eligible presets', () => {
    const assignment = makeAssignment();
    const el = render(assignment, 2, 2);

    expect(el.querySelector('.card-title')?.textContent?.trim()).toBe(
      'DVT Validation'
    );
    expect(query(el, 'assignment-state-badge')).toBeNull();
    expect(el.querySelector('.status-badge')).toBeNull();
    expect(metaItems(el)).toEqual([
      'brya / vell',
      '2/2 DUTs ready',
      'OS build 15200215',
    ]);
    const meta = query(el, 'assignment-metadata')?.textContent ?? '';
    expect(meta).not.toContain('Cycle');
    expect(meta).not.toMatch(/\d+ presets?/);
    expect(el.textContent).not.toContain('3 presets');
    expect(el.textContent).not.toContain('Active');
    expect(
      query(el, 'non-launchable-reason')?.querySelector('span')?.textContent
    ).toBe(
      "Can't be launched from this dashboard. Contact your Google support " +
        'team if you need to run it.'
    );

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
    it('renders no badge on ACTIVE cards', () => {
      const el = render(makeAssignment({state: 'ACTIVE'}));

      expect(component.showStateBadge).toBeFalse();
      expect(query(el, 'assignment-state-badge')).toBeNull();
      expect(el.querySelector('.status-check')).toBeNull();
      expect(el.querySelector('.status-dot')).toBeNull();
      expect(
        el
          .querySelector('.assignment-card')
          ?.classList.contains('assignment-card-completed')
      ).toBeFalse();
    });

    it('renders the "Completed" badge with a check icon on COMPLETED cards', () => {
      const el = render(makeAssignment({state: 'COMPLETED'}));

      const badge = query(el, 'assignment-state-badge');
      expect(component.showStateBadge).toBeTrue();
      expect(component.stateLabel).toBe('Completed');
      expect(labelOf(badge)).toBe('Completed');
      expect(badge?.classList.contains('state-completed')).toBeTrue();
      expect(badge?.classList.contains('state-unknown')).toBeFalse();
      expect(badge?.querySelector('.status-check')).not.toBeNull();
      expect(badge?.querySelector('.status-dot')).toBeNull();
      expect(
        el
          .querySelector('.assignment-card')
          ?.classList.contains('assignment-card-completed')
      ).toBeTrue();
    });

    const unknownCases: ReadonlyArray<[string, string]> = [
      ['PAUSED', 'PAUSED'],
      ['UPCOMING', 'UPCOMING'],
      ['', 'Unknown'],
    ];

    for (const [state, label] of unknownCases) {
      it(`renders the unknown-state badge "${label}" with a status dot for state "${state}"`, () => {
        const el = render(makeAssignment({state}));

        const badge = query(el, 'assignment-state-badge');
        expect(component.showStateBadge).toBeTrue();
        expect(component.stateLabel).toBe(label);
        expect(labelOf(badge)).toBe(label);
        expect(badge?.classList.contains('state-unknown')).toBeTrue();
        expect(badge?.classList.contains('state-completed')).toBeFalse();
        expect(badge?.querySelector('.status-check')).toBeNull();
        expect(badge?.querySelector('.status-dot')).not.toBeNull();
        expect(
          el
            .querySelector('.assignment-card')
            ?.classList.contains('assignment-card-completed')
        ).toBeFalse();
      });
    }

    for (const state of ['toString', 'constructor', '__proto__']) {
      it(`treats Object.prototype key "${state}" as an unknown, non-launchable state`, () => {
        const el = render(makeAssignment({state, presets: eligiblePresets(2)}));

        expect(component.stateLabel).toBe(state);
        const badge = query(el, 'assignment-state-badge');
        expect(labelOf(badge)).toBe(state);
        expect(badge?.classList.contains('state-unknown')).toBeTrue();
        expect(component.canRunAll).toBeFalse();
        expect(runAllBtn(el)).toBeNull();
        expect(query(el, 'select-all-checkbox')).toBeNull();
      });
    }
  });

  describe('removed clutter', () => {
    const noisyPresets = [
      ...eligiblePresets(2).map(preset => ({
        ...preset,
        presetVersion: 7,
        overridden: true,
      })),
      {...INDIVIDUAL_PRESET, presetVersion: 7, overridden: true},
    ];

    /** Asserts that no removed header or row text is visible in `el`. */
    function expectNoRemovedText(el: HTMLElement): void {
      const text = el.textContent ?? '';
      expect(text).not.toContain('Overridden');
      expect(text).not.toMatch(/unlock/i);
      // The bulk action ("Run N presets") is the only preset count left.
      expect(text.replace(/Run \d+ presets?/g, '')).not.toMatch(/\d+ presets?/);
      expect(text).not.toMatch(/\bv\d/);
      expect(text).not.toContain('TBD');
      expect(text).not.toContain('Entered at launch');
      expect(text).not.toContain('supplemental');
      expect(
        el.querySelector('.status-badge')?.textContent ?? ''
      ).not.toContain('Active');
    }

    it('shows no version, override, preset count, state pill or unlock text on a grouped ACTIVE card', () => {
      const el = render(makeAssignment({presets: noisyPresets}), 1, 1);

      expect(query(el, 'bulk-group-header')).not.toBeNull();
      expect(el.querySelectorAll('app-preset-row').length).toBe(3);
      expect(metaItems(el)).toEqual([
        'brya / vell',
        '1/1 DUT ready',
        'OS build 15200215',
      ]);
      expectNoRemovedText(el);
      const header = el.querySelector('.card-header')?.textContent ?? '';
      expect(header).not.toContain('Active');
      expect(header).not.toContain('3 presets');
      expect(el.querySelector('.status-badge')).toBeNull();
    });

    it('shows no version, override, preset count or unlock text on a flat card for every state', () => {
      for (const state of ['ACTIVE', 'COMPLETED', 'UPCOMING', 'PAUSED']) {
        const el = render(
          makeAssignment({state, osBuild: '', presets: [noisyPresets[2]]})
        );

        expect(el.querySelectorAll('app-preset-row').length)
          .withContext(state)
          .toBe(1);
        expectNoRemovedText(el);
        expect(el.querySelector('.card-header')?.textContent ?? '')
          .withContext(state)
          .not.toMatch(/Active|presets/);
      }
    });
  });

  describe('title heading', () => {
    function title(el: HTMLElement): HTMLElement {
      return el.querySelector<HTMLElement>('.card-title')!;
    }

    it('is a level-2 heading without aria-level by default', () => {
      const el = render(makeAssignment());

      expect(component.headingLevel).toBe(2);
      expect(title(el).tagName).toBe('H2');
      expect(title(el).hasAttribute('aria-level')).toBeFalse();
      expect(title(el).textContent?.trim()).toBe('DVT Validation');
    });

    it('follows headingLevel: aria-level 3 for 3 and no attribute for 2', () => {
      const el = render(makeAssignment({state: 'COMPLETED'}));

      fixture.componentRef.setInput('headingLevel', 3);
      fixture.detectChanges();
      expect(title(el).tagName).toBe('H2');
      expect(title(el).getAttribute('aria-level')).toBe('3');

      fixture.componentRef.setInput('headingLevel', 2);
      fixture.detectChanges();
      expect(title(el).hasAttribute('aria-level')).toBeFalse();
    });

    it('keeps the title out of the tab order but focusable from code', () => {
      const el = render(makeAssignment());

      expect(title(el).getAttribute('tabindex')).toBe('-1');
      expect(title(el).tabIndex).toBe(-1);
    });

    it('focusTitle() focuses the title without scrolling', () => {
      const el = render(makeAssignment());
      const focusSpy = spyOn(title(el), 'focus').and.callThrough();
      expect(document.activeElement).not.toBe(title(el));

      component.focusTitle();

      expect(focusSpy).toHaveBeenCalledOnceWith({preventScroll: true});
      expect(document.activeElement).toBe(title(el));
    });

    it('focusTitle() does nothing before the card is rendered', () => {
      fixture = TestBed.createComponent(AssignmentCardComponent);
      fixture.componentRef.setInput('assignment', makeAssignment());
      const focusSpy = spyOn(HTMLElement.prototype, 'focus');

      expect(() => fixture.componentInstance.focusTitle()).not.toThrow();

      expect(focusSpy).not.toHaveBeenCalled();
    });
  });

  describe('cycle', () => {
    it('hides "Cycle N" by default', () => {
      const el = render(makeAssignment({cycle: 4}), 1, 1);

      expect(component.showCycle).toBeFalse();
      expect(query(el, 'assignment-cycle')).toBeNull();
      expect(el.textContent).not.toContain('Cycle');
    });

    it('hides "Cycle N" when showCycle is false, also on COMPLETED cards', () => {
      const el = render(
        makeAssignment({state: 'COMPLETED', cycle: 4}),
        1,
        1,
        false
      );

      expect(query(el, 'assignment-cycle')).toBeNull();
      expect(el.textContent).not.toContain('Cycle');
    });

    it('shows "Cycle N" between DUT readiness and the OS build when showCycle is true', () => {
      const el = render(makeAssignment({cycle: 4}), 1, 3, true);

      expect(query(el, 'assignment-cycle')?.textContent?.trim()).toBe(
        'Cycle 4'
      );
      expect(metaItems(el)).toEqual([
        'brya / vell',
        '1/3 DUTs ready',
        'Cycle 4',
        'OS build 15200215',
      ]);
    });

    it('follows showCycle when the input changes', () => {
      const el = render(makeAssignment({cycle: 4}), null, null, true);
      expect(metaItems(el)).toEqual([
        'brya / vell',
        'Cycle 4',
        'OS build 15200215',
      ]);

      fixture.componentRef.setInput('showCycle', false);
      fixture.detectChanges();

      expect(metaItems(el)).toEqual(['brya / vell', 'OS build 15200215']);
    });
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
      expect(metaItems(el)).toEqual(['brya / vell', 'OS build 15200215']);
      // The label getter still degrades safely without a total.
      expect(component.dutReadinessLabel).toBe('3/0 DUTs ready');
    });

    it('warns when 0 DUTs are ready', () => {
      const el = render(makeAssignment({presets: eligiblePresets(2)}), 0, 2);
      const readiness = query(el, 'dut-readiness');
      expect(readiness?.textContent?.trim()).toBe('0/2 DUTs ready');
      expect(readiness?.classList.contains('dut-readiness-warn')).toBeTrue();
      expect(labelOf(runAllBtn(el))).toBe('Run 2 presets');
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

  describe('OS build', () => {
    it('shows the OS build when present', () => {
      const el = render(makeAssignment({osBuild: 'R120-1234'}));

      expect(query(el, 'assignment-os-build')?.textContent?.trim()).toBe(
        'OS build R120-1234'
      );
      expect(metaItems(el)).toEqual(['brya / vell', 'OS build R120-1234']);
    });

    for (const state of ['ACTIVE', 'COMPLETED', 'UPCOMING', 'PAUSED']) {
      it(`omits the OS build item for a ${state} checklist without an OS build`, () => {
        const el = render(makeAssignment({state, osBuild: ''}), 1, 1, true);

        expect(query(el, 'assignment-os-build')).toBeNull();
        expect(metaItems(el)).toEqual([
          'brya / vell',
          '1/1 DUT ready',
          'Cycle 2',
        ]);
        const meta = query(el, 'assignment-metadata')?.textContent ?? '';
        expect(meta).not.toContain('OS build');
        expect(meta).not.toContain('TBD');
        expect(meta).not.toContain('Entered at launch');
      });
    }

    it('leaves no dangling separator after the last metadata item', () => {
      const el = render(makeAssignment({osBuild: ''}));

      const meta = query(el, 'assignment-metadata');
      expect(metaItems(el)).toEqual(['brya / vell']);
      expect(meta?.querySelectorAll('.meta-sep').length).toBe(0);
      expect(
        meta?.lastElementChild?.classList.contains('meta-sep')
      ).toBeFalse();
    });
  });

  it('demotes COMPLETED cards to a quiet stroked "Run N extra" CTA without an enabled-state tooltip', () => {
    const el = render(
      makeAssignment({
        state: 'COMPLETED',
        presets: [...eligiblePresets(2), INDIVIDUAL_PRESET],
      })
    );

    const btn = runAllBtn(el);
    expect(btn?.disabled).toBeFalse();
    expect(labelOf(btn)).toBe('Run 2 extra');
    expect(component.runAllButtonLabel).toBe('Run 2 extra');
    expect(btn?.classList.contains('run-all-btn-extra')).toBeTrue();
    expect(btn?.classList.contains('run-all-btn')).toBeFalse();
    expect(btn?.classList.contains('run-all-btn-supplemental')).toBeFalse();
    expect(el.textContent).not.toContain('supplemental');
    expect(runAllTooltip().disabled).toBeTrue();
    expect(query(el, 'run-all-tooltip')?.hasAttribute('tabindex')).toBeFalse();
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
    expect(el.textContent).not.toMatch(/unlock/i);
    expect(el.querySelectorAll('app-preset-row').length).toBe(2);
  });

  it('renders an UPCOMING checklist that reaches a card as an unknown state without an upcoming notice', () => {
    const el = render(
      makeAssignment({
        state: 'UPCOMING',
        osBuild: '',
        presets: [makePreset({launchable: false})],
      })
    );

    expect(labelOf(query(el, 'assignment-state-badge'))).toBe('UPCOMING');
    expect(metaItems(el)).toEqual(['brya / vell']);
    expect(query(el, 'upcoming-notice')).toBeNull();
    expect(el.textContent).not.toMatch(/unlock/i);
    expect(el.textContent).not.toContain('TBD');
    expect(runAllBtn(el)).toBeNull();
    expect(query(el, 'run-all-tooltip')).toBeNull();
    expect(
      query(el, 'non-launchable-reason')?.querySelector('span')?.textContent
    ).toBe("This checklist isn't active yet.");
  });

  it('renders empty state when checklist has no presets', () => {
    const el = render(makeAssignment({presets: []}));

    expect(el.querySelector('.empty-presets')?.textContent?.trim()).toBe(
      'No presets in this checklist.'
    );
    expect(el.querySelectorAll('app-preset-row').length).toBe(0);
    expect(metaItems(el)).toEqual(['brya / vell', 'OS build 15200215']);
    expect(el.textContent).not.toContain('0 presets');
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

    it('groups presets into labelled "Run together (N)" and "Run individually (N)" sections', () => {
      const el = render(mixedAssignment());

      expect(headerParts(query(el, 'bulk-group-header'))).toEqual([
        'Run together (3)',
        'Shared pool & OS build',
      ]);
      expect(headerParts(query(el, 'individual-group-header'))).toEqual([
        'Run individually (2)',
        'Each needs its own DUT or test build',
      ]);
      expect(component.individualGroupHint).toBe(
        'Each needs its own DUT or test build'
      );
      expect(rowTitles(el)).toEqual([
        'Bulk 0',
        'Bulk 1',
        'Bulk 2',
        'Single DUT',
        'Future Telemetry',
      ]);
      expect(checkboxes(el).length).toBe(3);
    });

    it('renders group headers without dangling separators', () => {
      const el = render(mixedAssignment());

      expect(el.querySelectorAll('.group-header').length).toBe(2);
      expect(el.querySelectorAll('.group-header .meta-sep').length).toBe(0);
      for (const testId of ['bulk-group-header', 'individual-group-header']) {
        expect(query(el, testId)?.textContent)
          .withContext(testId)
          .not.toContain('·');
      }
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

    it('checks every bulk-eligible preset by default and runs them all without an enabled-state tooltip', () => {
      const assignment = mixedAssignment();
      const el = render(assignment, 2, 2);
      const emitted = collectRunAll();

      expect(checkboxes(el).every(input => input.checked)).toBeTrue();
      expect(masterInput(el).checked).toBeTrue();
      expect(masterInput(el).indeterminate).toBeFalse();
      expect(selectedRows(el)).toBe(3);
      const btn = runAllBtn(el);
      expect(labelOf(btn)).toBe('Run 3 presets');
      expect(btn?.classList.contains('run-all-btn')).toBeTrue();
      expect(btn?.classList.contains('run-all-btn-extra')).toBeFalse();
      expect(component.canRunAll).toBeTrue();
      expect(runAllTooltip().disabled).toBeTrue();
      expect(
        query(el, 'run-all-tooltip')?.hasAttribute('tabindex')
      ).toBeFalse();

      btn?.click();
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
      expect(labelOf(runAllBtn(el))).toBe('Run 2 presets');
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
      expect(labelOf(runAllBtn(el))).toBe('Run 1 preset');
      expect(runAllTooltip().disabled).toBeTrue();

      clickCheckbox(el, 1);
      expect(labelOf(runAllBtn(el))).toBe('Run 2 presets');
    });

    it('master checkbox clears all with a disabled-reason tooltip, then selects all again', () => {
      const assignment = mixedAssignment();
      const el = render(assignment);
      const emitted = collectRunAll();

      clickMaster(el);
      expect(checkboxes(el).some(input => input.checked)).toBeFalse();
      expect(masterInput(el).checked).toBeFalse();
      expect(masterInput(el).indeterminate).toBeFalse();
      expect(selectedRows(el)).toBe(0);
      expect(runAllBtn(el)?.disabled).toBeTrue();
      expect(labelOf(runAllBtn(el))).toBe('Run presets');
      expect(component.runAllDisabledReason).toBe(SELECT_TO_RUN_REASON);
      expect(runAllTooltip().message).toBe(SELECT_TO_RUN_REASON);
      expect(runAllTooltip().disabled).toBeFalse();
      expect(query(el, 'run-all-tooltip')?.getAttribute('tabindex')).toBe('0');
      component.onRunAllClick();
      expect(emitted).toEqual([]);

      clickMaster(el);
      expect(checkboxes(el).every(input => input.checked)).toBeTrue();
      expect(labelOf(runAllBtn(el))).toBe('Run 3 presets');
      expect(runAllBtn(el)?.disabled).toBeFalse();
      expect(runAllTooltip().disabled).toBeTrue();
      expect(
        query(el, 'run-all-tooltip')?.hasAttribute('tabindex')
      ).toBeFalse();
    });

    it('master checkbox selects all from a partial selection', () => {
      const el = render(mixedAssignment());

      clickCheckbox(el, 2);
      clickMaster(el);

      expect(checkboxes(el).every(input => input.checked)).toBeTrue();
      expect(masterInput(el).indeterminate).toBeFalse();
    });

    it('uses "Run K extra" copy and the extra-run disabled reason on COMPLETED checklists', () => {
      const el = render(mixedAssignment({state: 'COMPLETED'}));

      expect(labelOf(runAllBtn(el))).toBe('Run 3 extra');
      clickCheckbox(el, 0);
      expect(labelOf(runAllBtn(el))).toBe('Run 2 extra');
      expect(runAllTooltip().disabled).toBeTrue();

      clickCheckbox(el, 1);
      expect(labelOf(runAllBtn(el))).toBe('Run 1 extra');
      expect(runAllTooltip().disabled).toBeTrue();

      clickCheckbox(el, 2);
      const btn = runAllBtn(el);
      expect(btn?.disabled).toBeTrue();
      expect(labelOf(btn)).toBe('Run extra');
      expect(btn?.classList.contains('run-all-btn-extra')).toBeTrue();
      expect(component.runAllDisabledReason).toBe(SELECT_FOR_EXTRA_RUN_REASON);
      expect(runAllTooltip().message).toBe(SELECT_FOR_EXTRA_RUN_REASON);
      expect(runAllTooltip().disabled).toBeFalse();
      expect(query(el, 'run-all-tooltip')?.getAttribute('tabindex')).toBe('0');
      expect(el.textContent).not.toContain('supplemental');
    });

    it('renders only the "Run together" group when every preset is bulk-eligible', () => {
      const el = render(makeAssignment({presets: eligiblePresets(2)}));

      expect(headerParts(query(el, 'bulk-group-header'))).toEqual([
        'Run together (2)',
        'Shared pool & OS build',
      ]);
      expect(query(el, 'individual-group-header')).toBeNull();
      expect(checkboxes(el).length).toBe(2);
    });

    it('says the individual presets cannot be launched here when none of them is launchable', () => {
      const el = render(
        makeAssignment({presets: [...eligiblePresets(2), UNSUPPORTED_PRESET]})
      );

      expect(headerParts(query(el, 'individual-group-header'))).toEqual([
        'Run individually (1)',
        "Can't be launched from this dashboard",
      ]);
      expect(component.individualGroupHint).toBe(
        "Can't be launched from this dashboard"
      );
      expect(el.textContent).not.toContain('Update Satlab');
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
      expect(labelOf(runAllBtn(el))).toBe('Run 2 presets');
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
      expect(labelOf(runAllBtn(el))).toBe('Run 3 presets');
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
        expect(query(el, 'individual-group-header')).toBeNull();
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
