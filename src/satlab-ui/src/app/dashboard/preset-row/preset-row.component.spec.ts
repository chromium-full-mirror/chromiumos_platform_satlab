import {ComponentFixture, TestBed} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {IAssignmentView, IPresetView, PresetTab} from '../../models/presets';
import {PresetRowComponent} from './preset-row.component';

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

  it('renders title, zero-noise metadata, exception cue, and emits runPreset on click', () => {
    const preset = makePreset({singleDut: true, testBuild: 'REQUIRED'});
    const el = render(makeAssignment(), preset);

    expect(el.textContent).toContain('CTS Core');
    expect(el.textContent).toContain('v2');
    expect(query(el, 'preset-type-chip')?.textContent?.trim()).toBe('Suite');
    expect(el.textContent).not.toContain('Unsupported');
    expect(el.textContent).not.toContain('Sign-off');
    expect(query(el, 'optional-indicator')).toBeNull();
    expect(query(el, 'single-dut-indicator')?.textContent).toContain('1 DUT');
    expect(query(el, 'test-build-required-chip')?.textContent).toContain(
      'Test build required'
    );
    expect(query(el, 'overridden-indicator')?.textContent).toContain(
      'Overridden'
    );
    expect(el.textContent).toContain('Runs core CTS suite');
    expect(query(el, 'non-launchable-reason')).toBeNull();

    const emitted = collectEmits();
    const runBtn = query(el, 'run-preset-btn') as HTMLButtonElement | null;
    expect(runBtn?.disabled).toBeFalse();
    runBtn?.click();
    expect(emitted).toEqual([preset]);
  });

  describe('tab labels and type chip', () => {
    const cases: ReadonlyArray<[PresetTab, string]> = [
      ['SUITE', 'Suite'],
      ['TEST', 'Test'],
      ['TESTPLAN', 'Testplan'],
      ['AVL', 'AVL'],
      ['LABQUAL', 'LabQual'],
    ];

    for (const [tab, label] of cases) {
      it(`renders "${label}" type chip for ${tab} tab`, () => {
        const el = render(makeAssignment(), makePreset({tab}));

        expect(component.tabLabel).toBe(label);
        expect(component.hasKnownTab).toBeTrue();
        expect(query(el, 'preset-type-chip')?.textContent?.trim()).toBe(label);
      });
    }

    it('explains an UNKNOWN tab with a calm neutral note instead of chips', () => {
      const el = render(
        makeAssignment({state: 'ACTIVE'}),
        makePreset({launchable: false, tab: 'UNKNOWN'})
      );

      expect(component.tabLabel).toBe('Unsupported');
      expect(component.hasKnownTab).toBeFalse();
      expect(query(el, 'preset-type-chip')).toBeNull();
      expect(query(el, 'non-launchable-reason')?.textContent).toContain(
        'Preset runner or OS type is not supported by this Satlab version'
      );
      expect(
        query(el, 'non-launchable-reason')?.querySelector('mat-icon')?.className
      ).toContain('reason-icon');
      expect(el.querySelector('.type-chip-unsupported')).toBeNull();
    });

    it('hides the type chip for an UNKNOWN tab the server marks launchable', () => {
      const el = render(
        makeAssignment({state: 'ACTIVE'}),
        makePreset({launchable: true, tab: 'UNKNOWN'})
      );

      expect(component.canLaunch).toBeTrue();
      expect(component.showRowDisabledReason).toBeFalse();
      expect(query(el, 'preset-type-chip')).toBeNull();
      expect(query(el, 'non-launchable-reason')).toBeNull();
    });

    it('falls back to "Unsupported" label for tabs missing from the label map', () => {
      render(
        makeAssignment(),
        makePreset({tab: 'FUTURE_TAB' as unknown as PresetTab})
      );

      expect(component.tabLabel).toBe('Unsupported');
      expect(component.hasKnownTab).toBeTrue();
    });
  });

  describe('canLaunch', () => {
    it('is true for launchable presets on ACTIVE assignments', () => {
      render(makeAssignment({state: 'ACTIVE'}), makePreset());
      expect(component.canLaunch).toBeTrue();
      expect(component.disabledReason).toBe('');
    });

    it('is true for launchable presets on COMPLETED assignments', () => {
      render(makeAssignment({state: 'COMPLETED'}), makePreset());
      expect(component.canLaunch).toBeTrue();
      expect(component.showRowDisabledReason).toBeFalse();
    });

    it('is false for UPCOMING assignments even when preset is launchable', () => {
      render(makeAssignment({state: 'UPCOMING'}), makePreset());
      expect(component.canLaunch).toBeFalse();
      expect(component.isUpcoming).toBeTrue();
      expect(component.showRowDisabledReason).toBeFalse();
      expect(component.disabledReason).toBe(
        'Upcoming checklist cannot be launched until it becomes active.'
      );
    });

    it('is false for unknown "PAUSED" state even when preset is launchable', () => {
      const el = render(
        makeAssignment({state: 'PAUSED'}),
        makePreset({launchable: true})
      );

      expect(component.canLaunch).toBeFalse();
      expect(component.isUpcoming).toBeFalse();
      expect(component.showRowDisabledReason).toBeTrue();
      expect(component.disabledReason).toBe(
        'Assignment state "PAUSED" is not launchable.'
      );
      const runBtn = query(el, 'run-preset-btn') as HTMLButtonElement | null;
      expect(runBtn?.disabled).toBeTrue();
      expect(query(el, 'non-launchable-reason')?.textContent).toContain(
        'Assignment state "PAUSED" is not launchable.'
      );
    });

    it('is false for empty state even when preset is launchable', () => {
      const el = render(
        makeAssignment({state: ''}),
        makePreset({launchable: true})
      );

      expect(component.canLaunch).toBeFalse();
      expect(component.disabledReason).toBe(
        'Assignment state "UNKNOWN" is not launchable.'
      );
      const runBtn = query(el, 'run-preset-btn') as HTMLButtonElement | null;
      expect(runBtn?.disabled).toBeTrue();
    });

    it('is false when preset is not launchable on an ACTIVE assignment', () => {
      render(makeAssignment(), makePreset({launchable: false}));
      expect(component.canLaunch).toBeFalse();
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
      const runBtn = query(el, 'run-preset-btn') as HTMLButtonElement;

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

    it('makes the tooltip wrapper focusable (tabindex="0") only while disabled', () => {
      const el = render(makeAssignment(), makePreset({launchable: false}));
      const wrapper = query(el, 'run-preset-tooltip');

      expect(wrapper).not.toBeNull();
      expect(wrapper?.getAttribute('tabindex')).toBe('0');
    });

    it('omits the tabindex attribute on the tooltip wrapper when launchable', () => {
      const el = render(makeAssignment(), makePreset({launchable: true}));
      const wrapper = query(el, 'run-preset-tooltip');

      expect(wrapper).not.toBeNull();
      expect(wrapper?.hasAttribute('tabindex')).toBeFalse();
    });
  });

  describe('metadata chips', () => {
    it('shows Optional indicator only when signoffRequired is false', () => {
      const el = render(
        makeAssignment(),
        makePreset({testBuild: 'OPTIONAL', signoffRequired: false})
      );

      expect(query(el, 'test-build-required-chip')).toBeNull();
      expect(query(el, 'optional-indicator')?.textContent?.trim()).toBe(
        'Optional'
      );
    });

    it('hides overridden and single-DUT indicators when flags are false', () => {
      const el = render(
        makeAssignment(),
        makePreset({overridden: false, singleDut: false, testBuild: 'NONE'})
      );

      expect(query(el, 'overridden-indicator')).toBeNull();
      expect(query(el, 'single-dut-indicator')).toBeNull();
      expect(query(el, 'test-build-required-chip')).toBeNull();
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

  it('hides Run button without repeating row-level notice on UPCOMING checklists', () => {
    const el = render(
      makeAssignment({state: 'UPCOMING'}),
      makePreset({launchable: false, tab: 'LABQUAL'})
    );

    expect(query(el, 'run-preset-btn')).toBeNull();
    expect(query(el, 'run-preset-tooltip')).toBeNull();
    expect(query(el, 'preset-type-chip')?.textContent?.trim()).toBe('LabQual');
    expect(query(el, 'non-launchable-reason')).toBeNull();
  });

  it('keeps the runner type chip and a neutral note when a known-tab preset is not launchable', () => {
    const el = render(
      makeAssignment({state: 'ACTIVE'}),
      makePreset({launchable: false, tab: 'SUITE'})
    );

    expect(query(el, 'preset-type-chip')?.textContent?.trim()).toBe('Suite');
    expect(el.querySelector('.type-chip-unsupported')).toBeNull();
    expect(query(el, 'non-launchable-reason')?.textContent).toContain(
      'Unsupported on this Satlab version'
    );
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
      expect(title.htmlFor).toBe(checkboxInput(el)!.id);
      title.click();
      fixture.detectChanges();

      expect(toggles).toBe(1);
      expect(runs).toEqual([]);
    });

    it('renders the title as a span without a checkbox label when none is shown', () => {
      const el = renderWithSelection({});
      const title = query(el, 'preset-title');

      expect(title?.tagName).toBe('SPAN');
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
