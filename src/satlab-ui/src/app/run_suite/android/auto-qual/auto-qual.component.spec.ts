import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  flushMicrotasks,
} from '@angular/core/testing';
import {RouterTestingModule} from '@angular/router/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {of, throwError} from 'rxjs';
import {AndroidService} from 'app/services/android.service';
import {SatlabRpcService} from 'app/services/satlab-rpc.service';
import {NotificationService} from 'app/services/notification.service';
import {
  CancelTestEffortResponse,
  CreateTestEffortResponse,
  ListTestEffortsResponse,
  TestEffort,
} from 'app/services/satlabrpc_pb';

import {AutoQualComponent, Status} from './auto-qual.component';

describe('AutoQualComponent', () => {
  let component: AutoQualComponent;
  let fixture: ComponentFixture<AutoQualComponent>;
  let androidServiceSpy: jasmine.SpyObj<AndroidService>;
  let notificationSpy: jasmine.SpyObj<NotificationService>;

  beforeEach(() => {
    androidServiceSpy = jasmine.createSpyObj('AndroidService', [
      'listTestEfforts',
      'createTestEffort',
      'cancelTestEffort',
      'validateBuild',
      'listBranches',
      'listTargets',
      'listBuilds',
      'isReleaseBranch',
    ]);
    androidServiceSpy.listBranches.and.returnValue(of([]));
    androidServiceSpy.listTargets.and.returnValue(of([]));
    androidServiceSpy.listBuilds.and.returnValue(of([]));
    androidServiceSpy.isReleaseBranch.and.callFake((branch: string) =>
      of(branch.includes('release'))
    );
    androidServiceSpy.listTestEfforts.and.returnValue(
      of(new ListTestEffortsResponse())
    );
    androidServiceSpy.createTestEffort.and.returnValue(
      of(new CreateTestEffortResponse().setId('effort-1'))
    );

    const rpcServiceSpy = jasmine.createSpyObj('SatlabRpcService', [
      'listEnrolledDUTs',
    ]);
    rpcServiceSpy.listEnrolledDUTs.and.returnValue(Promise.resolve([]));

    notificationSpy = jasmine.createSpyObj('NotificationService', [
      'info',
      'error',
    ]);

    TestBed.configureTestingModule({
      imports: [AutoQualComponent, RouterTestingModule, NoopAnimationsModule],
      providers: [
        {provide: AndroidService, useValue: androidServiceSpy},
        {provide: SatlabRpcService, useValue: rpcServiceSpy},
        {provide: NotificationService, useValue: notificationSpy},
      ],
    });
    fixture = TestBed.createComponent(AutoQualComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should enforce min 1 and max 8 firmware rows', () => {
    const comp = component as unknown as {
      firmwareRowsSignal: () => {target: string; type: string; version: string}[];
      onAddFirmwareRowClicked: () => void;
      onRemoveFirmwareRowClicked: (index: number) => void;
    };

    expect(comp.firmwareRowsSignal().length).toBe(1);

    // Cannot delete the last remaining row
    comp.onRemoveFirmwareRowClicked(0);
    expect(comp.firmwareRowsSignal().length).toBe(1);

    // Add rows up to the max of 8
    for (let i = 0; i < 10; i++) {
      comp.onAddFirmwareRowClicked();
    }
    expect(comp.firmwareRowsSignal().length).toBe(8);

    // Can delete when > 1 row
    comp.onRemoveFirmwareRowClicked(7);
    expect(comp.firmwareRowsSignal().length).toBe(7);
  });

  it('should validate firmware version format and duplicate target/type pairs', () => {
    const comp = component as unknown as {
      isFirmwareVersionEnabledSignal: {set: (v: boolean) => void};
      firmwareRowsSignal: {
        set: (v: {target: string; type: string; version: string}[]) => void;
      };
      firmwareRowErrors: () => string[];
      isFirmwareValid: () => boolean;
    };

    comp.isFirmwareVersionEnabledSignal.set(true);

    // Blank version is valid
    comp.firmwareRowsSignal.set([{target: 'ap', type: 'ro', version: ''}]);
    expect(comp.isFirmwareValid()).toBeTrue();

    // Invalid version format
    comp.firmwareRowsSignal.set([{target: 'ap', type: 'ro', version: '1.2'}]);
    expect(comp.isFirmwareValid()).toBeFalse();
    expect(comp.firmwareRowErrors()[0]).toContain('major.minor.patch');

    // Valid version format
    comp.firmwareRowsSignal.set([
      {target: 'ap', type: 'ro', version: '16759.22.0'},
    ]);
    expect(comp.isFirmwareValid()).toBeTrue();

    // Duplicate (target, type) combination
    comp.firmwareRowsSignal.set([
      {target: 'ap', type: 'ro', version: '16759.22.0'},
      {target: 'ap', type: 'ro', version: '16759.23.0'},
    ]);
    expect(comp.isFirmwareValid()).toBeFalse();
    expect(comp.firmwareRowErrors()[0]).toContain('Duplicate');
  });

  it('should forward non-empty firmware rows to createTestEffort', () => {
    const comp = component as unknown as {
      boardSignal: {set: (v: string) => void};
      modelSignal: {set: (v: string) => void};
      branchSignal: {set: (v: string) => void};
      boardTargetSignal: {set: (v: string) => void};
      testTargetSignal: {set: (v: string) => void};
      poolSignal: {set: (v: string) => void};
      buildSignal: {set: (v: string) => void};
      validBuildSignal: {set: (v: string) => void};
      testplanSignal: {set: (v: string) => void};
      isFirmwareVersionEnabledSignal: {set: (v: boolean) => void};
      firmwareRowsSignal: {
        set: (v: {target: string; type: string; version: string}[]) => void;
      };
      onScheduleClicked: () => void;
    };

    comp.boardSignal.set('tanjiro');
    comp.modelSignal.set('sapphire');
    comp.branchSignal.set('arsp-26Q3-desktop-release');
    comp.boardTargetSignal.set('sapphire-userdebug');
    comp.testTargetSignal.set('test_suites_x86_64');
    comp.poolSignal.set('satlab-pool');
    comp.buildSignal.set('12345');
    comp.validBuildSignal.set('12345');
    comp.testplanSignal.set('dts/avs/firmware');
    comp.isFirmwareVersionEnabledSignal.set(true);
    comp.firmwareRowsSignal.set([
      {target: 'ap', type: 'ro', version: '16759.22.0'},
      {target: 'ap', type: 'rw', version: '16759.22.0'},
      {target: 'ec', type: 'ro', version: ''},
    ]);

    comp.onScheduleClicked();

    expect(androidServiceSpy.createTestEffort).toHaveBeenCalledWith(
      jasmine.objectContaining({
        firmwareConfigs: [
          {target: 'ap', type: 'ro', major: 16759, minor: 22, patch: 0},
          {target: 'ap', type: 'rw', major: 16759, minor: 22, patch: 0},
        ],
      })
    );
  });

  describe('test effort list', () => {
    const CASES: Array<[TestEffort.State, Status, boolean]> = [
      [TestEffort.State.STATE_UNSPECIFIED, Status.UNKNOWN, false],
      [TestEffort.State.CREATED, Status.WAITING_TO_START, false],
      [TestEffort.State.QUEUED, Status.WAITING_TO_START, false],
      [TestEffort.State.INCOMPLETE, Status.TESTING, false],
      [TestEffort.State.UNREPORTED, Status.TESTING, false],
      [TestEffort.State.RUNNING, Status.TESTING, false],
      [TestEffort.State.BLOCKED, Status.NEEDS_YOUR_ACTION, false],
      [TestEffort.State.INVESTIGATING, Status.GOOGLE_INVESTIGATING, false],
      [TestEffort.State.SUCCEEDED, Status.PASSED, true],
      [TestEffort.State.NOT_APPLICABLE, Status.PASSED, true],
      [TestEffort.State.FAILED, Status.FAILED, true],
      [TestEffort.State.CANCEL_REQUESTED, Status.STOPPING, true],
      [TestEffort.State.CANCELLED, Status.STOPPED, true],
      [TestEffort.State.CANCEL_FAILED, Status.STOP_FAILED, false],
    ];

    CASES.forEach(([state, expectedStatus, cancelDisabled]) => {
      it(`should show state ${state} as ${expectedStatus}`, () => {
        const effort = new TestEffort()
          .setId('effort-1')
          .setState(state)
          .setStatusMessage('A status message');
        androidServiceSpy.listTestEfforts.and.returnValue(
          of(new ListTestEffortsResponse().setEffortsList([effort]))
        );

        const comp = component as unknown as TestComponent;
        comp.onReloadTestRecordsClicked();

        const record = comp.testRecords()[0];
        expect(record.status).toEqual({
          status: expectedStatus,
          message: 'A status message',
        });
        expect(record.actions[0].isDisabled).toBe(cancelDisabled);
      });
    });

    it('should show an unknown state as Unknown and keep Cancel enabled', () => {
      const effort = new TestEffort()
        .setId('effort-1')
        .setState(99 as TestEffort.State);
      androidServiceSpy.listTestEfforts.and.returnValue(
        of(new ListTestEffortsResponse().setEffortsList([effort]))
      );

      const comp = component as unknown as TestComponent;
      comp.onReloadTestRecordsClicked();

      const record = comp.testRecords()[0];
      expect(record.status.status).toBe(Status.UNKNOWN);
      expect(record.actions[0].isDisabled).toBeFalse();
    });

    it('should leave firmware columns empty when firmware_configs is absent', () => {
      const effort = new TestEffort().setId('effort-empty');
      androidServiceSpy.listTestEfforts.and.returnValue(
        of(new ListTestEffortsResponse().setEffortsList([effort]))
      );

      const comp = component as unknown as TestComponent;
      comp.onReloadTestRecordsClicked();

      const record = comp.testRecords()[0];
      expect(record.apRo).toEqual({str: ''});
      expect(record.apRw).toEqual({str: ''});
      expect(record.ecRo).toEqual({str: ''});
      expect(record.ecRw).toEqual({str: ''});
      expect(record.gscRo).toEqual({str: ''});
      expect(record.gscRw).toEqual({str: ''});
      expect(record.fpmcuRo).toEqual({str: ''});
      expect(record.fpmcuRw).toEqual({str: ''});
    });

    it('should extract merged and separate firmware configs including GSC generation', () => {
      const apMerged = new TestEffort.FirmwareConfig()
        .setFirmwareTarget(
          new TestEffort.FirmwareTarget().setAp(
            new TestEffort.FirmwareTestEffortVersion()
              .setMajorVersion(16759)
              .setMinorVersion(22)
              .setPatchNumber(0)
          )
        )
        .setFirmwareTypesList([
          TestEffort.FirmwareType.FIRMWARE_TYPE_READ_ONLY,
          TestEffort.FirmwareType.FIRMWARE_TYPE_READ_WRITE,
        ]);
      const ecRo = new TestEffort.FirmwareConfig()
        .setFirmwareTarget(
          new TestEffort.FirmwareTarget().setEc(
            new TestEffort.FirmwareTestEffortVersion()
              .setMajorVersion(16765)
              .setMinorVersion(2)
              .setPatchNumber(20)
          )
        )
        .setFirmwareTypesList([
          TestEffort.FirmwareType.FIRMWARE_TYPE_READ_ONLY,
        ]);
      const ecRw = new TestEffort.FirmwareConfig()
        .setFirmwareTarget(
          new TestEffort.FirmwareTarget().setEc(
            new TestEffort.FirmwareTestEffortVersion()
              .setMajorVersion(16765)
              .setMinorVersion(2)
              .setPatchNumber(21)
          )
        )
        .setFirmwareTypesList([
          TestEffort.FirmwareType.FIRMWARE_TYPE_READ_WRITE,
        ]);
      const gscRo = new TestEffort.FirmwareConfig()
        .setFirmwareTarget(
          new TestEffort.FirmwareTarget().setGsc(
            new TestEffort.GscTestEffortVersion()
              .setMajorVersion(0)
              .setMinorVersion(24)
              .setGeneration(1)
          )
        )
        .setFirmwareTypesList([
          TestEffort.FirmwareType.FIRMWARE_TYPE_READ_ONLY,
        ]);
      const gscRw = new TestEffort.FirmwareConfig()
        .setFirmwareTarget(
          new TestEffort.FirmwareTarget().setGsc(
            new TestEffort.GscTestEffortVersion()
              .setMajorVersion(0)
              .setMinorVersion(24)
              .setGeneration(2)
          )
        )
        .setFirmwareTypesList([
          TestEffort.FirmwareType.FIRMWARE_TYPE_READ_WRITE,
        ]);
      const fpmcuRw = new TestEffort.FirmwareConfig()
        .setFirmwareTarget(
          new TestEffort.FirmwareTarget().setFpmcu(
            new TestEffort.FirmwareTestEffortVersion()
              .setMajorVersion(2)
              .setMinorVersion(3)
              .setPatchNumber(4)
          )
        )
        .setFirmwareTypesList([
          TestEffort.FirmwareType.FIRMWARE_TYPE_READ_WRITE,
          TestEffort.FirmwareType.FIRMWARE_TYPE_UNSPECIFIED,
        ]);

      const effort = new TestEffort()
        .setId('effort-fw')
        .setFirmwareConfigsList([
          apMerged,
          ecRo,
          ecRw,
          gscRo,
          gscRw,
          fpmcuRw,
        ]);
      androidServiceSpy.listTestEfforts.and.returnValue(
        of(new ListTestEffortsResponse().setEffortsList([effort]))
      );

      const comp = component as unknown as TestComponent;
      comp.onReloadTestRecordsClicked();

      const record = comp.testRecords()[0];
      expect(record.apRo).toEqual({str: '16759.22.0'});
      expect(record.apRw).toEqual({str: '16759.22.0'});
      expect(record.ecRo).toEqual({str: '16765.2.20'});
      expect(record.ecRw).toEqual({str: '16765.2.21'});
      expect(record.gscRo).toEqual({str: '0.24.1'});
      expect(record.gscRw).toEqual({str: '0.24.2'});
      expect(record.fpmcuRo).toEqual({str: ''});
      expect(record.fpmcuRw).toEqual({str: '2.3.4'});
    });

    it('should hide all firmware columns by default and allow toggling them', () => {
      const comp = component as unknown as TestComponent;
      const cols = comp.displayedColumns();
      for (const fwCol of [
        'apRo',
        'apRw',
        'ecRo',
        'ecRw',
        'gscRo',
        'gscRw',
        'fpmcuRo',
        'fpmcuRw',
      ]) {
        expect(cols).not.toContain(fwCol);
      }

      comp.onColumnClicked('apRo');
      comp.onColumnClicked('gscRw');
      expect(comp.displayedColumns()).toContain('apRo');
      expect(comp.displayedColumns()).toContain('gscRw');
    });
  });

  describe('cancel', () => {
    beforeEach(() => {
      spyOn(window, 'confirm').and.returnValue(true);
      androidServiceSpy.listTestEfforts.calls.reset();
    });

    it('should request cancellation and reload the list', fakeAsync(() => {
      androidServiceSpy.cancelTestEffort.and.returnValue(
        of(new CancelTestEffortResponse())
      );

      (component as unknown as TestComponent).onCancelActionClicked(
        'effort-1'
      );
      flushMicrotasks();

      expect(androidServiceSpy.cancelTestEffort).toHaveBeenCalledWith(
        'effort-1'
      );
      expect(notificationSpy.info).toHaveBeenCalledWith(
        'Cancellation of test effort effort-1 requested.',
        {dismiss: true}
      );
      expect(androidServiceSpy.listTestEfforts).toHaveBeenCalled();
    }));

    it('should show the error and reload the list', fakeAsync(() => {
      androidServiceSpy.cancelTestEffort.and.returnValue(
        throwError(() => 'FAILED_PRECONDITION')
      );

      (component as unknown as TestComponent).onCancelActionClicked(
        'effort-1'
      );
      flushMicrotasks();

      expect(notificationSpy.error).toHaveBeenCalledWith(
        'Cancel Test Effort failed: FAILED_PRECONDITION',
        {dismiss: false}
      );
      expect(androidServiceSpy.listTestEfforts).toHaveBeenCalled();
    }));
  });

  it('should show mixed-branch warning only when cross-branch mixes release and non-release', () => {
    const comp = component as unknown as {
      branchSignal: {set: (v: string) => void};
      isCrossBranchSignal: {set: (v: boolean) => void};
      testBranchSignal: {set: (v: string) => void};
    };

    comp.branchSignal.set('arsp-26Q3-desktop-release');
    comp.isCrossBranchSignal.set(true);
    comp.testBranchSignal.set('partner-android17-tests-dev');
    fixture.detectChanges();

    const alert = fixture.nativeElement.querySelector(
      '[role="alert"]'
    ) as HTMLElement | null;
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain('arsp-26Q3-desktop-release');
    expect(alert!.textContent).toContain('partner-android17-tests-dev');

    // Toggling off separate test build hides the warning.
    comp.isCrossBranchSignal.set(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
  });
});

/** Protected members of AutoQualComponent used by the tests. */
interface TestComponent {
  onReloadTestRecordsClicked: () => void;
  onCancelActionClicked: (recordId: string) => void;
  onColumnClicked: (col: string) => void;
  displayedColumns: () => string[];
  testRecords: () => Array<{
    apRo: {str: string};
    apRw: {str: string};
    ecRo: {str: string};
    ecRw: {str: string};
    gscRo: {str: string};
    gscRw: {str: string};
    fpmcuRo: {str: string};
    fpmcuRw: {str: string};
    status: {status: Status; message?: string};
    actions: Array<{isDisabled: boolean}>;
  }>;
}
