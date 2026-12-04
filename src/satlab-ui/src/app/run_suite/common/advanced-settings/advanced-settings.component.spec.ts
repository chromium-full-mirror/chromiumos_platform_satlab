import {ComponentFixture, TestBed} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {ICustomSettings} from 'app/models/run_suite_fields';
import {AdvancedSettingsComponent} from './advanced-settings.component';

describe('AdvancedSettingsComponent', () => {
  let component: AdvancedSettingsComponent;
  let fixture: ComponentFixture<AdvancedSettingsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AdvancedSettingsComponent, NoopAnimationsModule],
    });
    fixture = TestBed.createComponent(AdvancedSettingsComponent);
    component = fixture.componentInstance;
    component.customSettings = {
      cft: true,
      maxRetries: 0,
      retryFailureType: '',
    };
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('disables retryFailureType when maxRetries is 0 or invalid and enables when 1..3', () => {
    const comp = component as unknown as {
      isRetryFailureTypeDisabled: (s: ICustomSettings) => boolean;
      maxRetriesError: (s: ICustomSettings) => string;
    };

    expect(comp.isRetryFailureTypeDisabled({maxRetries: 0})).toBeTrue();
    expect(comp.isRetryFailureTypeDisabled({maxRetries: Number.NaN})).toBeTrue();
    expect(comp.isRetryFailureTypeDisabled({maxRetries: 4})).toBeTrue();
    expect(comp.isRetryFailureTypeDisabled({maxRetries: -1})).toBeTrue();
    expect(comp.isRetryFailureTypeDisabled({maxRetries: 1})).toBeFalse();
    expect(comp.isRetryFailureTypeDisabled({maxRetries: 3})).toBeFalse();

    expect(comp.maxRetriesError({maxRetries: 0})).toBe('');
    expect(comp.maxRetriesError({maxRetries: 3})).toBe('');
    expect(comp.maxRetriesError({maxRetries: Number.NaN})).toBe('');
    expect(comp.maxRetriesError({maxRetries: 4})).toContain('0 and 3');
    expect(comp.maxRetriesError({maxRetries: -1})).toContain('0 and 3');
    expect(comp.maxRetriesError({maxRetries: 1.5})).toContain('0 and 3');
  });

  it('emits updated maxRetries and retryFailureType settings', () => {
    const emitted: ICustomSettings[] = [];
    component.settingsChanged.subscribe(s => emitted.push(s));

    const comp = component as unknown as {
      onMaxRetriesChanged: (e: Event) => void;
      onRetryFailureTypeChanged: (
        opt: 'all' | 'provision' | 'infra' | 'test',
        checked: boolean
      ) => void;
    };

    comp.onMaxRetriesChanged({
      target: {value: '2'},
    } as unknown as Event);
    expect(emitted[emitted.length - 1].maxRetries).toBe(2);

    comp.onRetryFailureTypeChanged('provision', true);
    expect(emitted[emitted.length - 1].retryFailureType).toBe('provision');

    comp.onRetryFailureTypeChanged('infra', true);
    expect(emitted[emitted.length - 1].retryFailureType).toBe(
      'provision,infra'
    );

    comp.onRetryFailureTypeChanged('all', true);
    expect(emitted[emitted.length - 1].retryFailureType).toBe('all');

    comp.onRetryFailureTypeChanged('test', true);
    expect(emitted[emitted.length - 1].retryFailureType).toBe('test');
  });
});
