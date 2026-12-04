import {ComponentFixture, TestBed} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {
  CustomSetting,
  getDefaultMaxRetries,
  getDefaultRetryFailureType,
  InputBoxSetting,
  MultiCheckboxSetting,
} from '../../../models/run_suite_fields';
import {SettingsComponent} from './settings.component';

describe('SettingsComponent', () => {
  let component: SettingsComponent;
  let fixture: ComponentFixture<SettingsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [SettingsComponent, NoopAnimationsModule],
    });
    fixture = TestBed.createComponent(SettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('validates maxRetries bounds and integers', () => {
    const maxRetries = getDefaultMaxRetries();
    component.customSettings = [maxRetries];
    fixture.detectChanges();
    expect(component.hasErrors()).toBeFalse();

    component.customSettings = [{...maxRetries, state: {value: 3, disabled: false}}];
    expect(component.hasErrors()).toBeFalse();

    component.customSettings = [{...maxRetries, state: {value: 4, disabled: false}}];
    expect(component.hasErrors()).toBeTrue();

    component.customSettings = [{...maxRetries, state: {value: -1, disabled: false}}];
    expect(component.hasErrors()).toBeTrue();

    component.customSettings = [{...maxRetries, state: {value: 1.5, disabled: false}}];
    expect(component.hasErrors()).toBeTrue();
  });

  it('emits updated multiCheckbox values with All exclusivity', () => {
    const retryFailureType: MultiCheckboxSetting = {
      ...getDefaultRetryFailureType(),
      state: {value: [], disabled: false},
    };
    component.customSettings = [retryFailureType];
    fixture.detectChanges();

    const emitted: CustomSetting[][] = [];
    component.settingsChanged.subscribe(v => emitted.push(v));

    const comp = component as unknown as {
      onMultiCheckboxSettingsChanged: (
        key: 'retryFailureType',
        option: string,
        checked: boolean
      ) => void;
    };

    comp.onMultiCheckboxSettingsChanged('retryFailureType', 'provision', true);
    let current = emitted[emitted.length - 1];
    expect((current[0] as MultiCheckboxSetting).state.value).toEqual([
      'provision',
    ]);

    component.customSettings = current;
    comp.onMultiCheckboxSettingsChanged('retryFailureType', 'infra', true);
    current = emitted[emitted.length - 1];
    expect((current[0] as MultiCheckboxSetting).state.value).toEqual([
      'provision',
      'infra',
    ]);

    // Selecting All replaces specific selections.
    component.customSettings = current;
    comp.onMultiCheckboxSettingsChanged('retryFailureType', 'all', true);
    current = emitted[emitted.length - 1];
    expect((current[0] as MultiCheckboxSetting).state.value).toEqual(['all']);

    // Selecting a specific type clears All.
    component.customSettings = current;
    comp.onMultiCheckboxSettingsChanged('retryFailureType', 'test', true);
    current = emitted[emitted.length - 1];
    expect((current[0] as MultiCheckboxSetting).state.value).toEqual(['test']);

    // Input box emits safe number value.
    const maxRetries: InputBoxSetting = getDefaultMaxRetries();
    component.customSettings = [maxRetries];
    (
      component as unknown as {
        onInputBoxSettingsChanged: (key: 'maxRetries', val: number) => void;
      }
    ).onInputBoxSettingsChanged('maxRetries', 2);
    expect(
      (emitted[emitted.length - 1][0] as InputBoxSetting).state.value
    ).toBe(2);
  });
});
