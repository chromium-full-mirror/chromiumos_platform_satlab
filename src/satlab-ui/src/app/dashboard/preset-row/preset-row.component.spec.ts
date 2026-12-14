import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MatTooltip} from '@angular/material/tooltip';
import {By} from '@angular/platform-browser';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {IAssignmentView, IPresetView, PresetTab} from '../../models/presets';
import {PresetRowComponent} from './preset-row.component';

const NOT_ACTIVE_YET_REASON = "This checklist isn't active yet.";
const UNKNOWN_STATE_REASON = "This checklist can't be launched right now.";
const NOT_LAUNCHABLE_REASON =
  "Can't be launched from this dashboard. Contact your Google support " +
  'team if you need to run it.';

function makeAssignment(
  overrides: Partial<IAssignmentView> = {}
): IAssignmentView {
  return {
    assignmentId: 'assign-1',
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

function makePreset(overrides: Partial<IPresetView> = {}): IPresetView {
  return {
    presetId: 'preset-cts',
    presetVersion: 2,
    displayName: 'CTS Core',
    description: 'Runs core CTS suite',
    signoffRequired: true,
    overridden: true,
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

describe('PresetRowComponent', () => {
  let fixture: ComponentFixture<PresetRowComponent>;
  let component: PresetRowComponent;

  /** Creates a fresh fixture (OnPush) with the given inputs and renders it. */
  function render(
    assignment: IAssignmentView,
    preset: IPresetView
  ): HTMLElement {
    fixture = TestBed.createComponent(PresetRowComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('assignment', assignment);
    fixture.componentRef.setInput('preset', preset);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function query(el: HTMLElement, testId: string): HTMLElement | null {
    return el.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  function runButton(el: HTMLElement): HTMLButtonElement | null {
    return query(el, 'run-preset-btn') as HTMLButtonElement | null;
  }

  /** The tooltip directive on the element with `testId`, or null if none. */
  function tooltipOf(testId: string): MatTooltip | null {
    const debugEl = fixture.debugElement.query(
      By.css(`[data-testid="${testId}"]`)
    );
    return debugEl?.injector.get(MatTooltip, null) ?? null;
  }

  /** Text of the visible reason next to a row that cannot be launched. */
  function rowReason(el: HTMLElement): string | undefined {
    return query(el, 'non-launchable-reason')
      ?.querySelector('span')
      ?.textContent?.trim();
  }

  /** Trimmed texts of every chip in the row, in DOM order. */
  function chipTexts(el: HTMLElement): string[] {
    return Array.from(el.querySelectorAll('.type-chip')).map(
      chip => chip.textContent?.trim() ?? ''
    );
  }

  function collectEmits(): IPresetView[] {
    const emitted: IPresetView[] = [];
    component.runPreset.subscribe(p => emitted.push(p));
    return emitted;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PresetRowComponent, NoopAnimationsModule],
    }).compileComponents();
  });

  it('renders title, description and row signals without version, type or override noise, and emits runPreset on click', () => {
    const preset = makePreset({
      presetVersion: 7,
      overridden: true,
      singleDut: true,
      testBuild: 'REQUIRED',
    });
    const el = render(makeAssignment(), preset);

    expect(query(el, 'preset-title')?.textContent?.trim()).toBe('CTS Core');
    expect(el.querySelector('.preset-desc')?.textContent?.trim()).toBe(
      'Runs core CTS suite'
    );
    expect(chipTexts(el)).toEqual(['1 DUT', 'Test build required']);
    expect(el.textContent).not.toContain('v7');
    expect(el.textContent).not.toMatch(/\bv\d/);
    expect(el.textContent).not.toContain('Suite');
    expect(el.textContent).not.toContain('Overridden');
    expect(el.textContent).not.toContain('Unsupported');
    expect(el.textContent).not.toContain('Sign-off');
    expect(el.textContent).not.toMatch(/unlock/i);
    expect(query(el, 'preset-type-chip')).toBeNull();
    expect(query(el, 'overridden-indicator')).toBeNull();
    expect(query(el, 'optional-indicator')).toBeNull();
    expect(query(el, 'non-launchable-reason')).toBeNull();

    const emitted = collectEmits();
    expect(runButton(el)?.disabled).toBeFalse();
    runButton(el)?.click();
    expect(emitted).toEqual([preset]);
  });

  describe('type chip', () => {
    const hiddenTabs: readonly PresetTab[] = [
      'SUITE',
      'TEST',
      'TESTPLAN',
      'AVL',
      'UNKNOWN',
      'FUTURE_TAB' as unknown as PresetTab,
    ];

    for (const tab of hiddenTabs) {
      it(`renders no type chip for the ${tab} tab`, () => {
        const el = render(makeAssignment(), makePreset({tab}));

        expect(component.isLabqual).toBeFalse();
        expect(query(el, 'preset-type-chip')).toBeNull();
        expect(chipTexts(el)).toEqual([]);
        expect(el.textContent).not.toMatch(
          /Suite|\bTest\b|Testplan|AVL|Unsupported/
        );
        expect(query(el, 'preset-title')?.textContent?.trim()).toBe('CTS Core');
      });
    }

    it('renders the neutral "LabQual" chip only for the LABQUAL tab', () => {
      const el = render(makeAssignment(), makePreset({tab: 'LABQUAL'}));

      const chip = query(el, 'preset-type-chip');
      expect(component.isLabqual).toBeTrue();
      expect(chip?.textContent?.trim()).toBe('LabQual');
      expect(chip?.classList.contains('type-chip')).toBeTrue();
      expect(chip?.classList.contains('type-chip-warn')).toBeFalse();
      expect(tooltipOf('preset-type-chip')).toBeNull();
      expect(chipTexts(el)).toEqual(['LabQual']);
    });

    it('keeps the LabQual chip on a LabQual preset that is not launchable', () => {
      const el = render(
        makeAssignment(),
        makePreset({tab: 'LABQUAL', launchable: false})
      );

      expect(query(el, 'preset-type-chip')?.textContent?.trim()).toBe(
        'LabQual'
      );
      expect(rowReason(el)).toBe(NOT_LAUNCHABLE_REASON);
    });
  });

  describe('canLaunch and disabled reason', () => {
    it('is true for launchable presets on ACTIVE assignments', () => {
      const el = render(makeAssignment({state: 'ACTIVE'}), makePreset());

      expect(component.canLaunch).toBeTrue();
      expect(component.disabledReason).toBe('');
      expect(query(el, 'non-launchable-reason')).toBeNull();
      expect(runButton(el)?.disabled).toBeFalse();
    });

    it('is true for launchable presets on COMPLETED assignments', () => {
      const el = render(makeAssignment({state: 'COMPLETED'}), makePreset());

      expect(component.canLaunch).toBeTrue();
      expect(component.disabledReason).toBe('');
      expect(query(el, 'non-launchable-reason')).toBeNull();
      expect(runButton(el)?.disabled).toBeFalse();
    });

    it('is true for an UNKNOWN tab the server marks launchable', () => {
      const el = render(
        makeAssignment({state: 'ACTIVE'}),
        makePreset({launchable: true, tab: 'UNKNOWN'})
      );

      expect(component.canLaunch).toBeTrue();
      expect(query(el, 'non-launchable-reason')).toBeNull();
      expect(runButton(el)?.disabled).toBeFalse();
    });

    it('keeps a disabled Run button with the "not active yet" reason on UPCOMING checklists', () => {
      const el = render(
        makeAssignment({state: 'UPCOMING'}),
        makePreset({launchable: true})
      );

      expect(component.canLaunch).toBeFalse();
      expect(component.disabledReason).toBe(NOT_ACTIVE_YET_REASON);
      expect(rowReason(el)).toBe(NOT_ACTIVE_YET_REASON);
      expect(runButton(el)?.disabled).toBeTrue();
      expect(tooltipOf('run-preset-tooltip')?.message).toBe(
        NOT_ACTIVE_YET_REASON
      );
      expect(el.textContent).not.toMatch(/unlock/i);
      expect(el.textContent).not.toContain('Upcoming');
    });

    it('uses the "not active yet" reason for a non-launchable preset on an UPCOMING checklist', () => {
      const el = render(
        makeAssignment({state: 'UPCOMING'}),
        makePreset({launchable: false, tab: 'LABQUAL'})
      );

      expect(rowReason(el)).toBe(NOT_ACTIVE_YET_REASON);
      expect(runButton(el)?.disabled).toBeTrue();
      expect(query(el, 'preset-type-chip')?.textContent?.trim()).toBe(
        'LabQual'
      );
    });

    for (const state of ['PAUSED', '', 'toString']) {
      it(`is false for unknown state "${state}" without printing the raw state`, () => {
        const el = render(
          makeAssignment({state}),
          makePreset({launchable: true})
        );

        expect(component.canLaunch).toBeFalse();
        expect(component.disabledReason).toBe(UNKNOWN_STATE_REASON);
        expect(rowReason(el)).toBe(UNKNOWN_STATE_REASON);
        expect(runButton(el)?.disabled).toBeTrue();
        expect(tooltipOf('run-preset-tooltip')?.message).toBe(
          UNKNOWN_STATE_REASON
        );
        expect(el.textContent).not.toContain('PAUSED');
        expect(el.textContent).not.toContain('UNKNOWN');
      });
    }

    for (const tab of ['SUITE', 'UNKNOWN'] as const) {
      it(`explains a non-launchable ${tab} preset on an ACTIVE checklist with the generic reason`, () => {
        const el = render(
          makeAssignment({state: 'ACTIVE'}),
          makePreset({launchable: false, tab})
        );

        expect(component.canLaunch).toBeFalse();
        expect(component.disabledReason).toBe(NOT_LAUNCHABLE_REASON);
        expect(rowReason(el)).toBe(NOT_LAUNCHABLE_REASON);
        expect(
          query(el, 'non-launchable-reason')?.querySelector('mat-icon')
            ?.className
        ).toContain('reason-icon');
        expect(runButton(el)?.disabled).toBeTrue();
        expect(rowReason(el)).toBe(
          "Can't be launched from this dashboard. Contact your Google " +
            'support team if you need to run it.'
        );
        expect(el.textContent).not.toContain('support contact');
        expect(el.textContent).not.toContain('Update Satlab');
        expect(el.textContent).not.toContain('Unsupported');
        expect(el.querySelector('.type-chip-unsupported')).toBeNull();
      });
    }

    it('uses the generic reason for a non-launchable preset on a COMPLETED checklist', () => {
      const el = render(
        makeAssignment({state: 'COMPLETED'}),
        makePreset({launchable: false})
      );

      expect(rowReason(el)).toBe(NOT_LAUNCHABLE_REASON);
      expect(runButton(el)?.disabled).toBeTrue();
    });
  });

  describe('run action', () => {
    it('does not emit when onRunClick() is called directly on a non-launchable preset', () => {
      render(makeAssignment(), makePreset({launchable: false}));
      const emitted = collectEmits();

      component.onRunClick();

      expect(emitted).toEqual([]);
    });

    it('does not emit when the disabled Run button is clicked via the DOM', () => {
      const el = render(makeAssignment(), makePreset({launchable: false}));
      const emitted = collectEmits();
      const runBtn = runButton(el)!;

      expect(runBtn.disabled).toBeTrue();
      runBtn.click();
      runBtn.dispatchEvent(new MouseEvent('click', {bubbles: true}));

      expect(emitted).toEqual([]);
    });

    it('does not emit for launchable preset on an unknown assignment state', () => {
      render(makeAssignment({state: 'PAUSED'}), makePreset());
      const emitted = collectEmits();

      component.onRunClick();

      expect(emitted).toEqual([]);
    });

    it('emits the preset when onRunClick() is called on a launchable preset', () => {
      const preset = makePreset();
      render(makeAssignment({state: 'COMPLETED'}), preset);
      const emitted = collectEmits();

      component.onRunClick();

      expect(emitted).toEqual([preset]);
    });

    it('labels the button "Run" in every state', () => {
      for (const launchable of [true, false]) {
        const el = render(makeAssignment(), makePreset({launchable}));
        const button = runButton(el)?.cloneNode(true) as HTMLButtonElement;
        button.querySelectorAll('mat-icon').forEach(icon => icon.remove());

        expect(button.textContent?.trim())
          .withContext(`launchable=${launchable}`)
          .toBe('Run');
      }
    });

    it('makes the tooltip wrapper focusable and explains the reason only while disabled', () => {
      const el = render(makeAssignment(), makePreset({launchable: false}));
      const wrapper = query(el, 'run-preset-tooltip');

      expect(wrapper).not.toBeNull();
      expect(wrapper?.getAttribute('tabindex')).toBe('0');
      expect(tooltipOf('run-preset-tooltip')?.disabled).toBeFalse();
      expect(tooltipOf('run-preset-tooltip')?.message).toBe(
        NOT_LAUNCHABLE_REASON
      );
    });

    it('omits the tabindex attribute and disables the tooltip when launchable', () => {
      const el = render(makeAssignment(), makePreset({launchable: true}));
      const wrapper = query(el, 'run-preset-tooltip');

      expect(wrapper).not.toBeNull();
      expect(wrapper?.hasAttribute('tabindex')).toBeFalse();
      expect(tooltipOf('run-preset-tooltip')?.disabled).toBeTrue();
      expect(tooltipOf('run-preset-tooltip')?.message).toBe('');
    });
  });

  describe('metadata chips', () => {
    const chipCases: ReadonlyArray<{
      testId: string;
      overrides: Partial<IPresetView>;
      text: string;
      tooltip: string;
    }> = [
      {
        testId: 'optional-indicator',
        overrides: {signoffRequired: false},
        text: 'Optional',
        tooltip: 'Not required for sign-off',
      },
      {
        testId: 'single-dut-indicator',
        overrides: {singleDut: true},
        text: '1 DUT',
        tooltip: 'Runs on a single selected DUT',
      },
      {
        testId: 'test-build-required-chip',
        overrides: {testBuild: 'REQUIRED'},
        text: 'Test build required',
        tooltip: 'Requires a test build ID when launching',
      },
    ];

    for (const {testId, overrides, text, tooltip} of chipCases) {
      it(`renders the neutral "${text}" chip with its tooltip`, () => {
        const el = render(makeAssignment(), makePreset(overrides));

        const chip = query(el, testId);
        expect(chip?.textContent?.trim()).toBe(text);
        expect(chip?.classList.contains('type-chip')).toBeTrue();
        expect(chip?.classList.contains('type-chip-warn')).toBeFalse();
        expect(el.querySelector('.type-chip-warn')).toBeNull();
        expect(tooltipOf(testId)?.message).toBe(tooltip);
        expect(tooltipOf(testId)?.disabled).toBeFalse();
        expect(chipTexts(el)).toEqual([text]);
      });
    }

    it('renders every chip together in a fixed order', () => {
      const el = render(
        makeAssignment(),
        makePreset({
          tab: 'LABQUAL',
          signoffRequired: false,
          singleDut: true,
          testBuild: 'REQUIRED',
        })
      );

      expect(chipTexts(el)).toEqual([
        'LabQual',
        'Optional',
        '1 DUT',
        'Test build required',
      ]);
    });

    it('renders no chips for a required multi-DUT preset with an optional or no test build', () => {
      for (const testBuild of ['OPTIONAL', 'NONE'] as const) {
        const el = render(
          makeAssignment(),
          makePreset({
            overridden: true,
            signoffRequired: true,
            singleDut: false,
            testBuild,
          })
        );

        expect(chipTexts(el)).withContext(testBuild).toEqual([]);
        expect(el.textContent)
          .withContext(testBuild)
          .not.toContain('Overridden');
        expect(el.textContent).withContext(testBuild).not.toContain('Optional');
        expect(el.textContent).withContext(testBuild).not.toContain('1 DUT');
        expect(el.textContent)
          .withContext(testBuild)
          .not.toContain('Test build required');
        expect(query(el, 'optional-indicator')).toBeNull();
        expect(query(el, 'single-dut-indicator')).toBeNull();
        expect(query(el, 'test-build-required-chip')).toBeNull();
        expect(query(el, 'overridden-indicator')).toBeNull();
      }
    });

    it('renders description paragraph only when present', () => {
      let el = render(makeAssignment(), makePreset({description: 'Hello'}));
      expect(el.querySelector('.preset-desc')?.textContent?.trim()).toBe(
        'Hello'
      );

      el = render(makeAssignment(), makePreset({description: ''}));
      expect(el.querySelector('.preset-desc')).toBeNull();
    });
  });

  describe('checkbox', () => {
    function renderWithSelection(
      inputs: {showCheckbox?: boolean; selected?: boolean},
      preset: IPresetView = makePreset()
    ): HTMLElement {
      fixture = TestBed.createComponent(PresetRowComponent);
      component = fixture.componentInstance;
      fixture.componentRef.setInput('assignment', makeAssignment());
      fixture.componentRef.setInput('preset', preset);
      for (const [name, value] of Object.entries(inputs)) {
        fixture.componentRef.setInput(name, value);
      }
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    function checkboxInput(el: HTMLElement): HTMLInputElement | null {
      return el.querySelector<HTMLInputElement>(
        '[data-testid="preset-select-checkbox"] input[type="checkbox"]'
      );
    }

    function row(el: HTMLElement): HTMLElement {
      return el.querySelector<HTMLElement>('.preset-row')!;
    }

    it('defaults to a flush-left row without checkbox', () => {
      const el = render(makeAssignment(), makePreset());

      expect(component.showCheckbox).toBeFalse();
      expect(component.selected).toBeFalse();
      expect(query(el, 'preset-select-checkbox')).toBeNull();
      expect(row(el).firstElementChild?.tagName).not.toBe('MAT-CHECKBOX');
    });

    it('renders no checkbox for a selected row without showCheckbox', () => {
      const el = renderWithSelection({selected: true});

      expect(query(el, 'preset-select-checkbox')).toBeNull();
    });

    it('renders a labelled unchecked checkbox', () => {
      const el = renderWithSelection({showCheckbox: true});

      const input = checkboxInput(el);
      expect(input).not.toBeNull();
      expect(input?.checked).toBeFalse();
      expect(input?.getAttribute('aria-label')).toBe('Select CTS Core');
    });

    it('checks the checkbox without tinting the row when selected', () => {
      const el = renderWithSelection({showCheckbox: true, selected: true});

      expect(checkboxInput(el)?.checked).toBeTrue();
      expect(getComputedStyle(row(el)).backgroundColor).toBe(
        'rgba(0, 0, 0, 0)'
      );
    });

    it('emits toggleSelect (not runPreset) when the checkbox is clicked', () => {
      const el = renderWithSelection({showCheckbox: true});
      let toggles = 0;
      component.toggleSelect.subscribe(() => toggles++);
      const runs = collectEmits();

      checkboxInput(el)?.click();
      fixture.detectChanges();

      expect(toggles).toBe(1);
      expect(runs).toEqual([]);
    });

    it('toggles the checkbox once when the title is clicked', () => {
      const el = renderWithSelection({showCheckbox: true});
      let toggles = 0;
      component.toggleSelect.subscribe(() => toggles++);
      const runs = collectEmits();
      const title = query(el, 'preset-title') as HTMLLabelElement;

      expect(title.tagName).toBe('LABEL');
      expect(title.textContent?.trim()).toBe('CTS Core');
      expect(title.htmlFor).toBe(checkboxInput(el)!.id);
      title.click();
      fixture.detectChanges();

      expect(toggles).toBe(1);
      expect(runs).toEqual([]);
    });

    it('renders the title and row signals without version, type or override noise next to the checkbox', () => {
      const el = renderWithSelection(
        {showCheckbox: true, selected: true},
        makePreset({
          presetVersion: 7,
          overridden: true,
          singleDut: true,
          testBuild: 'REQUIRED',
        })
      );
      const title = query(el, 'preset-title');

      expect(title?.tagName).toBe('LABEL');
      expect(title?.textContent?.trim()).toBe('CTS Core');
      expect(el.querySelectorAll('[data-testid="preset-title"]').length).toBe(
        1
      );
      expect(el.querySelector('.preset-desc')?.textContent?.trim()).toBe(
        'Runs core CTS suite'
      );
      expect(chipTexts(el)).toEqual(['1 DUT', 'Test build required']);
      expect(el.textContent).not.toContain('v7');
      expect(el.textContent).not.toMatch(/\bv\d/);
      expect(el.textContent).not.toContain('Suite');
      expect(el.textContent).not.toContain('Overridden');
      expect(el.textContent).not.toContain('Unsupported');
      expect(el.textContent).not.toMatch(/unlock/i);
    });

    it('renders the title as a span without a checkbox label when none is shown', () => {
      const el = renderWithSelection({});
      const title = query(el, 'preset-title');

      expect(title?.tagName).toBe('SPAN');
      expect(title?.textContent?.trim()).toBe('CTS Core');
      expect(title?.hasAttribute('for')).toBeFalse();
    });

    it('emits toggleSelect when onToggleSelect is called directly', () => {
      renderWithSelection({showCheckbox: true});
      let toggles = 0;
      component.toggleSelect.subscribe(() => toggles++);

      component.onToggleSelect();

      expect(toggles).toBe(1);
    });
  });
});
