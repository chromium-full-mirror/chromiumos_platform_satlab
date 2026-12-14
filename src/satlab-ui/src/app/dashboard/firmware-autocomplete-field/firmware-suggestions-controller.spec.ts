import {DestroyRef} from '@angular/core';
import {of, Subject, throwError} from 'rxjs';
import {PresetFirmwareSuggestionsService} from '../../services/preset-firmware-suggestions.service';
import {
  FirmwareSuggestionsController,
  INITIAL_FIRMWARE_SUGGESTIONS_STATE,
} from './firmware-suggestions-controller';

describe('FirmwareSuggestionsController', () => {
  let service: jasmine.SpyObj<PresetFirmwareSuggestionsService>;
  let destroyCallbacks: Array<() => void>;
  let controller: FirmwareSuggestionsController;

  beforeEach(() => {
    service = jasmine.createSpyObj<PresetFirmwareSuggestionsService>(
      'PresetFirmwareSuggestionsService',
      ['listFirmwareMilestones', 'listFirmwareVersions']
    );
    destroyCallbacks = [];
    const destroyRef = {
      onDestroy: (cb: () => void) => {
        destroyCallbacks.push(cb);
        return () => {};
      },
    } as unknown as DestroyRef;
    controller = new FirmwareSuggestionsController(service, destroyRef);
  });

  afterEach(() => {
    for (const cb of destroyCallbacks) {
      cb();
    }
  });

  it('auto-selects the newest milestone and cancels stale version loads via switchMap on A->B switch', () => {
    const m135$ = new Subject<string[]>();
    const m134$ = new Subject<string[]>();
    service.listFirmwareMilestones.and.returnValue(of(['135', '134']));
    service.listFirmwareVersions.and.callFake((_b, _m, milestone) =>
      milestone === '135' ? m135$ : m134$
    );

    controller.updateDevice('brya', 'vell');
    expect(controller.state().enabled).toBeTrue();
    expect(controller.state().milestones).toEqual(['135', '134']);
    expect(controller.state().activeMilestone).toBe('135');
    expect(controller.state().loadingVersions).toBeTrue();

    // Switch to M134 before M135 settles; M135 must be unsubscribed and ignored.
    expect(controller.selectMilestone('134')).toBeTrue();
    expect(controller.state().activeMilestone).toBe('134');
    expect(controller.state().loadingVersions).toBeTrue();

    m135$.next(['15217.999.0']);
    m135$.complete();
    expect(controller.state().versions).toEqual([]);
    expect(controller.state().loadingVersions).toBeTrue();

    m134$.next(['15217.400.0', '15217.399.0']);
    m134$.complete();
    expect(controller.state().versions).toEqual(['15217.400.0', '15217.399.0']);
    expect(controller.state().loadingVersions).toBeFalse();
  });

  it('ignores duplicate device updates and same-milestone selections', () => {
    service.listFirmwareMilestones.and.returnValue(of(['135', '134']));
    service.listFirmwareVersions.and.returnValue(of(['15217.500.0']));

    controller.updateDevice(' brya ', ' vell ');
    controller.updateDevice('brya', 'vell');
    expect(service.listFirmwareMilestones).toHaveBeenCalledTimes(1);
    expect(controller.selectMilestone('135')).toBeFalse();
    expect(controller.selectMilestone('  ')).toBeFalse();
    expect(service.listFirmwareVersions).toHaveBeenCalledTimes(1);
  });

  it('retries only the failed step (milestones or active milestone versions)', () => {
    let milestoneCalls = 0;
    service.listFirmwareMilestones.and.callFake(() => {
      milestoneCalls++;
      return milestoneCalls === 1
        ? throwError(() => new Error('creds'))
        : of(['135']);
    });
    let versionCalls = 0;
    service.listFirmwareVersions.and.callFake(() => {
      versionCalls++;
      return versionCalls === 1
        ? throwError(() => new Error('timeout'))
        : of(['15217.500.0']);
    });

    controller.updateDevice('brya', 'vell');
    expect(controller.state().milestonesError).toBeTrue();
    expect(service.listFirmwareVersions).not.toHaveBeenCalled();

    // First retry reloads milestones -> loads versions (which fails).
    controller.retry();
    expect(controller.state().milestonesError).toBeFalse();
    expect(controller.state().versionsError).toBeTrue();
    expect(service.listFirmwareMilestones).toHaveBeenCalledTimes(2);
    expect(service.listFirmwareVersions).toHaveBeenCalledTimes(1);

    // Second retry reloads ONLY versions, not milestones.
    controller.retry();
    expect(service.listFirmwareMilestones).toHaveBeenCalledTimes(2);
    expect(service.listFirmwareVersions).toHaveBeenCalledTimes(2);
    expect(controller.state().versionsError).toBeFalse();
    expect(controller.state().versions).toEqual(['15217.500.0']);
  });

  it('toggles picker only when multiple milestones exist', () => {
    service.listFirmwareMilestones.and.returnValue(of(['135']));
    service.listFirmwareVersions.and.returnValue(of(['15217.500.0']));
    controller.updateDevice('brya', 'vell');

    controller.togglePicker();
    expect(controller.state().pickerOpen).toBeFalse();

    service.listFirmwareMilestones.and.returnValue(of(['135', '134']));
    controller.updateDevice('nissa', 'nivviks');
    controller.togglePicker();
    expect(controller.state().pickerOpen).toBeTrue();
    controller.togglePicker();
    expect(controller.state().pickerOpen).toBeFalse();
  });

  it('resets state cleanly when board or model becomes blank', () => {
    service.listFirmwareMilestones.and.returnValue(of(['135']));
    service.listFirmwareVersions.and.returnValue(of(['15217.500.0']));

    controller.updateDevice('brya', 'vell');
    expect(controller.state().enabled).toBeTrue();

    controller.updateDevice('', 'vell');
    expect(controller.state()).toEqual(INITIAL_FIRMWARE_SUGGESTIONS_STATE);
  });
});
