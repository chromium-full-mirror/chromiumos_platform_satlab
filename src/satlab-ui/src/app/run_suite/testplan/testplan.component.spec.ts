import {Component, EventEmitter, Input, Output} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MatTooltipModule} from '@angular/material/tooltip';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {LoadingButtonComponent} from 'app/common/loading-button/loading-button.component';
import {ICustomSettings} from 'app/models/run_suite_fields';
import {NotificationService} from 'app/services/notification.service';
import {SatlabRpcService} from 'app/services/satlab-rpc.service';
import {AdvancedSettingsComponent} from '../common/advanced-settings/advanced-settings.component';
import {TestplanComponent} from './testplan.component';

@Component({selector: 'app-build-select-form', template: '', standalone: true})
class StubBuildSelectFormComponent {
  @Output() allRequiredFieldsSet = new EventEmitter();
  @Output() onInitComplete = new EventEmitter();
  showLoading() {}
  hideLoading() {}
}

@Component({
  selector: 'app-autocomplete-selector',
  template: '',
  standalone: true,
})
class StubAutocompleteSelectorComponent {
  @Input() options: unknown[] = [];
  @Input() placeholder = '';
  @Input() title = '';
  @Input() errorMessage = '';
  @Output() selectChanged = new EventEmitter();
  clear() {}
}

describe('TestplanComponent', () => {
  let component: TestplanComponent;
  let fixture: ComponentFixture<TestplanComponent>;
  let rpcSpy: jasmine.SpyObj<SatlabRpcService>;
  let notificationSpy: jasmine.SpyObj<NotificationService>;

  beforeEach(() => {
    rpcSpy = jasmine.createSpyObj<SatlabRpcService>('SatlabRpcService', [
      'listTestPlans',
      'runTestPlan',
    ]);
    rpcSpy.listTestPlans.and.resolveTo(['plan_a']);
    rpcSpy.runTestPlan.and.resolveTo('https://ci.chromium.org/b/3');
    notificationSpy = jasmine.createSpyObj<NotificationService>(
      'NotificationService',
      ['info', 'error']
    );

    TestBed.configureTestingModule({
      declarations: [TestplanComponent],
      imports: [
        MatTooltipModule,
        NoopAnimationsModule,
        AdvancedSettingsComponent,
        LoadingButtonComponent,
        StubBuildSelectFormComponent,
        StubAutocompleteSelectorComponent,
      ],
      providers: [
        {provide: SatlabRpcService, useValue: rpcSpy},
        {provide: NotificationService, useValue: notificationSpy},
      ],
    });
    fixture = TestBed.createComponent(TestplanComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create with default retry settings', () => {
    expect(component).toBeTruthy();
    const settings = (component as unknown as {customSettings: ICustomSettings})
      .customSettings;
    expect(settings.maxRetries).toBe(0);
    expect(settings.retryFailureType).toBe('');
  });

  it('validates maxRetries and forwards retry settings on runTestPlan', () => {
    const comp = component as unknown as {
      allRequiredFieldsSet: (f: unknown) => void;
      onSelectedTestPlanChanged: (p: string) => void;
      onAdvancedSettingsChanged: (s: ICustomSettings) => void;
      onRunTestPlanClick: () => void;
      disabled: boolean;
      form: {showLoading: () => void; hideLoading: () => void};
      autocompleteSelector: {clear: () => void};
    };
    comp.form = {showLoading: () => {}, hideLoading: () => {}};
    comp.autocompleteSelector = {clear: () => {}};
    comp.allRequiredFieldsSet({
      model: 'm',
      board: 'b',
      milestone: '120',
      build: '15000.0.0',
      pool: 'p',
    });
    comp.onSelectedTestPlanChanged('plan_a');
    expect(comp.disabled).toBeFalse();

    comp.onAdvancedSettingsChanged({
      cft: true,
      trv2: false,
      uploadToCpcon: false,
      maxRetries: 4,
      retryFailureType: 'all',
    });
    expect(comp.disabled).toBeTrue();

    comp.onAdvancedSettingsChanged({
      cft: true,
      trv2: false,
      uploadToCpcon: false,
      maxRetries: 3,
      retryFailureType: 'all',
    });
    expect(comp.disabled).toBeFalse();
    comp.onRunTestPlanClick();

    expect(rpcSpy.runTestPlan).toHaveBeenCalledTimes(1);
    const args = rpcSpy.runTestPlan.calls.mostRecent().args[0];
    expect(args.customSettings.maxRetries).toBe(3);
    expect(args.customSettings.retryFailureType).toBe('all');
  });
});
