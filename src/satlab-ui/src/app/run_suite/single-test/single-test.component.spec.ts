import {Component, EventEmitter, Output} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {ReactiveFormsModule} from '@angular/forms';
import {MatFormFieldModule} from '@angular/material/form-field';
import {MatInputModule} from '@angular/material/input';
import {MatTooltipModule} from '@angular/material/tooltip';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {of} from 'rxjs';
import {LoadingButtonComponent} from 'app/common/loading-button/loading-button.component';
import {ICustomSettings} from 'app/models/run_suite_fields';
import {NotificationService} from 'app/services/notification.service';
import {SatlabRpcService} from 'app/services/satlab-rpc.service';
import {AdvancedSettingsComponent} from '../common/advanced-settings/advanced-settings.component';
import {SingleTestComponent} from './single-test.component';

@Component({selector: 'app-build-select-form', template: '', standalone: true})
class StubBuildSelectFormComponent {
  @Output() allRequiredFieldsSet = new EventEmitter();
}

describe('SingleTestComponent', () => {
  let component: SingleTestComponent;
  let fixture: ComponentFixture<SingleTestComponent>;
  let rpcSpy: jasmine.SpyObj<SatlabRpcService>;
  let notificationSpy: jasmine.SpyObj<NotificationService>;

  beforeEach(() => {
    rpcSpy = jasmine.createSpyObj<SatlabRpcService>('SatlabRpcService', [
      'runTest',
    ]);
    rpcSpy.runTest.and.returnValue(of('https://ci.chromium.org/b/2'));
    notificationSpy = jasmine.createSpyObj<NotificationService>(
      'NotificationService',
      ['info', 'error']
    );

    TestBed.configureTestingModule({
      declarations: [SingleTestComponent],
      imports: [
        ReactiveFormsModule,
        MatFormFieldModule,
        MatInputModule,
        MatTooltipModule,
        NoopAnimationsModule,
        AdvancedSettingsComponent,
        LoadingButtonComponent,
        StubBuildSelectFormComponent,
      ],
      providers: [
        {provide: SatlabRpcService, useValue: rpcSpy},
        {provide: NotificationService, useValue: notificationSpy},
      ],
    });
    fixture = TestBed.createComponent(SingleTestComponent);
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

  it('validates maxRetries and forwards retry settings on runTest', () => {
    const comp = component as unknown as {
      allRequiredFieldsSet: (f: unknown) => void;
      testFormControl: {setValue: (v: string) => void};
      onAddTestClick: () => void;
      onAdvancedSettingsChanged: (s: ICustomSettings) => void;
      onRunTestClick: () => void;
      disabled: boolean;
    };
    comp.allRequiredFieldsSet({
      model: 'm',
      board: 'b',
      milestone: '120',
      build: '15000.0.0',
      pool: 'p',
    });
    comp.testFormControl.setValue('tast.example');
    comp.onAddTestClick();
    expect(comp.disabled).toBeFalse();

    comp.onAdvancedSettingsChanged({
      cft: true,
      trv2: false,
      uploadToCpcon: false,
      maxRetries: -1,
      retryFailureType: 'test',
    });
    expect(comp.disabled).toBeTrue();

    comp.onAdvancedSettingsChanged({
      cft: true,
      trv2: false,
      uploadToCpcon: false,
      maxRetries: 1,
      retryFailureType: 'test',
    });
    expect(comp.disabled).toBeFalse();
    comp.onRunTestClick();

    expect(rpcSpy.runTest).toHaveBeenCalledTimes(1);
    const args = rpcSpy.runTest.calls.mostRecent().args[0];
    expect(args.customSettings.maxRetries).toBe(1);
    expect(args.customSettings.retryFailureType).toBe('test');
  });
});
