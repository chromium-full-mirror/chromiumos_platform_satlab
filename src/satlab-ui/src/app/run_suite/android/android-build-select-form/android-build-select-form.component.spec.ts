import {CommonModule} from '@angular/common';
import {Component, EventEmitter, Input, Output} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {Observable, of, Subject, throwError} from 'rxjs';
import {LoadingButtonComponent} from 'app/common/loading-button/loading-button.component';
import {
  CheckboxSetting,
  CustomSetting,
  InputBoxSetting,
  MultiCheckboxSetting,
} from 'app/models/run_suite_fields';
import {LoadingComponent} from 'app/run_suite/common/loading/loading.component';
import {SettingsComponent} from 'app/run_suite/common/settings/settings.component';
import {AndroidService} from 'app/services/android.service';
import {NotificationService} from 'app/services/notification.service';
import {
  PrefetchArtifactsParams,
  PrefetchProgress,
  RunAndroidOSRequest,
  RunService,
} from 'app/services/run.service';
import {PrefetchArtifactsResponse} from 'app/services/satlabrpc_pb';
import {BranchCompatibilityWarningComponent} from '../common/branch-compatibility-warning/branch-compatibility-warning.component';
import {AndroidBuildSelectFormComponent} from './android-build-select-form.component';

@Component({selector: 'app-show-dut', template: '', standalone: true})
class StubShowDutComponent {
  @Input() model = '';
  @Input() isParentLoading = false;
  @Input() selectorList: string[] = [];
  @Output() valuesChanged = new EventEmitter();
  @Output() dutsChanged = new EventEmitter();
}

@Component({selector: 'app-provision-form', template: '', standalone: true})
class StubProvisionFormComponent {
  @Input() duts: unknown[] = [];
  @Input() board = '';
  @Input() model = '';
  @Input() parentLoading = false;
  @Output() provisionFormDataChange = new EventEmitter();
  @Output() isLoadingChanged = new EventEmitter();
}

@Component({
  selector: 'app-test-options-card',
  template: '<ng-content></ng-content>',
  standalone: true,
})
class StubTestOptionsCardComponent {
  @Input() errorMsg = '';
  @Input() loading$: unknown;
}

@Component({selector: 'app-test-source-picker', template: '', standalone: true})
class StubTestSourcePickerComponent {
  @Input() isTestplan = false;
  @Input() duts: unknown[] = [];
  @Input() board = '';
  @Input() model = '';
  @Input() osBranch = '';
  @Input() osTarget = '';
  @Input() parentLoading = false;
  @Output() sourceValuesChanged = new EventEmitter();
  @Output() isLoadingChanged = new EventEmitter();
  @Output() errorsChanged = new EventEmitter();
}

@Component({selector: 'app-suite', template: '', standalone: true})
class StubSuiteComponent {
  @Input() branch = '';
  @Input() build = '';
  @Input() target = '';
  @Input() duts: unknown[] = [];
  @Input() board = '';
  @Input() model = '';
  @Input() isTest = false;
  @Input() pinnedSuite = '';
  @Output() onLoadingChanged = new EventEmitter();
  @Output() valuesChanged = new EventEmitter();
  @Output() errorsChanged = new EventEmitter();
}

