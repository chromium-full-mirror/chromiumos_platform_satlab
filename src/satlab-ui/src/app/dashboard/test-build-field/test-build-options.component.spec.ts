import {TestKey} from '@angular/cdk/testing';
import {TestbedHarnessEnvironment} from '@angular/cdk/testing/testbed';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MatAutocompleteHarness} from '@angular/material/autocomplete/testing';
import {MatSelectHarness} from '@angular/material/select/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {of, Subject, throwError} from 'rxjs';
import {IAndroidBuildInput} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {
  ITestTargetsState,
  TestBuildOptionsComponent,
} from './test-build-options.component';

const config: IAndroidBuildInput = {
  kind: 'android_build',
  targets: ['build-filter'],
  branchLookupTargets: ['branch-filter'],
  defaultBranch: 'default',
  branchLocked: false,
  targetSelectable: true,
};

describe('TestBuildOptionsComponent', () => {
  let fixture: ComponentFixture<TestBuildOptionsComponent>;
  let service: jasmine.SpyObj<PresetBuildSuggestionsService>;
  let root: HTMLElement;
  const set = (key: string, value: unknown) =>
    fixture.componentRef.setInput(key, value);
  const target = () => root.querySelector('input');
  const retry = (what: string) =>
    root
      .querySelector<HTMLButtonElement>(
        `[data-testid="retry-test-${what}-btn"]`
      )
      .click();

  beforeEach(() => {
    service = jasmine.createSpyObj('suggestions', [
      'listBranches',
      'listTestTargets',
    ]);
    service.listBranches.and.returnValue(of(['other', 'default']));
    service.listTestTargets.and.returnValue(of(['alpha', 'beta']));
    TestBed.configureTestingModule({
      imports: [TestBuildOptionsComponent, NoopAnimationsModule],
      providers: [{provide: PresetBuildSuggestionsService, useValue: service}],
    });
    fixture = TestBed.createComponent(TestBuildOptionsComponent);
    root = fixture.nativeElement;
    set('config', config);
    set('board', 'board');
    set('model', 'model');
    set('branch', 'current');
    set('contextLabel', 'Test build for CTS');
  });

  it('renders locked branches as text and skips unsupported lookups', () => {
    set('config', {...config, branchLocked: true, targetSelectable: false});
    fixture.detectChanges();
    expect(root.textContent).toContain('current');
    expect(root.querySelector('mat-select, input')).toBeNull();
    expect(service.listBranches).not.toHaveBeenCalled();
    expect(service.listTestTargets).not.toHaveBeenCalled();
  });

  it('keeps unlisted current and default branches and emits user changes only', async () => {
    service.listBranches.and.returnValue(of(['other', 'current']));
    const changed = jasmine.createSpy();
    fixture.componentInstance.branchChange.subscribe(changed);
    const select = await TestbedHarnessEnvironment.loader(fixture).getHarness(
      MatSelectHarness
    );
    expect(service.listBranches).toHaveBeenCalledOnceWith(['branch-filter']);
    expect(await (await select.host()).getAttribute('aria-label')).toContain(
      'CTS'
    );
    expect(await select.getValueText()).toBe('current');
    await select.open();
    const options = await select.getOptions();
    expect(await Promise.all(options.map(option => option.getText()))).toEqual([
      'current',
      'default',
      'other',
    ]);
    expect(changed).not.toHaveBeenCalled();
    await options[2].click();
    expect(changed).toHaveBeenCalledOnceWith('other');
  });

  it('uses device lookup fallback and waits for a branch before requesting targets', async () => {
    service.listBranches.and.returnValue(of([]));
    set('branch', '');
    set('config', {...config, branchLookupTargets: [], defaultBranch: ''});
    fixture.detectChanges();
    expect(service.listBranches).toHaveBeenCalledOnceWith(['board', 'model']);
    expect(root.textContent).toContain('No branches found');
    await fixture.whenStable();
    expect(target().disabled).toBeTrue();
    expect(service.listTestTargets).not.toHaveBeenCalled();
  });

  it('invalidates the prior target once, even for exact matches, until Enter selects an option', async () => {
    set('target', 'alpha');
    set('targetRequired', true);
    const changes: string[] = [];
    fixture.componentInstance.targetChange.subscribe(value => {
      changes.push(value);
      set('target', value);
    });
    const picker = await TestbedHarnessEnvironment.loader(fixture).getHarness(
      MatAutocompleteHarness
    );
    expect(target().getAttribute('aria-label')).toContain('CTS');
    expect(await picker.getValue()).toBe('alpha');
    expect(root.querySelectorAll('mat-hint').length).toBe(0);
    await picker.focus();
    expect((await picker.getOptions()).length).toBe(2);
    await picker.clear();
    await picker.enterText('no-match');
    expect(root.textContent).toContain('No matching');
    await picker.clear();
    await picker.enterText('BETA');
    expect(await picker.getValue()).toBe('BETA');
    expect((await picker.getOptions()).length).toBe(1);
    expect(target().getAttribute('aria-invalid')).toBe('true');
    const hint = target().getAttribute('aria-describedby');
    expect(root.querySelector(`#${hint}`)?.textContent).toContain(
      'Select a test target'
    );
    expect(changes).toEqual(['']);
    await (await picker.host()).sendKeys(TestKey.DOWN_ARROW, TestKey.ENTER);
    expect(changes).toEqual(['', 'beta']);
    expect(await picker.getValue()).toBe('beta');
    expect(target().getAttribute('aria-invalid')).toBe('false');
    expect(service.listTestTargets).toHaveBeenCalledOnceWith('current');
  });

  it('clears unselected search text on Reset even without a previous selection', async () => {
    const picker = await TestbedHarnessEnvironment.loader(fixture).getHarness(
      MatAutocompleteHarness
    );
    await picker.enterText('alpha');
    fixture.componentInstance.resetSearch();
    expect(await picker.isOpen()).toBeFalse();
    expect(await picker.getValue()).toBe('');
  });

  it('retries each failed list independently and explains empty targets', async () => {
    const error = throwError(() => new Error('unavailable'));
    service.listBranches.and.returnValues(error, of(['other']));
    service.listTestTargets.and.returnValues(error, of([]));
    fixture.detectChanges();
    retry('branches');
    fixture.detectChanges();
    expect(root.textContent).not.toContain("Couldn't load branches");
    expect(service.listTestTargets).toHaveBeenCalledTimes(1);
    retry('targets');
    fixture.detectChanges();
    expect(root.textContent).toContain('No test targets found');
    await fixture.whenStable();
    expect(target().disabled).toBeTrue();
    expect(service.listBranches).toHaveBeenCalledTimes(2);
  });

  it('drops previous requests on input changes and cleans up both on destroy', () => {
    const branches = new Subject<string[]>();
    const old = new Subject<string[]>();
    const next = new Subject<string[]>();
    service.listBranches.and.returnValue(branches);
    service.listTestTargets.and.returnValues(old, next);
    fixture.detectChanges();
    expect(root.textContent).toContain('Loading branches');
    expect(root.textContent).toContain('Loading targets');
    set('branch', 'next');
    fixture.detectChanges();
    expect(old.observed).toBeFalse();
    expect(next.observed).toBeTrue();
    expect(service.listTestTargets).toHaveBeenCalledWith('next');
    fixture.destroy();
    expect(next.observed).toBeFalse();
    expect(branches.observed).toBeFalse();
  });

  it('emits target loading, items, and failure once per branch selection', async () => {
    const events: ITestTargetsState[] = [];
    fixture.componentInstance.targetsStateChange.subscribe(e => events.push(e));
    const other$ = new Subject<string[]>();
    service.listTestTargets.and.returnValues(
      of(['alpha']),
      other$,
      throwError(() => new Error('unavailable'))
    );

    const select = await TestbedHarnessEnvironment.loader(fixture).getHarness(
      MatSelectHarness
    );
    expect(service.listTestTargets).toHaveBeenCalledTimes(1);
    events.length = 0;

    await select.open();
    const options = await select.getOptions();
    await options[2].click();
    set('branch', 'other');
    fixture.detectChanges();

    expect(service.listTestTargets).toHaveBeenCalledTimes(2);
    expect(service.listTestTargets).toHaveBeenCalledWith('other');
    expect(events[events.length - 1]).toEqual({
      branch: 'other',
      items: [],
      loading: true,
      failed: false,
    });

    other$.next(['beta', 'gamma']);
    other$.complete();
    expect(events[events.length - 1]).toEqual({
      branch: 'other',
      items: ['beta', 'gamma'],
      loading: false,
      failed: false,
    });

    await select.open();
    const options2 = await select.getOptions();
    await options2[1].click();
    set('branch', 'default');
    fixture.detectChanges();
    expect(events[events.length - 1]).toEqual({
      branch: 'default',
      items: [],
      loading: false,
      failed: true,
    });
  });
});
