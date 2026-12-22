import {DestroyRef} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {
  MatAutocompleteSelectedEvent,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {of, Subject, throwError} from 'rxjs';
import {IPresetView} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {
  collectUniqueOsTargets,
  computeBranchOptions,
  computeBranchToggleLabel,
  computeNoBranchCaption,
  createBuildLoadContext,
  extractTargetProduct,
  filterBuildSuggestions,
  INITIAL_SUGGESTION_STATE,
  resolveBranchLookupTargets,
  resolvePresetBuildTargets,
  resolveTestBranchProducts,
  trimText,
} from './build-autocomplete-helpers';
import {BuildSuggestionsController} from './build-suggestions-controller';
import {BuildAutocompleteFieldComponent} from './build-autocomplete-field.component';

function makePreset(overrides: Partial<IPresetView> = {}): IPresetView {
  return {
    presetId: 'p-1',
    presetVersion: 1,
    displayName: 'CTS',
    description: '',
    signoffRequired: true,
    overridden: false,
    launchable: true,
    tab: 'SUITE',
    singleDut: false,
    testBuild: 'OPTIONAL',
    customizable: true,
    requiresOsBuild: true,
    osTarget: 'brya-trunk_staging-userdebug',
    testBranch: '',
    testTarget: '',
    firmwareVersion: '',
    ...overrides,
  };
}

interface IFieldInternals {
  onOptionSelected(event: MatAutocompleteSelectedEvent): void;
  onBranchSelected(branch: string): void;
  onEnterKey(event: Event, trigger: MatAutocompleteTrigger): void;
  toggleBranchPicker(): void;
}

describe('BuildAutocompleteFieldComponent', () => {
  let suggestionsSpy: jasmine.SpyObj<PresetBuildSuggestionsService>;

  function setup(
    inputs: Record<string, unknown> = {},
    configureSuggestions?: (
      spy: jasmine.SpyObj<PresetBuildSuggestionsService>
    ) => void
  ): {
    fixture: ComponentFixture<BuildAutocompleteFieldComponent>;
    el: HTMLElement;
    internals: IFieldInternals;
  } {
    suggestionsSpy = jasmine.createSpyObj<PresetBuildSuggestionsService>(
      'PresetBuildSuggestionsService',
      ['getAndroidBuildBranch', 'listBranches', 'listBuilds']
    );
    suggestionsSpy.getAndroidBuildBranch.and.returnValue(of(''));
    suggestionsSpy.listBranches.and.returnValue(of([]));
    suggestionsSpy.listBuilds.and.returnValue(of([]));
    configureSuggestions?.(suggestionsSpy);

    TestBed.configureTestingModule({
      imports: [BuildAutocompleteFieldComponent, NoopAnimationsModule],
      providers: [
        {provide: PresetBuildSuggestionsService, useValue: suggestionsSpy},
      ],
    });

    const fixture = TestBed.createComponent(BuildAutocompleteFieldComponent);
    fixture.componentRef.setInput('label', 'OS build');
    fixture.componentRef.setInput('inputTestId', 'os-build-input');
    for (const [k, v] of Object.entries(inputs)) {
      fixture.componentRef.setInput(k, v);
    }
    fixture.detectChanges();
    return {
      fixture,
      el: fixture.nativeElement as HTMLElement,
      internals: fixture.componentInstance as unknown as IFieldInternals,
    };
  }

  function query<T extends HTMLElement = HTMLElement>(
    el: HTMLElement,
    testId: string
  ): T | null {
    return el.querySelector<T>(`[data-testid="${testId}"]`);
  }

  function panelOptions(input: HTMLInputElement): HTMLElement[] {
    const panelId = input.getAttribute('aria-controls');
    const panel = panelId ? document.getElementById(panelId) : null;
    return panel
      ? Array.from(
          panel.querySelectorAll<HTMLElement>(
            '[data-testid="build-suggestion-option"]'
          )
        )
      : [];
  }

  function openDropdown(
    fixture: ComponentFixture<BuildAutocompleteFieldComponent>,
    el: HTMLElement
  ): HTMLInputElement {
    const input = query<HTMLInputElement>(el, 'os-build-input')!;
    input.focus();
    input.dispatchEvent(new Event('focusin'));
    fixture.detectChanges();
    return input;
  }

  describe('pure helpers', () => {
    it('trims nullable text and extracts Android target product prefixes', () => {
      expect(trimText('  abc  ')).toBe('abc');
      expect(trimText(null)).toBe('');
      expect(trimText(undefined)).toBe('');
      expect(extractTargetProduct('brya-trunk_staging-userdebug')).toBe('brya');
      expect(extractTargetProduct('test_suites_x86_64')).toBe(
        'test_suites_x86_64'
      );
      expect(extractTargetProduct('-leading')).toBe('-leading');
    });

    it('filters suggestions smartly with case-sensitive cycleBuild equality and showAll override', () => {
      const builds = ['15200220', '15200215', '15200100', 'P99887766'];
      expect(filterBuildSuggestions(builds, '', '15200215')).toEqual(builds);
      expect(
        filterBuildSuggestions(builds, '  15200215  ', '15200215')
      ).toEqual(builds);
      expect(filterBuildSuggestions(builds, 'P99887766', 'P99887766')).toEqual(
        builds
      );
      // Lowercase 'p99887766' is an override vs 'P99887766', so substring-filter applies.
      expect(filterBuildSuggestions(builds, 'p99887766', 'P99887766')).toEqual([
        'P99887766',
      ]);
      expect(filterBuildSuggestions(builds, '220', '15200215')).toEqual([
        '15200220',
      ]);
      expect(filterBuildSuggestions(builds, 'no-match', '15200215')).toEqual(
        []
      );
      expect(
        filterBuildSuggestions(builds, 'no-match', '15200215', true)
      ).toEqual(builds);
    });

    it('collects unique sorted OS targets from OS-provisioning presets', () => {
      const presets = [
        makePreset({requiresOsBuild: true, osTarget: 'brya-b-userdebug'}),
        makePreset({requiresOsBuild: true, osTarget: ' brya-a-userdebug '}),
        makePreset({requiresOsBuild: true, osTarget: 'brya-b-userdebug'}),
        makePreset({
          requiresOsBuild: false,
          osTarget: 'ignored-skip-provision',
        }),
        makePreset({requiresOsBuild: true, osTarget: ''}),
      ];
      expect(collectUniqueOsTargets(presets)).toEqual([
        'brya-a-userdebug',
        'brya-b-userdebug',
      ]);
    });

    it('resolves OS and test build targets including branch-browse products without testBranch', () => {
      expect(
        resolvePresetBuildTargets(
          makePreset({
            osTarget: ' brya-trunk ',
            testBranch: ' git_main-cts ',
            testTarget: ' test_suites_x86_64 ',
          })
        )
      ).toEqual({
        osTargets: ['brya-trunk'],
        testBranch: 'git_main-cts',
        testTargets: ['test_suites_x86_64'],
        testBranchProducts: [],
      });
      expect(
        resolvePresetBuildTargets(
          makePreset({
            osTarget: '',
            testBranch: '',
            testTarget: 'test_suites_x86_64-trunk_staging',
          })
        )
      ).toEqual({
        osTargets: [],
        testBranch: '',
        testTargets: ['test_suites_x86_64-trunk_staging'],
        testBranchProducts: ['aosp_x86_64', 'test_suites_x86_64'],
      });
      expect(
        resolveTestBranchProducts('desktop_test_suites_x86_64-trunk_staging')
      ).toEqual(['aosp_x86_64_desktop']);
      expect(resolveTestBranchProducts('desktop_test_suites_arm64')).toEqual([
        'aosp_arm64_desktop',
      ]);
      expect(resolveTestBranchProducts('test_suites_x86_64-cp2a')).toEqual([
        'aosp_x86_64',
        'test_suites_x86_64',
      ]);
      expect(resolveTestBranchProducts('test_suites_arm64-cp2a')).toEqual([
        'aosp_arm64_plus_armv7',
        'aosp_arm64',
        'test_suites_arm64',
      ]);
      expect(resolveTestBranchProducts('custom_suite-trunk')).toEqual([
        'custom_suite',
      ]);
      expect(resolveTestBranchProducts('   ')).toEqual([]);
      expect(
        resolvePresetBuildTargets(
          makePreset({osTarget: '', testBranch: 'git_main-cts', testTarget: ''})
        )
      ).toEqual({
        osTargets: [],
        testBranch: 'git_main-cts',
        testTargets: [],
        testBranchProducts: [],
      });
    });

    it('builds injective load contexts reflecting model, flags, and delimiter safety', () => {
      const base = {
        board: 'brya',
        model: 'vell',
        targets: ['t1'],
        branchLookupTargets: [] as readonly string[],
        fixedBranch: '',
        cycleBuild: '123',
        allowBranchSwitch: true,
        autoOpenBranchPicker: true,
      };
      expect(createBuildLoadContext({...base, board: ''}, '').key).toBe('');

      const fixed = createBuildLoadContext(
        {...base, fixedBranch: 'git_main-cts'},
        'ignored-user-branch'
      );
      expect(fixed.allowBranchSwitch).toBeFalse();
      expect(fixed.autoOpenBranchPicker).toBeFalse();
      expect(fixed.userBranch).toBe('');

      // Distinct model (even with explicit branchLookupTargets), branchLookupTargets, flags, and delimiters yield distinct keys.
      expect(
        createBuildLoadContext(
          {...base, model: 'vell', branchLookupTargets: ['test_suites_x86_64']},
          ''
        ).key
      ).not.toBe(
        createBuildLoadContext(
          {
            ...base,
            model: 'taniks',
            branchLookupTargets: ['test_suites_x86_64'],
          },
          ''
        ).key
      );
      expect(
        createBuildLoadContext(
          {...base, branchLookupTargets: ['test_suites_x86_64']},
          ''
        ).key
      ).not.toBe(
        createBuildLoadContext(
          {...base, branchLookupTargets: ['test_suites_arm64']},
          ''
        ).key
      );
      expect(
        createBuildLoadContext(
          {...base, autoOpenBranchPicker: false, allowBranchSwitch: true},
          ''
        ).key
      ).not.toBe(
        createBuildLoadContext(
          {...base, autoOpenBranchPicker: false, allowBranchSwitch: false},
          ''
        ).key
      );
      expect(createBuildLoadContext(base, '').key).not.toBe(
        createBuildLoadContext({...base, autoOpenBranchPicker: false}, '').key
      );
      expect(
        createBuildLoadContext({...base, targets: ['a,b']}, '').key
      ).not.toBe(
        createBuildLoadContext({...base, targets: ['a', 'b']}, '').key
      );
      expect(
        createBuildLoadContext(
          {...base, fixedBranch: 'a|b', cycleBuild: 'c'},
          ''
        ).key
      ).not.toBe(
        createBuildLoadContext(
          {...base, fixedBranch: 'a', cycleBuild: 'b|c'},
          ''
        ).key
      );
      expect(
        resolveBranchLookupTargets(['test_suites_x86_64'], 'vell', 'brya')
      ).toEqual(['test_suites_x86_64']);
      expect(resolveBranchLookupTargets([], 'vell', 'brya')).toEqual([
        'brya',
        'vell',
      ]);
    });

    it('computes branch options, toggle labels, and fallback captions', () => {
      expect(
        computeBranchOptions({
          ...INITIAL_SUGGESTION_STATE,
          activeBranch: 'arsp-27Q1',
          branches: ['arsp-main'],
        })
      ).toEqual(['arsp-27Q1', 'arsp-main']);
      expect(
        computeBranchOptions({
          ...INITIAL_SUGGESTION_STATE,
          activeBranch: 'arsp-main',
          branches: ['arsp-main', 'git_main'],
        })
      ).toEqual(['arsp-main', 'git_main']);

      expect(
        computeBranchToggleLabel({
          ...INITIAL_SUGGESTION_STATE,
          branchPickerOpen: true,
        })
      ).toBe('Hide branch');
      expect(
        computeBranchToggleLabel({
          ...INITIAL_SUGGESTION_STATE,
          activeBranch: 'arsp-main',
        })
      ).toBe('Change branch');
      expect(computeBranchToggleLabel(INITIAL_SUGGESTION_STATE)).toBe(
        'Browse builds by branch'
      );

      expect(
        computeNoBranchCaption({
          ...INITIAL_SUGGESTION_STATE,
          branchResolveFailed: true,
          canSwitchBranch: true,
        })
      ).toBe(
        "Couldn't load build suggestions. Browse by branch or enter a build ID."
      );
      expect(
        computeNoBranchCaption({
          ...INITIAL_SUGGESTION_STATE,
          branchResolveFailed: true,
          canSwitchBranch: false,
        })
      ).toBe("Couldn't load build suggestions. Enter a build ID above.");
      expect(
        computeNoBranchCaption({
          ...INITIAL_SUGGESTION_STATE,
          branchResolveFailed: false,
          canSwitchBranch: true,
        })
      ).toBe('Browse builds by branch or enter a build ID.');
      expect(
        computeNoBranchCaption({
          ...INITIAL_SUGGESTION_STATE,
          branchResolveFailed: false,
          canSwitchBranch: false,
        })
      ).toBe('Enter a build ID above.');
    });
  });

  it('acts as a plain input with zero RPC calls when targets are empty and normalizes undefined value', () => {
    const {fixture, el} = setup({
      board: 'brya',
      model: 'vell',
      targets: [],
      value: undefined as unknown as string,
      defaultHint: 'Enter build ID.',
      hintTestId: 'os-build-hint',
    });

    const input = query<HTMLInputElement>(el, 'os-build-input')!;
    expect(input.value).toBe('');
    expect(suggestionsSpy.getAndroidBuildBranch).not.toHaveBeenCalled();
    expect(suggestionsSpy.listBranches).not.toHaveBeenCalled();
    expect(suggestionsSpy.listBuilds).not.toHaveBeenCalled();
    expect(query(el, 'build-suggestions-meta')).toBeNull();
    expect(query(el, 'branch-picker')).toBeNull();
    expect(query(el, 'os-build-hint')?.textContent).toContain(
      'Enter build ID.'
    );

    const emitted: string[] = [];
    fixture.componentInstance.valueChange.subscribe(v => emitted.push(v));
    input.value = '15209999';
    input.dispatchEvent(new Event('input'));
    expect(emitted).toEqual(['15209999']);

    fixture.componentInstance.focusInput();
    expect(document.activeElement).toBe(input);
  });

  it('resolves cycle branch, renders (cycle) tag, filters smartly, and guards Enter while panel is open', () => {
    const {fixture, el, internals} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['brya-trunk_staging-userdebug'],
        cycleBuild: '15200215',
        value: '15200215',
      },
      spy => {
        spy.getAndroidBuildBranch.and.returnValue(
          of('arsp-27Q1-desktop-release')
        );
        spy.listBuilds.and.returnValue(
          of(['15200220', '15200215', '15200100'])
        );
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
    expect(suggestionsSpy.listBranches).not.toHaveBeenCalled();
    const caption = query(el, 'build-suggestions-caption')!;
    expect(caption.getAttribute('aria-live')).toBe('polite');
    expect(caption.textContent).toContain(
      'Recent builds on arsp-27Q1-desktop-release'
    );
    const toggleBtn = query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!;
    expect(toggleBtn.textContent?.trim()).toBe('Change branch');
    expect(toggleBtn.getAttribute('aria-controls')).toBeNull();

    // Open dropdown by focusing prefilled input: all 3 builds appear.
    const input = openDropdown(fixture, el);
    const opts = panelOptions(input);
    expect(opts.length).toBe(3);
    expect(opts[1].textContent).toContain('15200215');
    expect(opts[1].textContent).toContain('(Assigned)');
    expect(opts[0].textContent).not.toContain('(Assigned)');
    expect(opts[1].textContent).not.toContain('cycle');

    // Typing a different substring filters case-insensitively.
    const emitted: string[] = [];
    fixture.componentInstance.valueChange.subscribe(v => emitted.push(v));
    input.value = '220';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(panelOptions(input).length).toBe(1);
    expect(panelOptions(input)[0].textContent).toContain('15200220');

    // Enter with panel open and no active option prevents submit & closes panel.
    const closePanel = jasmine.createSpy('closePanel');
    const enterNoActive = new KeyboardEvent('keydown', {
      key: 'Enter',
      cancelable: true,
    });
    internals.onEnterKey(enterNoActive, {
      panelOpen: true,
      activeOption: null,
      closePanel,
    } as unknown as MatAutocompleteTrigger);
    expect(enterNoActive.defaultPrevented).toBeTrue();
    expect(closePanel).toHaveBeenCalledTimes(1);

    // Enter with active option or closed panel does not preventDefault here.
    const enterWithActive = new KeyboardEvent('keydown', {
      key: 'Enter',
      cancelable: true,
    });
    internals.onEnterKey(enterWithActive, {
      panelOpen: true,
      activeOption: {value: '15200220'},
      closePanel,
    } as unknown as MatAutocompleteTrigger);
    expect(enterWithActive.defaultPrevented).toBeFalse();
    const enterClosed = new KeyboardEvent('keydown', {
      key: 'Enter',
      cancelable: true,
    });
    internals.onEnterKey(enterClosed, {
      panelOpen: false,
      activeOption: null,
      closePanel,
    } as unknown as MatAutocompleteTrigger);
    expect(enterClosed.defaultPrevented).toBeFalse();

    // Selecting an option resets filtering so all 3 options show when reopened.
    internals.onOptionSelected({
      option: {value: '15200220'},
    } as MatAutocompleteSelectedEvent);
    fixture.detectChanges();
    expect(emitted).toEqual(['220', '15200220']);
    expect(panelOptions(input).length).toBe(3);

    // Programmatic reset via ngOnChanges clears isFiltering before a later non-cycle programmatic value (kills UI-NEW-16).
    input.value = '220';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(panelOptions(input).length).toBe(1);
    fixture.componentRef.setInput('value', '');
    fixture.detectChanges();
    fixture.componentRef.setInput('value', '15200220');
    fixture.detectChanges();
    expect(panelOptions(openDropdown(fixture, el)).length).toBe(3);
  });

  it('lazy-loads branches, shows all new-branch builds after override, wires aria-controls, and caches open/hide', () => {
    const {fixture, el, internals} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['brya-target'],
        cycleBuild: '15200215',
        value: '15200215',
      },
      spy => {
        spy.getAndroidBuildBranch.and.returnValue(of('arsp-27Q1'));
        spy.listBranches.and.returnValue(
          of(['arsp-main', 'arsp-kernel-long-branch'])
        );
        spy.listBuilds.and.callFake((_board, branch) =>
          of(
            branch === 'arsp-main'
              ? ['16000002', '16000001']
              : ['15200248', '15200215']
          )
        );
      }
    );

    // Override value via typing, then switch branches -> dropdown shows all new-branch builds.
    const input = openDropdown(fixture, el);
    input.value = '15200248';
    input.dispatchEvent(new Event('input'));
    fixture.componentRef.setInput('value', '15200248');
    fixture.detectChanges();
    expect(panelOptions(input).length).toBe(1);

    const toggleBtn = query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!;
    toggleBtn.click();
    fixture.detectChanges();
    expect(suggestionsSpy.listBranches).toHaveBeenCalledOnceWith([
      'brya',
      'vell',
    ]);
    const picker = query(el, 'branch-picker')!;
    expect(picker.id).toMatch(/^branch-picker-\d+$/);
    expect(toggleBtn.getAttribute('aria-controls')).toBe(picker.id);
    expect(toggleBtn.textContent?.trim()).toBe('Hide branch');

    // Empty or same branch selection is a no-op.
    internals.onBranchSelected('');
    internals.onBranchSelected('arsp-27Q1');
    expect(suggestionsSpy.listBuilds).toHaveBeenCalledTimes(1);

    // Switching branch resets filter so both '16000002' and '16000001' appear despite input='15200248'.
    internals.onBranchSelected('arsp-main');
    fixture.detectChanges();
    expect(suggestionsSpy.listBuilds).toHaveBeenCalledWith(
      'brya',
      'arsp-main',
      ['brya-target']
    );
    expect(panelOptions(openDropdown(fixture, el)).length).toBe(2);

    // Hide and reopen reuses loaded branches without a duplicate RPC.
    toggleBtn.click();
    fixture.detectChanges();
    expect(query(el, 'branch-picker')).toBeNull();
    expect(toggleBtn.getAttribute('aria-controls')).toBeNull();
    toggleBtn.click();
    fixture.detectChanges();
    expect(suggestionsSpy.listBranches).toHaveBeenCalledTimes(1);
  });

  it('reuses resolved cycle branch across target toggles and falls back once to untargeted lookup', () => {
    const {fixture, el} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['brya-user'],
        cycleBuild: '15200215',
        value: '15200215',
      },
      spy => {
        spy.getAndroidBuildBranch.and.callFake((_id, target) =>
          target === 'brya-user'
            ? throwError(() => ({code: 5, message: 'not found'}))
            : of('arsp-27Q1')
        );
        spy.listBuilds.and.returnValue(of(['15200215']));
      }
    );

    // Targeted lookup failed -> fell back once to untargeted lookup and succeeded.
    expect(suggestionsSpy.getAndroidBuildBranch.calls.allArgs()).toEqual([
      ['15200215', 'brya-user'],
      ['15200215', ''],
    ]);
    expect(query(el, 'build-suggestions-caption')?.textContent).toContain(
      'Recent builds on arsp-27Q1'
    );

    // Toggling targets while cycleBuild is unchanged reuses resolved branch without re-calling getAndroidBuildBranch.
    fixture.componentRef.setInput('targets', ['brya-user', 'brya-userdebug']);
    fixture.detectChanges();
    expect(suggestionsSpy.getAndroidBuildBranch).toHaveBeenCalledTimes(2);
    expect(suggestionsSpy.listBuilds).toHaveBeenCalledWith(
      'brya',
      'arsp-27Q1',
      ['brya-user', 'brya-userdebug']
    );
  });

  it('handles empty cycleBuild, autoOpenBranchPicker=false, failed resolution, recovery auto-collapse, and Retry', () => {
    const {fixture, el} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['brya-target'],
        cycleBuild: '',
        autoOpenBranchPicker: false,
      },
      spy => {
        spy.listBranches.and.returnValue(of(['arsp-main']));
        spy.listBuilds.and.returnValue(of([]));
      }
    );

    // With autoOpenBranchPicker=false, picker stays compact and listBranches is lazy.
    expect(suggestionsSpy.listBranches).not.toHaveBeenCalled();
    expect(query(el, 'branch-picker')).toBeNull();

    // Turning autoOpenBranchPicker=true opens picker automatically.
    fixture.componentRef.setInput('autoOpenBranchPicker', true);
    fixture.detectChanges();
    expect(suggestionsSpy.listBranches).toHaveBeenCalledOnceWith([
      'brya',
      'vell',
    ]);
    expect(query(el, 'branch-picker')).not.toBeNull();

    // Failed cycle resolution auto-opens picker; subsequent successful resolve auto-collapses it.
    suggestionsSpy.getAndroidBuildBranch.and.returnValue(of('   '));
    fixture.componentRef.setInput('cycleBuild', '15200215');
    fixture.detectChanges();
    expect(query(el, 'build-suggestions-caption')?.textContent?.trim()).toBe(
      "Couldn't load build suggestions. Browse by branch or enter a build ID."
    );
    expect(query(el, 'branch-picker')).not.toBeNull();

    suggestionsSpy.getAndroidBuildBranch.and.returnValue(of('arsp-recovered'));
    suggestionsSpy.listBuilds.and.returnValue(
      throwError(() => new Error('transient'))
    );
    fixture.componentRef.setInput('cycleBuild', '15200216');
    fixture.detectChanges();
    expect(query(el, 'branch-picker')).toBeNull();
    expect(query(el, 'build-suggestions-caption')?.textContent).toContain(
      "Couldn't load builds on arsp-recovered"
    );
    expect(
      query(el, 'build-suggestions-caption')?.textContent?.replace(/\s+/g, ' ')
    ).toContain('Enter a build ID above.');

    // Retry button focuses build input (U9), retries listBuilds on active branch, and recovers.
    suggestionsSpy.listBuilds.and.returnValue(of(['15200216']));
    const retryBtn = query<HTMLButtonElement>(el, 'retry-builds-btn')!;
    retryBtn.focus();
    retryBtn.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(query(el, 'os-build-input'));
    expect(query(el, 'build-suggestions-caption')?.textContent).toContain(
      'Recent builds on arsp-recovered'
    );
    expect(query(el, 'retry-builds-btn')).toBeNull();

    // With allowBranchSwitch=false, fallback caption omits "Browse by branch".
    suggestionsSpy.getAndroidBuildBranch.and.returnValue(of(''));
    fixture.componentRef.setInput('allowBranchSwitch', false);
    fixture.componentRef.setInput('cycleBuild', '15200217');
    fixture.detectChanges();
    expect(query(el, 'build-suggestions-caption')?.textContent?.trim()).toBe(
      "Couldn't load build suggestions. Enter a build ID above."
    );
  });

  it('supports fixedBranch mode without branch switcher and branchLookupTargets override', () => {
    const {fixture, el} = setup(
      {
        label: 'Test build',
        board: 'brya',
        model: 'vell',
        targets: ['test_suites_x86_64'],
        fixedBranch: 'git_main-cts',
        allowBranchSwitch: false,
      },
      spy => {
        spy.listBuilds.and.returnValue(of(['99887766', '99887755']));
      }
    );

    expect(suggestionsSpy.getAndroidBuildBranch).not.toHaveBeenCalled();
    expect(suggestionsSpy.listBranches).not.toHaveBeenCalled();
    expect(suggestionsSpy.listBuilds).toHaveBeenCalledWith(
      'brya',
      'git_main-cts',
      ['test_suites_x86_64']
    );
    expect(query(el, 'build-suggestions-caption')?.textContent).toContain(
      'Recent builds on git_main-cts'
    );
    expect(query(el, 'toggle-branch-picker-btn')).toBeNull();

    // Clearing fixedBranch with explicit branchLookupTargets queries those targets instead of [model, board].
    suggestionsSpy.listBranches.and.returnValue(of(['git_main-xts']));
    fixture.componentRef.setInput('fixedBranch', '');
    fixture.componentRef.setInput('allowBranchSwitch', true);
    fixture.componentRef.setInput('branchLookupTargets', [
      'test_suites_x86_64',
    ]);
    fixture.detectChanges();
    expect(suggestionsSpy.listBranches).toHaveBeenCalledOnceWith([
      'test_suites_x86_64',
    ]);
  });

  it('cancels in-flight branch/build RPCs on switchMap, reset (!ctx.key), device change, and destroy', () => {
    const firstBuilds$ = new Subject<string[]>();
    const secondBuilds$ = new Subject<string[]>();
    const firstBranches$ = new Subject<string[]>();
    const secondBranches$ = new Subject<string[]>();
    let buildCalls = 0;
    let branchListCalls = 0;

    const {fixture, el, internals} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['target-a', 'target-b'],
        cycleBuild: '15200215',
      },
      spy => {
        spy.getAndroidBuildBranch.and.returnValue(of('arsp-27Q1'));
        spy.listBuilds.and.callFake(() => {
          buildCalls++;
          return buildCalls === 1
            ? firstBuilds$.asObservable()
            : secondBuilds$.asObservable();
        });
        spy.listBranches.and.callFake(() => {
          branchListCalls++;
          return branchListCalls === 1
            ? firstBranches$.asObservable()
            : secondBranches$.asObservable();
        });
      }
    );

    // Open branch picker (firstBranches$ in flight), then change model -> cancels firstBranches$ via device reset.
    query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!.click();
    fixture.detectChanges();
    expect(firstBranches$.observed).toBeTrue();

    fixture.componentRef.setInput('model', 'kano');
    fixture.detectChanges();
    expect(firstBranches$.observed).toBeFalse();
    expect(query(el, 'branch-picker')).toBeNull();

    // Open picker again (secondBranches$ in flight), then empty targets (!ctx.key) -> cancels secondBranches$ & builds.
    query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!.click();
    fixture.detectChanges();
    expect(secondBranches$.observed).toBeTrue();

    fixture.componentRef.setInput('targets', []);
    fixture.detectChanges();
    expect(secondBranches$.observed).toBeFalse();
    expect(query(el, 'build-suggestions-meta')).toBeNull();

    // Re-enabling after !ctx.key clears userSelectedBranch and branchesLoadedKey (kills UI-M39).
    suggestionsSpy.getAndroidBuildBranch.calls.reset();
    suggestionsSpy.listBranches.calls.reset();
    suggestionsSpy.listBranches.and.returnValue(of(['arsp-alt', 'arsp-27Q1']));
    suggestionsSpy.listBuilds.and.returnValue(of([]));
    fixture.componentRef.setInput('targets', ['target-a']);
    fixture.detectChanges();
    internals.onBranchSelected('arsp-alt');
    fixture.detectChanges();
    query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!.click();
    fixture.detectChanges();
    expect(suggestionsSpy.listBranches).toHaveBeenCalledTimes(1);

    fixture.componentRef.setInput('targets', []);
    fixture.detectChanges();
    suggestionsSpy.getAndroidBuildBranch.calls.reset();
    fixture.componentRef.setInput('targets', ['target-a']);
    fixture.detectChanges();
    expect(suggestionsSpy.getAndroidBuildBranch).toHaveBeenCalledTimes(1);
    query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!.click();
    fixture.detectChanges();
    expect(suggestionsSpy.listBranches).toHaveBeenCalledTimes(2);
    expect(query(el, 'build-suggestions-caption')?.textContent).toContain(
      'No recent builds found on arsp-27Q1'
    );
    expect(
      query(el, 'build-suggestions-caption')?.textContent?.replace(/\s+/g, ' ')
    ).toContain('Enter a build ID above.');
    expect(el.textContent).not.toContain('Type a');

    // Pending branch list cancelled by switchMap on second open after error (kills UI-M33).
    const pendingB1$ = new Subject<string[]>();
    const pendingB2$ = new Subject<string[]>();
    let bSeq = 0;
    suggestionsSpy.listBranches.and.callFake(() =>
      ++bSeq === 1 ? pendingB1$.asObservable() : pendingB2$.asObservable()
    );
    fixture.componentRef.setInput('board', 'nissa');
    fixture.detectChanges();
    query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!.click();
    fixture.detectChanges();
    expect(pendingB1$.observed).toBeTrue();
    // Hide and reopen while still pending triggers switchMap cancelling pendingB1$.
    query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!.click();
    fixture.detectChanges();
    query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!.click();
    fixture.detectChanges();
    expect(pendingB1$.observed).toBeFalse();
    expect(pendingB2$.observed).toBeTrue();

    // Branch list error renders aria-live polite hint; empty list renders empty hint.
    pendingB2$.error(new Error('rpc err'));
    fixture.detectChanges();
    expect(query(el, 'branch-error-hint')?.getAttribute('aria-live')).toBe(
      'polite'
    );
  });

  it('unsubscribes in-flight context and branch-list observables on destroy (kills UI-M34 and UI-M35)', () => {
    const pendingResolve$ = new Subject<string>();
    const pendingBranches$ = new Subject<string[]>();
    const {fixture, el} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['brya-target'],
        cycleBuild: '15200215',
      },
      spy => {
        spy.getAndroidBuildBranch.and.returnValue(
          pendingResolve$.asObservable()
        );
        spy.listBranches.and.returnValue(pendingBranches$.asObservable());
      }
    );

    query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!.click();
    fixture.detectChanges();
    expect(pendingResolve$.observed).toBeTrue();
    expect(pendingBranches$.observed).toBeTrue();

    fixture.destroy();
    expect(pendingResolve$.observed).toBeFalse();
    expect(pendingBranches$.observed).toBeFalse();
  });

  it('says it is loading recent builds, without cycle wording, while the branch of the assigned build resolves', () => {
    const pendingResolve$ = new Subject<string>();
    const {fixture, el} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['brya-target'],
        cycleBuild: '15200215',
      },
      spy => {
        spy.getAndroidBuildBranch.and.returnValue(
          pendingResolve$.asObservable()
        );
      }
    );

    const caption = query(el, 'build-suggestions-caption')!;
    expect(caption.textContent?.trim()).toBe('Loading recent builds...');

    pendingResolve$.next('git_main');
    pendingResolve$.complete();
    fixture.detectChanges();
    expect(caption.textContent).not.toContain('Loading recent builds...');
    expect(caption.textContent).toContain('git_main');
  });

  it('emits resetToCycle without ml-1 and renders neutral empty-branch hint', () => {
    const {fixture, el} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['brya-target'],
        cycleBuild: ' 15200215 ',
        value: '15200999',
        overridden: true,
        overrideCueTestId: 'os-build-override-cue',
        resetBtnTestId: 'os-build-reset-btn',
      },
      spy => {
        spy.getAndroidBuildBranch.and.returnValue(of(''));
        spy.listBranches.and.returnValue(of([]));
      }
    );
    let resetCount = 0;
    fixture.componentInstance.resetToCycle.subscribe(() => resetCount++);
    expect(query(el, 'os-build-override-cue')?.textContent).toContain(
      'Overrides assigned build 15200215'
    );
    const resetBtn = query<HTMLButtonElement>(el, 'os-build-reset-btn')!;
    expect(resetBtn.classList.contains('ml-1')).toBeFalse();
    resetBtn.click();
    expect(resetCount).toBe(1);
    const emptyHint = query(el, 'branch-empty-hint')!;
    expect(emptyHint.getAttribute('aria-live')).toBe('polite');
    expect(emptyHint.textContent?.trim()).toBe(
      'No branches found. Enter a build ID manually.'
    );
  });

  it('keeps auto-opened branch picker mounted and focused on selection and respects user dismissal', () => {
    const {fixture, el, internals} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['brya-user', 'brya-userdebug'],
        cycleBuild: '',
        autoOpenBranchPicker: true,
      },
      spy => {
        spy.listBranches.and.returnValue(of(['arsp-main', 'git_main']));
        spy.listBuilds.and.returnValue(of(['16000001']));
      }
    );

    const selectEl = query<HTMLElement>(el, 'branch-select')!;
    selectEl.focus();
    internals.onBranchSelected('arsp-main');
    fixture.detectChanges();
    expect(query(el, 'branch-picker')).not.toBeNull();
    expect(document.activeElement).toBe(selectEl);

    // Dismissing via Hide branch is respected across target toggles until manual reopen or device change.
    query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!.click();
    fixture.detectChanges();
    expect(query(el, 'branch-picker')).toBeNull();

    // Clear user selection via device reset, auto-open, then hide and toggle targets.
    fixture.componentRef.setInput('board', 'nissa');
    fixture.detectChanges();
    expect(query(el, 'branch-picker')).not.toBeNull();
    query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!.click();
    fixture.detectChanges();
    fixture.componentRef.setInput('targets', ['brya-user']);
    fixture.detectChanges();
    expect(query(el, 'branch-picker')).toBeNull();

    // Failed cycle resolve also respects prior Hide branch dismissal.
    suggestionsSpy.getAndroidBuildBranch.and.returnValue(of(''));
    fixture.componentRef.setInput('cycleBuild', '15200215');
    fixture.detectChanges();
    expect(query(el, 'branch-picker')).toBeNull();
  });

  it('preserves user-opened picker across pending resolve, failure, and target toggle; caps multi-target lookup to one RPC', () => {
    const pendingResolve$ = new Subject<string>();
    const pendingBranches$ = new Subject<string[]>();
    const {fixture, el} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['brya-user', 'brya-userdebug'],
        cycleBuild: '15200215',
      },
      spy => {
        spy.getAndroidBuildBranch.and.returnValue(
          pendingResolve$.asObservable()
        );
        spy.listBranches.and.returnValue(pendingBranches$.asObservable());
        spy.listBuilds.and.returnValue(of(['15200215']));
      }
    );

    // User opens picker while both getAndroidBuildBranch and listBranches are pending.
    query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!.click();
    fixture.detectChanges();
    expect(pendingBranches$.observed).toBeTrue();

    // Multi-target failed resolve fires only once (kills UI-NEW-32) and does not cancel/clobber user-opened picker.
    pendingResolve$.error(new Error('not found'));
    fixture.detectChanges();
    expect(suggestionsSpy.getAndroidBuildBranch).toHaveBeenCalledOnceWith(
      '15200215',
      ''
    );
    expect(pendingBranches$.observed).toBeTrue();
    expect(suggestionsSpy.listBranches).toHaveBeenCalledTimes(1);

    // Subsequent cycle resolve keeps user-opened picker open (kills UI-NEW-31 & covers !pickerOpenedByUser false path).
    const secondResolve$ = new Subject<string>();
    suggestionsSpy.getAndroidBuildBranch.and.returnValue(
      secondResolve$.asObservable()
    );
    fixture.componentRef.setInput('cycleBuild', '15200216');
    fixture.detectChanges();
    secondResolve$.next('arsp-27Q1');
    secondResolve$.complete();
    fixture.detectChanges();
    expect(query(el, 'branch-picker')).not.toBeNull();

    // Toggling targets reusing cached resolvedCycleBranch also keeps user-opened picker open.
    fixture.componentRef.setInput('targets', ['brya-user']);
    fixture.detectChanges();
    expect(query(el, 'branch-picker')).not.toBeNull();

    // Clearing cycleBuild and restoring it clears resolvedCycle* and re-queries getAndroidBuildBranch (kills UI-NEW-27).
    suggestionsSpy.getAndroidBuildBranch.calls.reset();
    suggestionsSpy.getAndroidBuildBranch.and.returnValue(of('arsp-fresh'));
    fixture.componentRef.setInput('cycleBuild', '');
    fixture.detectChanges();
    fixture.componentRef.setInput('cycleBuild', '15200216');
    fixture.detectChanges();
    expect(suggestionsSpy.getAndroidBuildBranch).toHaveBeenCalledOnceWith(
      '15200216',
      'brya-user'
    );
  });

  it('clears stale branches at start of loadBranchList when controller reloads directly (kills UI-NEW-26)', () => {
    const first$ = new Subject<string[]>();
    const second$ = new Subject<string[]>();
    let seq = 0;
    const svc = jasmine.createSpyObj<PresetBuildSuggestionsService>(
      'PresetBuildSuggestionsService',
      ['getAndroidBuildBranch', 'listBranches', 'listBuilds']
    );
    svc.listBranches.and.callFake(() =>
      ++seq === 1 ? first$.asObservable() : second$.asObservable()
    );
    const destroyRef = {
      onDestroy: () => () => undefined,
    } as unknown as DestroyRef;
    const ctrl = new BuildSuggestionsController(svc, destroyRef);
    const inputs = {
      board: 'brya',
      model: 'vell',
      targets: ['brya-user'],
      branchLookupTargets: [] as readonly string[],
      fixedBranch: '',
      cycleBuild: '',
      allowBranchSwitch: true,
      autoOpenBranchPicker: false,
    };

    ctrl.toggleBranchPicker(inputs);
    first$.next(['old-branch']);
    first$.complete();
    expect(ctrl.state().branches).toEqual(['old-branch']);

    ctrl.toggleBranchPicker(inputs); // hide
    ctrl.toggleBranchPicker({...inputs, model: 'kano'}); // reload without updateInputs
    expect(ctrl.state().branches).toEqual([]);
    expect(ctrl.state().loadingBranches).toBeTrue();
  });

  it('does not fall back to untargeted lookup on non-NOT_FOUND targeted errors', () => {
    for (const err of [
      {code: 4, message: 'deadline exceeded'},
      {code: 12, message: 'unimplemented'},
      {code: 3, message: 'invalid argument'},
      {code: 1, message: 'cancelled'},
      {code: 13, message: 'internal'},
      new Error('transient error'),
      null,
      'boom',
    ]) {
      TestBed.resetTestingModule();
      const {el} = setup(
        {
          board: 'brya',
          model: 'vell',
          targets: ['brya-user'],
          cycleBuild: '15200215',
          value: '15200215',
          autoOpenBranchPicker: false,
        },
        spy => {
          spy.getAndroidBuildBranch.and.returnValue(throwError(() => err));
        }
      );

      expect(suggestionsSpy.getAndroidBuildBranch.calls.allArgs()).toEqual([
        ['15200215', 'brya-user'],
      ]);
      expect(suggestionsSpy.listBuilds).not.toHaveBeenCalled();
      expect(
        query(el, 'build-suggestions-caption')?.textContent?.trim()
      ).not.toBe('');
    }
  });

  it('falls back once to untargeted lookup when targeted lookup returns blank', () => {
    const {el} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['brya-user'],
        cycleBuild: '15200215',
        value: '15200215',
      },
      spy => {
        spy.getAndroidBuildBranch.and.callFake((_id, target) =>
          target === 'brya-user' ? of('   ') : of('arsp-27Q1')
        );
        spy.listBuilds.and.returnValue(of(['15200215']));
      }
    );

    expect(suggestionsSpy.getAndroidBuildBranch.calls.allArgs()).toEqual([
      ['15200215', 'brya-user'],
      ['15200215', ''],
    ]);
    expect(query(el, 'build-suggestions-caption')?.textContent).toContain(
      'Recent builds on arsp-27Q1'
    );
  });

  it('focusInputQuietly focuses the input with the suggestions closed; input opens them again', () => {
    const {fixture, el} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['brya-target'],
        cycleBuild: '15200215',
        value: '15200215',
      },
      spy => {
        spy.getAndroidBuildBranch.and.returnValue(of('git_main'));
        spy.listBuilds.and.returnValue(of(['15200220', '15200215']));
      }
    );

    const input = openDropdown(fixture, el);
    expect(panelOptions(input).length).toBe(2);

    (document.activeElement as HTMLElement).blur();
    fixture.componentInstance.focusInputQuietly();
    fixture.detectChanges();
    expect(document.activeElement).toBe(input);
    expect(panelOptions(input).length).toBe(0);

    input.value = '1520022';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(panelOptions(input).length).toBe(1);
  });

  it('focusInputQuietly is safe before the view exists', () => {
    TestBed.configureTestingModule({
      imports: [BuildAutocompleteFieldComponent, NoopAnimationsModule],
      providers: [
        {
          provide: PresetBuildSuggestionsService,
          useValue: jasmine.createSpyObj<PresetBuildSuggestionsService>(
            'PresetBuildSuggestionsService',
            ['getAndroidBuildBranch', 'listBranches', 'listBuilds']
          ),
        },
      ],
    });
    const fixture = TestBed.createComponent(BuildAutocompleteFieldComponent);
    expect(() => fixture.componentInstance.focusInputQuietly()).not.toThrow();
  });

  it('renders custom overrideLabel even when cycleBuild is empty and keeps Reset working', () => {
    const {fixture, el} = setup({
      value: '15300002',
      overridden: true,
      label: 'Test build for CTS',
      overrideLabel: 'Overrides branch git_main-cts',
      overrideCueTestId: 'override-cue',
      resetBtnTestId: 'reset-btn',
    });
    const resetSpy = spyOn(fixture.componentInstance.resetToCycle, 'emit');
    expect(query(el, 'reset-btn')?.getAttribute('aria-label')).toBe(
      'Reset Test build for CTS'
    );
    expect(query(el, 'override-cue')?.textContent).toContain(
      'Overrides branch git_main-cts'
    );
    query<HTMLButtonElement>(el, 'reset-btn')!.click();
    expect(resetSpy).toHaveBeenCalledTimes(1);
  });

  it('preselects defaultBranch while keeping branch switching enabled and honors user selection', () => {
    const {fixture, el, internals} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['test_suites_x86_64'],
        branchLookupTargets: ['aosp_x86_64'],
        defaultBranch: 'git_main-cts',
      },
      s => {
        s.listBranches.and.returnValue(of(['git_main-cts', 'arsp-27Q1-cts']));
        s.listBuilds.and.returnValue(of(['15300001']));
      }
    );

    expect(suggestionsSpy.listBuilds).toHaveBeenCalledWith(
      'brya',
      'git_main-cts',
      ['test_suites_x86_64']
    );
    expect(query(el, 'toggle-branch-picker-btn')?.textContent?.trim()).toBe(
      'Change branch'
    );

    // User switches branch: overrides defaultBranch.
    query<HTMLButtonElement>(el, 'toggle-branch-picker-btn')!.click();
    fixture.detectChanges();
    internals.onBranchSelected('arsp-27Q1-cts');
    fixture.detectChanges();
    expect(suggestionsSpy.listBuilds).toHaveBeenCalledWith(
      'brya',
      'arsp-27Q1-cts',
      ['test_suites_x86_64']
    );
  });

  it('renders custom cycleTag on the matching suggestion option', () => {
    const {fixture, el} = setup(
      {
        board: 'brya',
        model: 'vell',
        targets: ['test_suites_x86_64'],
        defaultBranch: 'git_main-cts',
        cycleBuild: '15300001',
        cycleTag: '(Default)',
      },
      s => s.listBuilds.and.returnValue(of(['15300001', '15300002']))
    );

    const input = query<HTMLInputElement>(el, 'os-build-input')!;
    input.focus();
    input.dispatchEvent(new Event('focusin'));
    fixture.detectChanges();
    const tag = panelOptions(input)[0].querySelector(
      '[data-testid="build-cycle-tag"]'
    );
    expect(tag?.textContent?.trim()).toBe('(Default)');
  });
});
