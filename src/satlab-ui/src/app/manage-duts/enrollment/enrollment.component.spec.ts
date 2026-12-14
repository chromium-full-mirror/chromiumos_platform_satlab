import {CUSTOM_ELEMENTS_SCHEMA, NO_ERRORS_SCHEMA} from '@angular/core';
import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import {FormsModule, ReactiveFormsModule} from '@angular/forms';
import {MatButtonModule} from '@angular/material/button';
import {MatDialog} from '@angular/material/dialog';
import {MatSlideToggleModule} from '@angular/material/slide-toggle';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {of} from 'rxjs';

import {ClickDetectorDirective} from '../../click-detector.directive';
import {DutEnrollmentWizardComponent} from '../../dialogs/dut-enrollment-wizard/dut-enrollment-wizard.component';
import {IDut} from '../../models/dut';
import {INotification} from '../../models/notification';
import {AndroidService} from '../../services/android.service';
import {DevicesService} from '../../services/devices.service';
import {NotificationService} from '../../services/notification.service';
import {SatlabRpcService} from '../../services/satlab-rpc.service';
import {EnrollmentComponent} from './enrollment.component';

function makeEnrolledDut(hostname: string, address = '192.168.1.10'): IDut {
  return {
    address,
    name: hostname,
    hostname,
    board: 'brya',
    model: 'vell',
    pools: [],
    poolString: '',
    mac: '00:11:22:33:44:55',
    servoSerial: 'SERVOV4P1-S-1',
    isMauiOnly: false,
    isConnected: true,
    hasTestImage: true,
    hasAndroidDesktopImage: false,
    status: '',
    isAccessible: true,
    isServoWiredCorrectly: true,
    statusHintText: '',
    ccdStatus: 'Opened',
    testlabEnabled: '',
    dimensions: {},
    hasPermission: true,
  };
}

function makeUnenrolledDut(address = '192.168.1.20'): IDut {
  return {
    ...makeEnrolledDut('', address),
    name: '',
    hostname: '',
  };
}

