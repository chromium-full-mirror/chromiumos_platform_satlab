import {Component, EventEmitter, Input, Output} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {ReactiveFormsModule} from '@angular/forms';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {LoadingButtonComponent} from 'app/common/loading-button/loading-button.component';
import {ICustomSettings} from 'app/models/run_suite_fields';
import {NotificationService} from 'app/services/notification.service';
import {SatlabRpcService} from 'app/services/satlab-rpc.service';
import {AdvancedSettingsComponent} from '../common/advanced-settings/advanced-settings.component';
import {OtherComponent} from './other.component';

@Component({selector: 'app-build-select-form', template: '', standalone: true})
class StubBuildSelectFormComponent {
  @Output() allRequiredFieldsSet = new EventEmitter();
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
  @Output() inputChanged = new EventEmitter();
}

describe('OtherComponent', () => {
  let component: OtherComponent;
  let fixture: ComponentFixture<OtherComponent>;
  let rpcSpy: jasmine.SpyObj<SatlabRpcService>;
  let notificationSpy: jasmine.SpyObj<NotificationService>;

  beforeEach(() => {
    rpcSpy = jasmine.createSpyObj<SatlabRpcService>('SatlabRpcService', [
      'getDUTWifiInfo',
      'runSuite',
    ]);
    rpcSpy.getDUTWifiInfo.and.resolveTo({ssid: 's', password: 'p'});
    rpcSpy.runSuite.and.resolveTo('https://ci.chromium.org/b/1');
    notificationSpy = jasmine.createSpyObj<NotificationService>(
      'NotificationService',
      ['info', 'error']
    );

    TestBed.configureTestingModule({
      declarations: [OtherComponent],
      imports: [
        ReactiveFormsModule,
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
    fixture = TestBed.createComponent(OtherComponent);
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

  it('validates maxRetries and forwards retry settings on runSuite', () => {
    const comp = component as unknown as {
      allRequiredFieldsSet: (f: unknown) => void;
      onSuiteChanged: (s: string) => void;
      onAdvancedSettingsChanged: (s: ICustomSettings) => void;
      onRunSuiteClick: () => void;
      disabled: boolean;
      form: {showLoading: () => void; hideLoading: () => void};
    };
    comp.form = {showLoading: () => {}, hideLoading: () => {}};
    comp.allRequiredFieldsSet({
      model: 'm',
      board: 'b',
      milestone: '120',
      build: '15000.0.0',
      pool: 'p',
    });
    comp.onSuiteChanged('audio');
    expect(comp.disabled).toBeFalse();

    // Out-of-range maxRetries disables Run.
    comp.onAdvancedSettingsChanged({
      cft: true,
      trv2: false,
      uploadToCpcon: false,
      maxRetries: 4,
      retryFailureType: 'infra',
    });
    expect(comp.disabled).toBeTrue();

    // Valid maxRetries enables Run and forwards settings.
    comp.onAdvancedSettingsChanged({
      cft: true,
      trv2: false,
      uploadToCpcon: false,
      maxRetries: 2,
      retryFailureType: 'provision,infra',
    });
    expect(comp.disabled).toBeFalse();
    comp.onRunSuiteClick();

    expect(rpcSpy.runSuite).toHaveBeenCalledTimes(1);
    const args = rpcSpy.runSuite.calls.mostRecent().args[0];
    expect(args.customSettings.maxRetries).toBe(2);
    expect(args.customSettings.retryFailureType).toBe('provision,infra');
  });
});
