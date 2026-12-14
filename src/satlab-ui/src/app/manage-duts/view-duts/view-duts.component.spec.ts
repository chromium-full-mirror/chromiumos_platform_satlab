import {
  CUSTOM_ELEMENTS_SCHEMA,
  NO_ERRORS_SCHEMA,
  SimpleChange,
} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MatDialog} from '@angular/material/dialog';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';

import {IDut} from '../../models/dut';
import {SatlabRpcService} from '../../services/satlab-rpc.service';
import {ViewDutsComponent} from './view-duts.component';

function makeDut(hostname: string, address = '192.168.1.10'): IDut {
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
    status: 'ready',
    isAccessible: true,
    isServoWiredCorrectly: true,
    statusHintText: '',
    ccdStatus: 'Opened',
    testlabEnabled: '',
    dimensions: {},
    hasPermission: true,
  };
}

describe('ViewDutsComponent', () => {
  let component: ViewDutsComponent;
  let fixture: ComponentFixture<ViewDutsComponent>;
  let mockRpcService: jasmine.SpyObj<
    Pick<SatlabRpcService, 'listBoards' | 'listModels'>
  >;

  beforeEach(async () => {
    mockRpcService = jasmine.createSpyObj('SatlabRpcService', [
      'listBoards',
      'listModels',
    ]);
    mockRpcService.listBoards.and.resolveTo(['brya']);
    mockRpcService.listModels.and.resolveTo(['vell']);

    await TestBed.configureTestingModule({
      declarations: [ViewDutsComponent],
      imports: [NoopAnimationsModule],
      providers: [
        {provide: SatlabRpcService, useValue: mockRpcService},
        {
          provide: MatDialog,
          useValue: jasmine.createSpyObj('MatDialog', ['open']),
        },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA, NO_ERRORS_SCHEMA],
    })
      .overrideTemplate(ViewDutsComponent, '')
      .compileComponents();

    fixture = TestBed.createComponent(ViewDutsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('emits empty selection when selected DUT disappears on DUTs refresh', () => {
    const dut1 = makeDut('satlab-0wg-dut1', '192.168.1.10');
    const dut2 = makeDut('satlab-0wg-dut2', '192.168.1.11');
    const emitted: IDut[][] = [];
    component.selectDUTs.subscribe(s => emitted.push(s));

    component.DUTs = [dut1, dut2];
    component.ngOnChanges({
      DUTs: new SimpleChange(undefined, [dut1, dut2], true),
    });

    component['onDUTCheckboxChanged'](component['duts'][0]);
    expect(emitted[emitted.length - 1]).toEqual([dut1]);
    expect(component['selectionCount']).toBe(1);

    // Refresh DUT list without dut1.
    component.DUTs = [dut2];
    component.ngOnChanges({
      DUTs: new SimpleChange([dut1, dut2], [dut2], false),
    });

    expect(component['selectionCount']).toBe(0);
    expect(component['allSelected']).toBeFalse();
    expect(emitted[emitted.length - 1]).toEqual([]);
  });

  it('emits updated selection once when selected DUTs remain after DUTs refresh', () => {
    const dut1 = makeDut('satlab-0wg-dut1', '192.168.1.10');
    const dut2 = makeDut('satlab-0wg-dut2', '192.168.1.11');
    const emitted: IDut[][] = [];
    component.selectDUTs.subscribe(s => emitted.push(s));

    component.DUTs = [dut1, dut2];
    component.ngOnChanges({
      DUTs: new SimpleChange(undefined, [dut1, dut2], true),
    });

    component['onDUTCheckboxChanged'](component['duts'][0]);
    component['onDUTCheckboxChanged'](component['duts'][1]);
    emitted.length = 0;

    const refreshed1 = makeDut('satlab-0wg-dut1', '192.168.1.10');
    const refreshed2 = makeDut('satlab-0wg-dut2', '192.168.1.11');
    component.DUTs = [refreshed1, refreshed2];
    component.ngOnChanges({
      DUTs: new SimpleChange([dut1, dut2], [refreshed1, refreshed2], false),
    });

    expect(emitted.length).toBe(1);
    expect(emitted[0].map(d => d.hostname)).toEqual([
      'satlab-0wg-dut1',
      'satlab-0wg-dut2',
    ]);
    expect(component['selectionCount']).toBe(2);
    expect(component['allSelected']).toBeTrue();
  });
});
