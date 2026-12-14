import {DOWN_ARROW, ENTER} from '@angular/cdk/keycodes';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {of, throwError} from 'rxjs';
import {PresetFirmwareSuggestionsService} from '../../services/preset-firmware-suggestions.service';
import {FirmwareAutocompleteFieldComponent} from './firmware-autocomplete-field.component';
import {
  FIRMWARE_FORMAT_ERROR,
  FIRMWARE_PREFIX_ERROR,
  MAX_RENDERED_FIRMWARE_OPTIONS,
} from './firmware-version-helpers';

describe('FirmwareAutocompleteFieldComponent', () => {
  let suggestionsSpy: jasmine.SpyObj<PresetFirmwareSuggestionsService>;

  function setup(
    inputs: Record<string, unknown> = {},
    configureSuggestions?: (
      spy: jasmine.SpyObj<PresetFirmwareSuggestionsService>
    ) => void
  ): {
    fixture: ComponentFixture<FirmwareAutocompleteFieldComponent>;
    el: HTMLElement;
  } {
    suggestionsSpy = jasmine.createSpyObj<PresetFirmwareSuggestionsService>(
      'PresetFirmwareSuggestionsService',
      ['listFirmwareMilestones', 'listFirmwareVersions']
    );
    suggestionsSpy.listFirmwareMilestones.and.returnValue(of([]));
    suggestionsSpy.listFirmwareVersions.and.returnValue(of([]));
    configureSuggestions?.(suggestionsSpy);

    TestBed.configureTestingModule({
      imports: [FirmwareAutocompleteFieldComponent, NoopAnimationsModule],
      providers: [
        {provide: PresetFirmwareSuggestionsService, useValue: suggestionsSpy},
      ],
    });

    const fixture = TestBed.createComponent(FirmwareAutocompleteFieldComponent);
    for (const [k, v] of Object.entries(inputs)) {
      fixture.componentRef.setInput(k, v);
    }
    fixture.detectChanges();
    return {
      fixture,
      el: fixture.nativeElement as HTMLElement,
    };
  }

  function query<T extends HTMLElement = HTMLElement>(
    el: HTMLElement,
    testId: string
  ): T | null {
    return el.querySelector<T>(`[data-testid="${testId}"]`);
  }

  function typeInto(
    fixture: ComponentFixture<FirmwareAutocompleteFieldComponent>,
    el: HTMLElement,
    value: string
  ): HTMLInputElement {
    const input = query<HTMLInputElement>(el, 'firmware-input')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    return input;
  }

  function openDropdown(
    fixture: ComponentFixture<FirmwareAutocompleteFieldComponent>,
    el: HTMLElement
  ): HTMLInputElement {
    const input = query<HTMLInputElement>(el, 'firmware-input')!;
    input.focus();
    input.dispatchEvent(new Event('focusin'));
    fixture.detectChanges();
    return input;
  }

  function panelOptions(input: HTMLInputElement): HTMLElement[] {
    const panelId = input.getAttribute('aria-controls');
    const panel = panelId ? document.getElementById(panelId) : null;
    return panel
      ? Array.from(
          panel.querySelectorAll<HTMLElement>(
            '[data-testid="firmware-suggestion-option"]'
          )
        )
      : [];
  }

  function dispatchKeydown(
    target: HTMLElement,
    key: string,
    keyCode: number
  ): KeyboardEvent {
    const evt = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(evt, 'keyCode', {value: keyCode});
    target.dispatchEvent(evt);
    return evt;
  }

  describe('hints and override cues', () => {
    it('shows checklist hint when untouched, D3 empty hint when cleared, and stable hint when unset', () => {
      const {fixture, el} = setup({
        value: '15217.400.0',
        checklistFirmware: '15217.400.0',
        board: 'brya',
        model: 'vell',
      });
      expect(query(el, 'firmware-hint')?.textContent?.trim()).toBe(
        'Checklist firmware 15217.400.0. Edit to use a different version.'
      );
      expect(query(el, 'firmware-override-cue')).toBeNull();

      fixture.componentRef.setInput('value', '');
      fixture.detectChanges();
      expect(query(el, 'firmware-hint')?.textContent?.trim()).toBe(
        'Blank uses the checklist firmware 15217.400.0.'
      );

      fixture.componentRef.setInput('checklistFirmware', '');
      fixture.detectChanges();
      expect(query(el, 'firmware-hint')?.textContent?.trim()).toBe(
        'Optional. Leave blank to use Satlab stable firmware.'
      );
    });

    it('shows override cue with Reset for both checklist-set and checklist-unset overrides', () => {
      const {fixture, el} = setup({
        value: '15217.500.0',
        checklistFirmware: '15217.400.0',
        board: 'brya',
        model: 'vell',
      });
      expect(query(el, 'firmware-override-cue')?.textContent).toContain(
        'Overrides checklist firmware 15217.400.0'
      );
      expect(query(el, 'firmware-reset-btn')).not.toBeNull();

      fixture.componentRef.setInput('checklistFirmware', '');
      fixture.detectChanges();
      expect(query(el, 'firmware-override-cue')?.textContent).toContain(
        'Overrides Satlab stable firmware'
      );
      expect(query(el, 'firmware-reset-btn')).not.toBeNull();
    });
  });

  describe('validation and Reset accessibility', () => {
    it('flags invalid Google_ prefix immediately when dirty via mat-error with ARIA and keeps Reset reachable', () => {
      const resetSpy = jasmine.createSpy('resetToChecklist');
      const valueSpy = jasmine.createSpy('valueChange');
      const {fixture, el} = setup({
        value: '15217.400.0',
        checklistFirmware: '15217.400.0',
        board: 'brya',
        model: 'vell',
      });
      fixture.componentInstance.resetToChecklist.subscribe(resetSpy);
      fixture.componentInstance.valueChange.subscribe(valueSpy);

      const input = typeInto(fixture, el, 'Google_Brya.15217.500.0');
      expect(valueSpy).toHaveBeenCalledWith('Google_Brya.15217.500.0');
      expect(input.getAttribute('aria-invalid')).toBe('true');

      const errEl = query(el, 'firmware-error');
      expect(errEl?.textContent).toContain(FIRMWARE_PREFIX_ERROR);
      // Reset button stays reachable inside mat-error when mat-hint is hidden.
      const resetBtn = query<HTMLButtonElement>(el, 'firmware-reset-btn');
      expect(resetBtn).not.toBeNull();
      expect(resetBtn!.getAttribute('aria-label')).toBe(
        'Reset firmware version'
      );
      resetBtn!.click();
      fixture.detectChanges();
      expect(resetSpy).toHaveBeenCalledTimes(1);
    });

    it('marks untouched invalid value touched on Enter so the error becomes visible', () => {
      const {fixture, el} = setup({
        value: 'not-valid',
        checklistFirmware: '',
        board: 'brya',
        model: 'vell',
      });
      expect(query(el, 'firmware-error')).toBeNull();

      const input = query<HTMLInputElement>(el, 'firmware-input')!;
      const enterOnInvalid = dispatchKeydown(input, 'Enter', ENTER);
      fixture.detectChanges();

      expect(enterOnInvalid.defaultPrevented).toBeTrue();
      expect(query(el, 'firmware-error')?.textContent).toContain(
        FIRMWARE_FORMAT_ERROR
      );
    });
  });

  describe('autocomplete picker and keyboard navigation', () => {
    it('caps rendered options, tags the checklist version (Assigned), and filters client-side', () => {
      const manyVersions = [
        '15217.400.0',
        ...Array.from({length: 60}, (_, i) => `15217.${500 + i}.0`),
      ];
      const {fixture, el} = setup(
        {
          value: '15217.400.0',
          checklistFirmware: '15217.400.0',
          board: 'brya',
          model: 'vell',
        },
        spy => {
          spy.listFirmwareMilestones.and.returnValue(of(['135', '134']));
          spy.listFirmwareVersions.and.returnValue(of(manyVersions));
        }
      );

      expect(
        query(el, 'firmware-suggestions-caption')?.textContent?.trim()
      ).toBe('Firmware builds on M135');

      const input = openDropdown(fixture, el);
      const options = panelOptions(input);
      expect(options.length).toBe(MAX_RENDERED_FIRMWARE_OPTIONS);
      expect(
        options[0].querySelector('[data-testid="firmware-assigned-tag"]')
          ?.textContent
      ).toContain('(Assigned)');

      typeInto(fixture, el, '555');
      expect(panelOptions(input).length).toBe(1);
      expect(suggestionsSpy.listFirmwareVersions).toHaveBeenCalledTimes(1);
    });

    it('selects a clicked option, emits valueChange once, shows override cue, and lists all options on reopen', () => {
      const valueSpy = jasmine.createSpy('valueChange');
      const {fixture, el} = setup(
        {
          value: '15217.400.0',
          checklistFirmware: '15217.400.0',
          board: 'brya',
          model: 'vell',
        },
        spy => {
          spy.listFirmwareMilestones.and.returnValue(of(['135']));
          spy.listFirmwareVersions.and.returnValue(
            of(['15217.505.0', '15217.500.0', '15217.400.0'])
          );
        }
      );
      fixture.componentInstance.valueChange.subscribe(valueSpy);

      const input = openDropdown(fixture, el);
      typeInto(fixture, el, '505');
      valueSpy.calls.reset();

      const filtered = panelOptions(input);
      expect(filtered.length).toBe(1);
      filtered[0].click();
      fixture.detectChanges();

      expect(valueSpy).toHaveBeenCalledOnceWith('15217.505.0');
      expect(input.value).toBe('15217.505.0');
      expect(query(el, 'firmware-override-cue')?.textContent).toContain(
        'Overrides checklist firmware 15217.400.0'
      );
      expect(query(el, 'firmware-error')).toBeNull();

      // Reopening lists all options again (filtering cleared after selection).
      openDropdown(fixture, el);
      expect(panelOptions(input).length).toBe(3);
    });

    it('picks the active option on partial filter + ArrowDown + Enter and prevents form submit', () => {
      const valueSpy = jasmine.createSpy('valueChange');
      const {fixture, el} = setup(
        {
          value: '',
          checklistFirmware: '',
          board: 'brya',
          model: 'vell',
        },
        spy => {
          spy.listFirmwareMilestones.and.returnValue(of(['135']));
          spy.listFirmwareVersions.and.returnValue(
            of(['15217.505.0', '15217.500.0'])
          );
        }
      );
      fixture.componentInstance.valueChange.subscribe(valueSpy);

      const input = openDropdown(fixture, el);
      typeInto(fixture, el, '505');
      valueSpy.calls.reset();
      expect(panelOptions(input).length).toBe(1);

      dispatchKeydown(input, 'ArrowDown', DOWN_ARROW);
      fixture.detectChanges();
      const enterEvt = dispatchKeydown(input, 'Enter', ENTER);
      fixture.detectChanges();

      expect(enterEvt.defaultPrevented).toBeTrue();
      expect(valueSpy).toHaveBeenCalledOnceWith('15217.505.0');
      expect(input.value).toBe('15217.505.0');
    });

    it('closes an open panel without active option on Enter and keeps panel closed on focusInputQuietly()', () => {
      const {fixture, el} = setup(
        {
          value: '',
          checklistFirmware: '',
          board: 'brya',
          model: 'vell',
        },
        spy => {
          spy.listFirmwareMilestones.and.returnValue(of(['135']));
          spy.listFirmwareVersions.and.returnValue(of(['15217.500.0']));
        }
      );

      const input = openDropdown(fixture, el);
      expect(panelOptions(input).length).toBe(1);

      const enterWhileOpen = dispatchKeydown(input, 'Enter', ENTER);
      fixture.detectChanges();
      expect(enterWhileOpen.defaultPrevented).toBeTrue();
      expect(panelOptions(input).length).toBe(0);

      openDropdown(fixture, el);
      fixture.componentInstance.focusInputQuietly();
      fixture.detectChanges();
      expect(document.activeElement).toBe(input);
      expect(panelOptions(input).length).toBe(0);
    });
  });

  describe('milestone picker and fallback captions', () => {
    it('switches milestones via mat-select without mutating user input or emitting valueChange', () => {
      const valueSpy = jasmine.createSpy('valueChange');
      const {fixture, el} = setup(
        {
          value: '15217.400.0',
          checklistFirmware: '15217.400.0',
          board: 'brya',
          model: 'vell',
        },
        spy => {
          spy.listFirmwareMilestones.and.returnValue(of(['135', '134']));
          spy.listFirmwareVersions.and.callFake((_b, _m, milestone) =>
            of(milestone === '135' ? ['15217.500.0'] : ['15216.100.0'])
          );
        }
      );
      fixture.componentInstance.valueChange.subscribe(valueSpy);

      const input = typeInto(fixture, el, '15217.999.0');
      valueSpy.calls.reset();

      query<HTMLButtonElement>(el, 'toggle-milestone-picker-btn')!.click();
      fixture.detectChanges();
      expect(query(el, 'milestone-picker')).not.toBeNull();

      // Open the mat-select dropdown and click M134.
      const selectTrigger = query(
        el,
        'milestone-select'
      )!.querySelector<HTMLElement>('.mat-mdc-select-trigger')!;
      selectTrigger.click();
      fixture.detectChanges();

      const milestoneOptions = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-testid="milestone-option"]'
        )
      );
      expect(milestoneOptions.map(o => o.textContent?.trim())).toEqual([
        'M135',
        'M134',
      ]);
      milestoneOptions[1].click();
      fixture.detectChanges();

      expect(
        query(el, 'firmware-suggestions-caption')?.textContent?.trim()
      ).toBe('Firmware builds on M134');
      expect(input.value).toBe('15217.999.0');
      expect(valueSpy).not.toHaveBeenCalled();
    });

    it('distinguishes empty active milestone from no milestones at all (Asia bucket)', () => {
      const noMilestones = setup(
        {value: '', checklistFirmware: '', board: 'brya', model: 'vell'},
        spy => {
          spy.listFirmwareMilestones.and.returnValue(of([]));
        }
      );
      expect(
        query(
          noMilestones.el,
          'firmware-suggestions-caption'
        )?.textContent?.trim()
      ).toBe('No recent firmware found. Enter a version above.');
      expect(query(noMilestones.el, 'toggle-milestone-picker-btn')).toBeNull();

      TestBed.resetTestingModule();
      const emptyMilestone = setup(
        {value: '', checklistFirmware: '', board: 'brya', model: 'vell'},
        spy => {
          spy.listFirmwareMilestones.and.returnValue(of(['135', '134']));
          spy.listFirmwareVersions.and.returnValue(of([]));
        }
      );
      expect(
        query(
          emptyMilestone.el,
          'firmware-suggestions-caption'
        )?.textContent?.trim()
      ).toBe('No firmware builds on M135. Enter a version above.');
      expect(
        query(emptyMilestone.el, 'toggle-milestone-picker-btn')
      ).not.toBeNull();
    });

    it('shows error caption with Retry button and focuses the input on Retry', () => {
      let calls = 0;
      const {fixture, el} = setup(
        {value: '', checklistFirmware: '', board: 'brya', model: 'vell'},
        spy => {
          spy.listFirmwareMilestones.and.callFake(() => {
            calls++;
            return calls === 1
              ? throwError(() => new Error('unavailable'))
              : of(['135']);
          });
          spy.listFirmwareVersions.and.returnValue(of(['15217.500.0']));
        }
      );
      expect(query(el, 'firmware-suggestions-caption')?.textContent).toContain(
        "Couldn't load firmware suggestions. Enter a version above."
      );

      query<HTMLButtonElement>(el, 'firmware-retry-btn')!.click();
      fixture.detectChanges();
      expect(
        query(el, 'firmware-suggestions-caption')?.textContent?.trim()
      ).toBe('Firmware builds on M135');
      expect(document.activeElement).toBe(query(el, 'firmware-input'));
    });
  });
});