describe('EnrollmentComponent', () => {
  let component: EnrollmentComponent;
  let fixture: ComponentFixture<EnrollmentComponent>;
  let notification: NotificationService;
  let latestNotifications: INotification[];
  let mockRpcService: jasmine.SpyObj<
    Pick<SatlabRpcService, 'repairDuts' | 'taskBuildLink' | 'deleteDUTs'>
  >;
  let mockDevicesService: jasmine.SpyObj<Pick<DevicesService, 'updateDevices'>>;
  let mockDialog: jasmine.SpyObj<Pick<MatDialog, 'open'>>;

  function getButton(label: string): HTMLButtonElement {
    const buttons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button')
    );
    const match = buttons.find(b => b.textContent?.includes(label));
    if (!match) {
      throw new Error(`Button with label "${label}" not found`);
    }
    return match;
  }

  function getOSRestrictionOptions(): HTMLAnchorElement[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('a')
    );
  }

  beforeEach(async () => {
    mockRpcService = jasmine.createSpyObj('SatlabRpcService', [
      'repairDuts',
      'taskBuildLink',
      'deleteDUTs',
    ]);
    mockDevicesService = jasmine.createSpyObj('DevicesService', [
      'updateDevices',
    ]);
    mockDialog = jasmine.createSpyObj('MatDialog', ['open']);
    mockDialog.open.and.returnValue({
      afterClosed: () => of(null),
    } as never);

    await TestBed.configureTestingModule({
      declarations: [EnrollmentComponent],
      imports: [
        FormsModule,
        ReactiveFormsModule,
        MatButtonModule,
        MatSlideToggleModule,
        NoopAnimationsModule,
        ClickDetectorDirective,
      ],
      providers: [
        {provide: SatlabRpcService, useValue: mockRpcService},
        {provide: DevicesService, useValue: mockDevicesService},
        {
          provide: AndroidService,
          useValue: jasmine.createSpyObj('AndroidService', ['runLabqual']),
        },
        {provide: MatDialog, useValue: mockDialog},
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA, NO_ERRORS_SCHEMA],
    }).compileComponents();

    notification = TestBed.inject(NotificationService);
    latestNotifications = [];
    notification.notification$.subscribe(n => {
      latestNotifications = n;
    });

    fixture = TestBed.createComponent(EnrollmentComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('DUT Enrollment Wizard button', () => {
    it('is enabled when no DUTs are selected', () => {
      expect(getButton('DUT Enrollment Wizard').disabled).toBeFalse();
    });

    it('is enabled when only unenrolled DUTs are selected', () => {
      component['onDUTsSelectionChanged']([
        makeUnenrolledDut('192.168.1.20'),
        makeUnenrolledDut('192.168.1.21'),
      ]);
      fixture.detectChanges();

      expect(getButton('DUT Enrollment Wizard').disabled).toBeFalse();
    });

    it('is disabled when an enrolled DUT is selected', () => {
      component['onDUTsSelectionChanged']([makeEnrolledDut('satlab-0wg-dut1')]);
      fixture.detectChanges();

      expect(getButton('DUT Enrollment Wizard').disabled).toBeTrue();
    });

    it('is disabled when both enrolled and unenrolled DUTs are selected', () => {
      component['onDUTsSelectionChanged']([
        makeEnrolledDut('satlab-0wg-dut1'),
        makeUnenrolledDut('192.168.1.20'),
      ]);
      fixture.detectChanges();

      expect(getButton('DUT Enrollment Wizard').disabled).toBeTrue();
    });

    it('is disabled while loading even with no DUTs selected', () => {
      component.loading = true;
      fixture.detectChanges();

      expect(getButton('DUT Enrollment Wizard').disabled).toBeTrue();
    });

    it('opens the wizard when only unenrolled DUTs are selected and ignores when enrolled DUT is selected', () => {
      const unenrolled = makeUnenrolledDut('192.168.1.20');
      component['onDUTsSelectionChanged']([unenrolled]);
      component['onOpenEnrollmentWizard']();

      expect(mockDialog.open).toHaveBeenCalledWith(
        DutEnrollmentWizardComponent,
        jasmine.objectContaining({
          data: jasmine.objectContaining({selectedDUTs: [unenrolled]}),
        })
      );

      mockDialog.open.calls.reset();
      component['onDUTsSelectionChanged']([makeEnrolledDut('satlab-0wg-dut1')]);
      component['onOpenEnrollmentWizard']();

      expect(mockDialog.open).not.toHaveBeenCalled();
    });
  });

  describe('Unenroll Selected button', () => {
    it('is disabled when no DUTs are selected', () => {
      expect(getButton('Unenroll Selected').disabled).toBeTrue();
    });

    it('is disabled when only unenrolled DUTs are selected', () => {
      component['onDUTsSelectionChanged']([makeUnenrolledDut('192.168.1.20')]);
      fixture.detectChanges();

      expect(getButton('Unenroll Selected').disabled).toBeTrue();
    });

    it('is disabled when both enrolled and unenrolled DUTs are selected', () => {
      component['onDUTsSelectionChanged']([
        makeEnrolledDut('satlab-0wg-dut1'),
        makeUnenrolledDut('192.168.1.20'),
      ]);
      fixture.detectChanges();

      expect(getButton('Unenroll Selected').disabled).toBeTrue();
    });

    it('is enabled when only enrolled DUTs are selected', () => {
      component['onDUTsSelectionChanged']([
        makeEnrolledDut('satlab-0wg-dut1', '192.168.1.10'),
        makeEnrolledDut('satlab-0wg-dut2', '192.168.1.11'),
      ]);
      fixture.detectChanges();

      expect(getButton('Unenroll Selected').disabled).toBeFalse();
    });

    it('is disabled while loading even with enrolled DUTs selected', () => {
      component['onDUTsSelectionChanged']([makeEnrolledDut('satlab-0wg-dut1')]);
      component.loading = true;
      fixture.detectChanges();

      expect(getButton('Unenroll Selected').disabled).toBeTrue();
    });

    it('does not call deleteDUTs if an unenrolled DUT is included in selection', () => {
      component['onDUTsSelectionChanged']([
        makeEnrolledDut('satlab-0wg-dut1'),
        makeUnenrolledDut('192.168.1.20'),
      ]);
      component['onUnEnrollClicked']();

      expect(mockRpcService.deleteDUTs).not.toHaveBeenCalled();
    });

    it('calls deleteDUTs when only enrolled DUTs are selected', fakeAsync(() => {
      mockRpcService.deleteDUTs.and.resolveTo({
        pass: ['satlab-0wg-dut1'],
        fail: [],
      });
      component['onDUTsSelectionChanged']([makeEnrolledDut('satlab-0wg-dut1')]);
      component['onUnEnrollClicked']();
      tick();

      expect(mockRpcService.deleteDUTs).toHaveBeenCalledWith([
        'satlab-0wg-dut1',
      ]);
    }));
  });

  describe('Set OS Restriction dropdown', () => {
    it('is disabled and closed when no DUTs are selected', () => {
      expect(getButton('Set OS Restriction').disabled).toBeTrue();
      expect(getOSRestrictionOptions().length).toBe(0);
    });

    it('closes and disables the dropdown when the selected DUT is deselected', () => {
      const dut = makeEnrolledDut('satlab-0wg-dut1');
      component['onDUTsSelectionChanged']([dut]);
      fixture.detectChanges();

      const btn = getButton('Set OS Restriction');
      expect(btn.disabled).toBeFalse();

      btn.click();
      fixture.detectChanges();
      expect(getOSRestrictionOptions().length).toBe(3);

      // Deselect the DUT while the dropdown is open.
      component['onDUTsSelectionChanged']([]);
      fixture.detectChanges();

      expect(btn.disabled).toBeTrue();
      expect(getOSRestrictionOptions().length).toBe(0);

      // Re-selecting a DUT must keep the dropdown closed until clicked again.
      component['onDUTsSelectionChanged']([dut]);
      fixture.detectChanges();

      expect(btn.disabled).toBeFalse();
      expect(getOSRestrictionOptions().length).toBe(0);
    });

    it('closes the dropdown when clicking outside', () => {
      component['onDUTsSelectionChanged']([makeEnrolledDut('satlab-0wg-dut1')]);
      fixture.detectChanges();

      getButton('Set OS Restriction').click();
      fixture.detectChanges();
      expect(getOSRestrictionOptions().length).toBe(3);

      document.body.click();
      fixture.detectChanges();
      expect(getOSRestrictionOptions().length).toBe(0);
    });

    it('closes the dropdown when loading starts', () => {
      component['onDUTsSelectionChanged']([makeEnrolledDut('satlab-0wg-dut1')]);
      fixture.detectChanges();

      getButton('Set OS Restriction').click();
      fixture.detectChanges();
      expect(getOSRestrictionOptions().length).toBe(3);

      component.loading = true;
      fixture.detectChanges();
      expect(getOSRestrictionOptions().length).toBe(0);

      component.loading = false;
      fixture.detectChanges();
      expect(getOSRestrictionOptions().length).toBe(0);
    });

    it('updates OS restriction and closes the dropdown when an option is clicked', fakeAsync(() => {
      mockDevicesService.updateDevices.and.returnValue(of({} as never));
      component['onDUTsSelectionChanged']([makeEnrolledDut('satlab-0wg-dut1')]);
      fixture.detectChanges();

      getButton('Set OS Restriction').click();
      fixture.detectChanges();

      const androidOption = getOSRestrictionOptions().find(
        a => a.textContent?.includes('Android only')
      );
      expect(androidOption).toBeDefined();
      androidOption!.click();
      tick();
      fixture.detectChanges();

      expect(mockDevicesService.updateDevices).toHaveBeenCalledWith(
        'satlab-0wg-dut1',
        {OSRestriction: 'ANDROID_ONLY'}
      );
      expect(getOSRestrictionOptions().length).toBe(0);
    }));

    it('closes dropdown without calling updateDevices when only unenrolled DUT is selected', () => {
      component['onDUTsSelectionChanged']([makeUnenrolledDut('192.168.1.20')]);
      fixture.detectChanges();

      getButton('Set OS Restriction').click();
      fixture.detectChanges();
      expect(getOSRestrictionOptions().length).toBe(3);

      getOSRestrictionOptions()[0].click();
      fixture.detectChanges();

      expect(mockDevicesService.updateDevices).not.toHaveBeenCalled();
      expect(getOSRestrictionOptions().length).toBe(0);
    });
  });

  it('hides Scheduke Swarming URL and polls TaskBuildLink on repair', fakeAsync(() => {
    const hostname = 'satlab-0wg-dut1';
    const schedukeUrl =
      'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:satlab-0wg-dut1-123&st=1000';
    const expectedBuildUrl =
      'https://ci.chromium.org/p/chromeos/builders/external-4-crostest/repair/b8664892129559008945';

    component['selectedDUTs'].set([makeEnrolledDut(hostname)]);
    mockRpcService.repairDuts.and.resolveTo([
      {
        hostname,
        buildLink: schedukeUrl,
        taskLink: '',
        isSuccess: true,
      },
    ]);
    mockRpcService.taskBuildLink.and.resolveTo({
      buildLink: expectedBuildUrl,
      isReady: true,
    });

    component['onRepairClicked']();
    tick();

    expect(latestNotifications.length).toBe(1);
    expect(latestNotifications[0].message).toBe(
      `Repair ${hostname} scheduled. Waiting for LUCI build link...`
    );

    tick(2000);
    tick();

    expect(mockRpcService.taskBuildLink).toHaveBeenCalledWith(schedukeUrl);
    expect(latestNotifications.length).toBe(1);
    expect(latestNotifications[0].message).toEqual([
      `Repair ${hostname} succeeded: `,
      {type: 'url', url: expectedBuildUrl},
    ]);
  }));

  it('shows direct Buildbucket URL immediately without polling on repair', fakeAsync(() => {
    const hostname = 'satlab-0wg-dut1';
    const directUrl =
      'https://ci.chromium.org/p/chromeos/builders/labpack_runner/repair/b12345';

    component['selectedDUTs'].set([makeEnrolledDut(hostname)]);
    mockRpcService.repairDuts.and.resolveTo([
      {
        hostname,
        buildLink: directUrl,
        taskLink: '',
        isSuccess: true,
      },
    ]);

    component['onRepairClicked']();
    tick();

    expect(mockRpcService.taskBuildLink).not.toHaveBeenCalled();
    expect(latestNotifications.length).toBe(1);
    expect(latestNotifications[0].message).toEqual([
      `Repair ${hostname} succeeded: `,
      {type: 'url', url: directUrl},
    ]);
  }));
});