describe('AndroidBuildSelectFormComponent', () => {
  let component: AndroidBuildSelectFormComponent;
  let fixture: ComponentFixture<AndroidBuildSelectFormComponent>;
  let runServiceSpy: jasmine.SpyObj<RunService>;
  let notificationSpy: jasmine.SpyObj<NotificationService>;
  let androidServiceSpy: jasmine.SpyObj<AndroidService>;

  const findCheckbox = (key: string): CheckboxSetting =>
    (component as unknown as {customSettings: () => CustomSetting[]})
      .customSettings()
      .find(s => s.key === key) as CheckboxSetting;

  const setCheckbox = (key: string, value: boolean) => {
    const current = (
      component as unknown as {customSettings: () => CustomSetting[]}
    ).customSettings();
    const updated = current.map(s =>
      s.format === 'checkbox' && s.key === key
        ? {...s, state: {...s.state, value}}
        : s
    );
    (
      component as unknown as {
        onCustomSettingsChanged: (v: CustomSetting[]) => void;
      }
    ).onCustomSettingsChanged(updated);
  };

  beforeEach(() => {
    runServiceSpy = jasmine.createSpyObj<RunService>('RunService', [
      'run',
      'prefetchArtifacts',
    ]);
    notificationSpy = jasmine.createSpyObj<NotificationService>(
      'NotificationService',
      ['info', 'error']
    );
    androidServiceSpy = jasmine.createSpyObj<AndroidService>('AndroidService', [
      'isReleaseBranch',
    ]);
    androidServiceSpy.isReleaseBranch.and.callFake((branch: string) =>
      of(branch.includes('release'))
    );

    TestBed.configureTestingModule({
      imports: [AndroidBuildSelectFormComponent, NoopAnimationsModule],
      providers: [
        {provide: AndroidService, useValue: androidServiceSpy},
        {provide: RunService, useValue: runServiceSpy},
        {provide: NotificationService, useValue: notificationSpy},
      ],
    }).overrideComponent(AndroidBuildSelectFormComponent, {
      set: {
        imports: [
          BranchCompatibilityWarningComponent,
          CommonModule,
          LoadingButtonComponent,
          LoadingComponent,
          SettingsComponent,
          StubShowDutComponent,
          StubProvisionFormComponent,
          StubTestOptionsCardComponent,
          StubTestSourcePickerComponent,
          StubSuiteComponent,
        ],
      },
    });

    fixture = TestBed.createComponent(AndroidBuildSelectFormComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create with prefetch checkbox enabled by default on suite, test, and testplan tabs', () => {
    expect(component).toBeTruthy();
    expect(findCheckbox('prefetch')).toBeDefined();
    expect(findCheckbox('prefetch').state.value).toBeTrue();
    expect(findCheckbox('useSatlabCache').state).toEqual({
      value: true,
      disabled: true,
    });

    const comp = component as unknown as {
      onTabChanged: (tab: 'suite' | 'test' | 'testplan') => void;
    };
    comp.onTabChanged('test');
    expect(findCheckbox('prefetch').state.value).toBeTrue();
    expect(findCheckbox('useSatlabCache').state).toEqual({
      value: true,
      disabled: true,
    });

    comp.onTabChanged('testplan');
    expect(findCheckbox('prefetch').state.value).toBeTrue();
    expect(findCheckbox('useSatlabCache').state).toEqual({
      value: true,
      disabled: true,
    });
  });

  it('auto-checks and locks useSatlabCache when prefetch is toggled and restores prior value', () => {
    expect(findCheckbox('prefetch').state.value).toBeTrue();
    expect(findCheckbox('useSatlabCache').state).toEqual({
      value: true,
      disabled: true,
    });

    setCheckbox('prefetch', false);
    expect(findCheckbox('useSatlabCache').state).toEqual({
      value: false,
      disabled: false,
    });

    // When useSatlabCache was manually enabled before prefetch, unchecking prefetch keeps it checked.
    setCheckbox('useSatlabCache', true);
    setCheckbox('prefetch', true);
    expect(findCheckbox('useSatlabCache').state).toEqual({
      value: true,
      disabled: true,
    });
    setCheckbox('prefetch', false);
    expect(findCheckbox('useSatlabCache').state).toEqual({
      value: true,
      disabled: false,
    });
  });

  it('keeps useSatlabCache enabled for Google Drive sources', () => {
    const comp = component as unknown as {
      onSourceValuesChanged: (s: unknown) => void;
    };

    comp.onSourceValuesChanged({
      mode: 'GOOGLE_DRIVE',
      suite: 'gts',
      zipFileId: '1crN9JUdr5yFSj1v3HmG4gnfajpQ2zgsE',
    });
    setCheckbox('prefetch', false);
    expect(findCheckbox('useSatlabCache').state.disabled).toBeFalse();
  });

  it('streams prefetch progress before calling run on suite tab', () => {
    const progress$ = new Subject<PrefetchProgress>();
    runServiceSpy.prefetchArtifacts.and.returnValue(progress$.asObservable());
    runServiceSpy.run.and.returnValue(of('https://ci.chromium.org/ui/b/123'));

    const comp = component as unknown as {
      onDutRelatedValueChanged: (v: {[k: string]: string}) => void;
      onProvisionFormChanged: (v: unknown) => void;
      onSourceValuesChanged: (v: unknown) => void;
      onSuiteValuesChanged: (v: {suite: string; testModules: string[]}) => void;
      onRunClicked: () => void;
      isRunLoadingSignal: () => {
        show: boolean;
        message: string;
        progress?: number;
        cancellable?: boolean;
      };
    };

    comp.onDutRelatedValueChanged({
      pool: 'pool1',
      board: 'brya',
      model: 'redrix',
    });
    comp.onProvisionFormChanged({
      mode: 'DEFAULT',
      value: {
        branch: 'git_main',
        target: 'brya-trunk_staging-user',
        build: '15900000',
      },
    });
    comp.onSourceValuesChanged({
      mode: 'ANDROID_BUILD',
      buildValues: {
        branch: 'git_cts',
        target: 'desktop_test_suites_x86_64',
        build: '15901438',
      },
    });
    comp.onSuiteValuesChanged({suite: 'cts', testModules: []});
    setCheckbox('useSignedImage', true);

    comp.onRunClicked();

    expect(runServiceSpy.prefetchArtifacts).toHaveBeenCalledTimes(1);
    const prefetchArgs: PrefetchArtifactsParams =
      runServiceSpy.prefetchArtifacts.calls.mostRecent().args[0];
    expect(prefetchArgs).toEqual({
      build: '15900000',
      target: 'brya-trunk_staging-user',
      useSignedImage: true,
      testBuild: '15901438',
      testTarget: 'desktop_test_suites_x86_64',
      testplan: '',
      tagIncludes: ['suite:cts'],
      testNameIncludes: [],
    });
    expect(runServiceSpy.run).not.toHaveBeenCalled();

    progress$.next({
      fileName: 'android-desktop_signed_recovery_image.bin.zip',
      stage: PrefetchArtifactsResponse.Stage.CACHING,
      percent: 40,
      bytesDone: 400,
      bytesTotal: 1000,
      message: 'Caching android-desktop_signed_recovery_image.bin.zip... 40%',
      artifactIndex: 1,
      artifactCount: 2,
    });
    expect(comp.isRunLoadingSignal()).toEqual({
      show: true,
      message:
        '[1/2] Caching android-desktop_signed_recovery_image.bin.zip... 40%',
      progress: 40,
      cancellable: true,
    });

    progress$.complete();

    expect(runServiceSpy.run).toHaveBeenCalledTimes(1);
    const runArg = runServiceSpy.run.calls.mostRecent()
      .args[0] as RunAndroidOSRequest;
    expect(runArg.advanceSettings.useSatlabCache).toBeTrue();
    expect(notificationSpy.info).toHaveBeenCalledTimes(1);
    expect(comp.isRunLoadingSignal().show).toBeFalse();
  });

  it('passes testplan to prefetchArtifacts on testplan tab', () => {
    runServiceSpy.prefetchArtifacts.and.returnValue(
      of() as Observable<PrefetchProgress>
    );
    runServiceSpy.run.and.returnValue(of('https://ci.chromium.org/ui/b/456'));

    const comp = component as unknown as {
      onTabChanged: (tab: 'suite' | 'test' | 'testplan') => void;
      onDutRelatedValueChanged: (v: {[k: string]: string}) => void;
      onProvisionFormChanged: (v: unknown) => void;
      onSourceValuesChanged: (v: unknown) => void;
      onTestplanInputChanged: (plan: string) => void;
      onRunClicked: () => void;
    };

    comp.onTabChanged('testplan');
    comp.onDutRelatedValueChanged({pool: 'p', board: 'brya', model: 'redrix'});
    comp.onProvisionFormChanged({mode: 'SKIP'});
    comp.onSourceValuesChanged({
      mode: 'ANDROID_BUILD',
      buildValues: {
        branch: 'git_dts',
        target: 'desktop_test_suites_x86_64',
        build: '15901438',
      },
    });
    comp.onTestplanInputChanged('avs/component/storage');

    comp.onRunClicked();

    expect(runServiceSpy.prefetchArtifacts).toHaveBeenCalledWith({
      build: '',
      target: '',
      useSignedImage: false,
      testBuild: '15901438',
      testTarget: 'desktop_test_suites_x86_64',
      testplan: 'avs/component/storage',
      tagIncludes: [],
      testNameIncludes: [],
    });
    expect(runServiceSpy.run).toHaveBeenCalledTimes(1);
  });

  it('aborts run and reports error when prefetch fails', () => {
    runServiceSpy.prefetchArtifacts.and.returnValue(
      throwError(() => ({message: 'CRC32C checksum mismatch'}))
    );

    const comp = component as unknown as {
      onDutRelatedValueChanged: (v: {[k: string]: string}) => void;
      onProvisionFormChanged: (v: unknown) => void;
      onSourceValuesChanged: (v: unknown) => void;
      onSuiteValuesChanged: (v: {suite: string; testModules: string[]}) => void;
      onRunClicked: () => void;
      isRunLoadingSignal: () => {show: boolean};
    };

    comp.onDutRelatedValueChanged({pool: 'p', board: 'brya', model: 'redrix'});
    comp.onProvisionFormChanged({
      mode: 'DEFAULT',
      value: {branch: 'b', target: 'brya-userdebug', build: '15900000'},
    });
    comp.onSourceValuesChanged({
      mode: 'ANDROID_BUILD',
      buildValues: {branch: 'tb', target: 'tt', build: '15901438'},
    });
    comp.onSuiteValuesChanged({suite: 'cts', testModules: []});

    comp.onRunClicked();

    expect(runServiceSpy.run).not.toHaveBeenCalled();
    expect(notificationSpy.error).toHaveBeenCalledWith(
      'Trigger job failed: CRC32C checksum mismatch',
      {dismiss: false}
    );
    expect(comp.isRunLoadingSignal().show).toBeFalse();
  });

  it('skips prefetchArtifacts when prefetch checkbox is unchecked', () => {
    runServiceSpy.run.and.returnValue(of('https://ci.chromium.org/ui/b/789'));

    const comp = component as unknown as {
      onDutRelatedValueChanged: (v: {[k: string]: string}) => void;
      onProvisionFormChanged: (v: unknown) => void;
      onSourceValuesChanged: (v: unknown) => void;
      onSuiteValuesChanged: (v: {suite: string; testModules: string[]}) => void;
      onRunClicked: () => void;
    };

    comp.onDutRelatedValueChanged({pool: 'p', board: 'brya', model: 'redrix'});
    comp.onProvisionFormChanged({
      mode: 'DEFAULT',
      value: {branch: 'b', target: 'brya-userdebug', build: '15900000'},
    });
    comp.onSourceValuesChanged({
      mode: 'ANDROID_BUILD',
      buildValues: {branch: 'tb', target: 'tt', build: '15901438'},
    });
    comp.onSuiteValuesChanged({suite: 'cts', testModules: []});
    setCheckbox('prefetch', false);

    comp.onRunClicked();

    expect(runServiceSpy.prefetchArtifacts).not.toHaveBeenCalled();
    expect(runServiceSpy.run).toHaveBeenCalledTimes(1);
  });

  it('keeps prefetch running across navigation, shows live progress, and supports cancel upon return', () => {
    let unsubscribed = false;
    const progress$ = new Subject<PrefetchProgress>();
    runServiceSpy.prefetchArtifacts.and.returnValue(
      new Observable<PrefetchProgress>(subscriber => {
        const sub = progress$.subscribe(subscriber);
        return () => {
          sub.unsubscribe();
          unsubscribed = true;
        };
      })
    );

    const comp = component as unknown as {
      onDutRelatedValueChanged: (v: {[k: string]: string}) => void;
      onProvisionFormChanged: (v: unknown) => void;
      onSourceValuesChanged: (v: unknown) => void;
      onSuiteValuesChanged: (v: {suite: string; testModules: string[]}) => void;
      onRunClicked: () => void;
    };

    comp.onDutRelatedValueChanged({pool: 'p', board: 'brya', model: 'redrix'});
    comp.onProvisionFormChanged({mode: 'SKIP'});
    comp.onSourceValuesChanged({
      mode: 'ANDROID_BUILD',
      buildValues: {branch: 'tb', target: 'tt', build: '15901438'},
    });
    comp.onSuiteValuesChanged({suite: 'cts', testModules: []});

    comp.onRunClicked();
    progress$.next({
      fileName: 'android-cts.zip',
      stage: PrefetchArtifactsResponse.Stage.CACHING,
      percent: 25,
      bytesDone: 250,
      bytesTotal: 1000,
      message: 'Caching android-cts.zip... 25%',
      artifactIndex: 1,
      artifactCount: 1,
    });

    // Simulate navigating away to another page (component destroyed).
    fixture.destroy();
    expect(unsubscribed).toBeFalse();

    // Progress continues while the user is on another page.
    progress$.next({
      fileName: 'android-cts.zip',
      stage: PrefetchArtifactsResponse.Stage.CACHING,
      percent: 65,
      bytesDone: 650,
      bytesTotal: 1000,
      message: 'Caching android-cts.zip... 65%',
      artifactIndex: 1,
      artifactCount: 1,
    });

    // Simulate navigating back to Android > Run Tests (fresh component instance).
    const returnedFixture = TestBed.createComponent(
      AndroidBuildSelectFormComponent
    );
    returnedFixture.detectChanges();

    const returnedEl = returnedFixture.nativeElement as HTMLElement;
    const messageEl = returnedEl.querySelector('app-loading .message');
    const cancelBtn = returnedEl.querySelector(
      'app-loading .cancel-button'
    ) as HTMLButtonElement | null;
    expect(messageEl?.textContent?.trim()).toBe(
      'Caching android-cts.zip... 65%'
    );
    expect(cancelBtn).not.toBeNull();

    // Live updates keep rendering on the returned component.
    progress$.next({
      fileName: 'android-cts.zip',
      stage: PrefetchArtifactsResponse.Stage.CACHING,
      percent: 85,
      bytesDone: 850,
      bytesTotal: 1000,
      message: 'Caching android-cts.zip... 85%',
      artifactIndex: 1,
      artifactCount: 1,
    });
    returnedFixture.detectChanges();
    expect(messageEl?.textContent?.trim()).toBe(
      'Caching android-cts.zip... 85%'
    );

    // Cancel button on the returned component cancels the active prefetch and hides the bar.
    cancelBtn!.click();
    returnedFixture.detectChanges();
    expect(unsubscribed).toBeTrue();
    expect(runServiceSpy.run).not.toHaveBeenCalled();
    expect(returnedEl.querySelector('app-loading .bar-row.show')).toBeNull();
    expect(notificationSpy.info).toHaveBeenCalledWith('Prefetch cancelled.');
    returnedFixture.destroy();
  });

  it('completes run and notifies even if user stays on another page', () => {
    const progress$ = new Subject<PrefetchProgress>();
    runServiceSpy.prefetchArtifacts.and.returnValue(progress$.asObservable());
    runServiceSpy.run.and.returnValue(of('https://ci.chromium.org/ui/b/789'));

    const comp = component as unknown as {
      onDutRelatedValueChanged: (v: {[k: string]: string}) => void;
      onProvisionFormChanged: (v: unknown) => void;
      onSourceValuesChanged: (v: unknown) => void;
      onSuiteValuesChanged: (v: {suite: string; testModules: string[]}) => void;
      onRunClicked: () => void;
    };

    comp.onDutRelatedValueChanged({pool: 'p', board: 'brya', model: 'redrix'});
    comp.onProvisionFormChanged({mode: 'SKIP'});
    comp.onSourceValuesChanged({
      mode: 'ANDROID_BUILD',
      buildValues: {branch: 'tb', target: 'tt', build: '15901438'},
    });
    comp.onSuiteValuesChanged({suite: 'cts', testModules: []});

    comp.onRunClicked();
    fixture.destroy();

    progress$.complete();

    expect(runServiceSpy.run).toHaveBeenCalledTimes(1);
    expect(notificationSpy.info).toHaveBeenCalledWith(
      [
        'Triggering suite succeed! Link:',
        {type: 'url', url: 'https://ci.chromium.org/ui/b/789'},
      ],
      {dismiss: false}
    );
  });

  it('disables retryFailureType when maxRetries is 0, enables when > 0, preserves across tabs, and forwards to run', () => {
    runServiceSpy.run.and.returnValue(of('https://ci.chromium.org/ui/b/999'));

    const findInput = (key: string): InputBoxSetting =>
      (component as unknown as {customSettings: () => CustomSetting[]})
        .customSettings()
        .find(s => s.key === key) as InputBoxSetting;
    const findMulti = (key: string): MultiCheckboxSetting =>
      (component as unknown as {customSettings: () => CustomSetting[]})
        .customSettings()
        .find(s => s.key === key) as MultiCheckboxSetting;

    const updateSetting = (
      updater: (s: CustomSetting) => CustomSetting
    ) => {
      const current = (
        component as unknown as {customSettings: () => CustomSetting[]}
      ).customSettings();
      (
        component as unknown as {
          onCustomSettingsChanged: (v: CustomSetting[]) => void;
        }
      ).onCustomSettingsChanged(current.map(updater));
    };

    // Initially maxRetries = 0 and retryFailureType is disabled.
    expect(findInput('maxRetries').state.value).toBe(0);
    expect(findMulti('retryFailureType').state).toEqual({
      value: [],
      disabled: true,
    });

    // Setting maxRetries to 2 enables retryFailureType.
    updateSetting(s =>
      s.key === 'maxRetries' && s.format === 'inputBox'
        ? {...s, state: {...s.state, value: 2}}
        : s
    );
    expect(findMulti('retryFailureType').state.disabled).toBeFalse();

    // Select failure types and verify tab switching preserves them.
    updateSetting(s =>
      s.key === 'retryFailureType' && s.format === 'multiCheckbox'
        ? {...s, state: {...s.state, value: ['provision', 'infra']}}
        : s
    );
    const comp = component as unknown as {
      onTabChanged: (tab: 'suite' | 'test' | 'testplan') => void;
      onDutRelatedValueChanged: (v: {[k: string]: string}) => void;
      onProvisionFormChanged: (v: unknown) => void;
      onSourceValuesChanged: (v: unknown) => void;
      onSuiteValuesChanged: (v: {suite: string; testModules: string[]}) => void;
      onRunClicked: () => void;
    };
    comp.onTabChanged('testplan');
    expect(findInput('maxRetries').state.value).toBe(2);
    expect(findMulti('retryFailureType').state).toEqual({
      value: ['provision', 'infra'],
      disabled: false,
    });
    comp.onTabChanged('suite');

    // Run forwards maxRetries and retryFailureType.
    setCheckbox('prefetch', false);
    comp.onDutRelatedValueChanged({pool: 'p', board: 'brya', model: 'redrix'});
    comp.onProvisionFormChanged({mode: 'SKIP'});
    comp.onSourceValuesChanged({
      mode: 'ANDROID_BUILD',
      buildValues: {branch: 'tb', target: 'tt', build: '15901438'},
    });
    comp.onSuiteValuesChanged({suite: 'cts', testModules: []});
    comp.onRunClicked();

    let runArg = runServiceSpy.run.calls.mostRecent()
      .args[0] as RunAndroidOSRequest;
    expect(runArg.advanceSettings.maxRetries).toBe(2);
    expect(runArg.advanceSettings.retryFailureType).toBe('provision,infra');

    // Setting maxRetries back to 0 disables retryFailureType and sends empty retryFailureType.
    updateSetting(s =>
      s.key === 'maxRetries' && s.format === 'inputBox'
        ? {...s, state: {...s.state, value: 0}}
        : s
    );
    expect(findMulti('retryFailureType').state.disabled).toBeTrue();

    comp.onRunClicked();
    runArg = runServiceSpy.run.calls.mostRecent()
      .args[0] as RunAndroidOSRequest;
    expect(runArg.advanceSettings.maxRetries).toBe(0);
    expect(runArg.advanceSettings.retryFailureType).toBe('');
  });

  it('captures maxRetries and retryFailureType through SettingsComponent DOM inputs and checkboxes', () => {
    runServiceSpy.prefetchArtifacts.and.returnValue(
      of() as Observable<PrefetchProgress>
    );
    runServiceSpy.run.and.returnValue(of('https://ci.chromium.org/ui/b/1000'));

    const comp = component as unknown as {
      onTabChanged: (tab: 'suite' | 'test' | 'testplan') => void;
      onDutRelatedValueChanged: (v: {[k: string]: string}) => void;
      onProvisionFormChanged: (v: unknown) => void;
      onSourceValuesChanged: (v: unknown) => void;
      onDriveTestModuleInputChanged: (s: string) => void;
      onAddTestClicked: () => void;
      onRunClicked: () => void;
    };

    comp.onTabChanged('test');
    comp.onDutRelatedValueChanged({
      pool: 'satlab-0wgtfqin20338367',
      board: 'brya',
      model: 'dochi',
    });
    comp.onProvisionFormChanged({mode: 'SKIP'});
    comp.onSourceValuesChanged({
      mode: 'GOOGLE_DRIVE',
      suite: 'gts',
      zipFileId: '1YEbpMVZ_0-YaKxhvtc5BddU8ct0e3f5H',
    });
    comp.onDriveTestModuleInputChanged('tradefed.gts.GtsAssistIntentTestCases');
    comp.onAddTestClicked();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const maxRetriesInput = el.querySelector('#maxRetries') as HTMLInputElement;
    expect(maxRetriesInput).not.toBeNull();
    maxRetriesInput.value = '2';
    maxRetriesInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const provCheckbox = el.querySelector(
      '#retryFailureType-provision input[type="checkbox"]'
    ) as HTMLInputElement;
    const infraCheckbox = el.querySelector(
      '#retryFailureType-infra input[type="checkbox"]'
    ) as HTMLInputElement;
    expect(provCheckbox).not.toBeNull();
    expect(provCheckbox.disabled).toBeFalse();
    provCheckbox.click();
    fixture.detectChanges();
    infraCheckbox.click();
    fixture.detectChanges();

    comp.onRunClicked();
    expect(runServiceSpy.run).toHaveBeenCalledTimes(1);
    const runArg = runServiceSpy.run.calls.mostRecent()
      .args[0] as RunAndroidOSRequest;
    expect(runArg.advanceSettings.maxRetries).toBe(2);
    expect(runArg.advanceSettings.retryFailureType).toBe('provision,infra');
  });

  it('shows mixed-branch warning for manual branches and suppresses it for pinned builds, skip provisioning, or Drive', () => {
    const comp = component as unknown as {
      onProvisionFormChanged: (v: unknown) => void;
      onSourceValuesChanged: (v: unknown) => void;
    };
    const getAlert = () =>
      fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement | null;

    comp.onProvisionFormChanged({
      mode: 'DEFAULT',
      value: {
        branch: 'arsp-26Q2-desktop-release',
        target: 'brya-userdebug',
        build: '15900000',
      },
    });

    // Recommended pinned build (suite set) suppresses the warning even when branch types differ.
    comp.onSourceValuesChanged({
      mode: 'ANDROID_BUILD',
      suite: 'cts',
      buildValues: {
        branch: 'partner-android17-tests-dev',
        target: 'test_suites_x86_64-cp2a',
        build: '16222257',
      },
    });
    fixture.detectChanges();
    expect(getAlert()).toBeNull();
    expect(androidServiceSpy.isReleaseBranch).not.toHaveBeenCalled();

    // Opting out to manual selection (no suite) shows the warning.
    comp.onSourceValuesChanged({
      mode: 'ANDROID_BUILD',
      buildValues: {
        branch: 'partner-android17-tests-dev',
        target: 'test_suites_x86_64-cp2a',
        build: '16222257',
      },
    });
    fixture.detectChanges();
    const alert = getAlert();
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain('arsp-26Q2-desktop-release');
    expect(alert!.textContent).toContain('partner-android17-tests-dev');

    // Switching to Google Drive hides the warning.
    comp.onSourceValuesChanged({
      mode: 'GOOGLE_DRIVE',
      suite: 'gts',
      zipFileId: 'drive-file-id',
    });
    fixture.detectChanges();
    expect(getAlert()).toBeNull();

    // Re-selecting manual mixed branch shows warning again, and Skip provisioning hides it.
    comp.onSourceValuesChanged({
      mode: 'ANDROID_BUILD',
      buildValues: {
        branch: 'partner-android17-tests-dev',
        target: 'test_suites_x86_64-cp2a',
        build: '16222257',
      },
    });
    fixture.detectChanges();
    expect(getAlert()).not.toBeNull();

    comp.onProvisionFormChanged({mode: 'SKIP'});
    fixture.detectChanges();
    expect(getAlert()).toBeNull();
  });
});
