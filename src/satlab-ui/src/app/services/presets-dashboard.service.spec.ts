import {TestBed} from '@angular/core/testing';
import {
  firstValueFrom,
  lastValueFrom,
  Observable,
  of,
  Subject,
  take,
  takeUntil,
  throwError,
  toArray,
} from 'rxjs';
import {IDut} from '../models/dut';
import {
  IDevicePresetsResponse,
  IDutLaunchProgress,
  ILaunchAssignmentPresetsResult,
  ILaunchPresetResult,
} from '../models/presets';
import {PresetsDashboardService} from './presets-dashboard.service';
import {SatlabRpcService} from './satlab-rpc.service';

function makeDut(
  hostname: string,
  board: string,
  model: string,
  pools: string[]
): IDut {
  return {
    address: '192.168.1.10',
    name: hostname,
    hostname,
    board,
    model,
    pools,
    poolString: pools.join(','),
    mac: 'aa:bb:cc:dd:ee:ff',
    isMauiOnly: false,
    isConnected: true,
    hasTestImage: false,
    hasAndroidDesktopImage: true,
    status: 'READY',
    isAccessible: true,
    isServoWiredCorrectly: true,
    statusHintText: '',
    ccdStatus: 'OPEN',
    testlabEnabled: '',
    dimensions: {},
    hasPermission: true,
  };
}

describe('PresetsDashboardService', () => {
  let service: PresetsDashboardService;
  let rpcSpy: jasmine.SpyObj<SatlabRpcService>;

  beforeEach(() => {
    rpcSpy = jasmine.createSpyObj<SatlabRpcService>('SatlabRpcService', [
      'getDevicePresets',
      'launchPreset',
      'launchAssignmentPresets',
      'listEnrolledDUTs',
    ]);

    TestBed.configureTestingModule({
      providers: [
        PresetsDashboardService,
        {provide: SatlabRpcService, useValue: rpcSpy},
      ],
    });
    service = TestBed.inject(PresetsDashboardService);
  });

  it('delegates getDevicePresets with forceRefresh flag', async () => {
    const response: IDevicePresetsResponse = {
      assignments: [],
      lastUpdatedTime: new Date('2026-12-01T12:00:00Z'),
      stale: false,
    };
    rpcSpy.getDevicePresets.and.resolveTo(response);

    const result = await firstValueFrom(service.getDevicePresets(true));
    expect(rpcSpy.getDevicePresets).toHaveBeenCalledWith(true);
    expect(result).toEqual(response);
  });

  it('delegates launchPreset with all parameters', async () => {
    const response: ILaunchPresetResult = {
      presetId: 'p-1',
      buildLinks: ['https://ci.chromium.org/ui/b/99'],
      cliPreview: 'satlab run ...',
      resolvedTestBuild: '',
      resolvedTestBuildName: '',
    };
    rpcSpy.launchPreset.and.resolveTo(response);

    const params = {
      assignmentId: 'a-1',
      presetId: 'p-1',
      osBuild: '15200215',
      pool: 'partner-pool',
      confirmSupplemental: true,
    };
    const result = await firstValueFrom(service.launchPreset(params));
    expect(rpcSpy.launchPreset).toHaveBeenCalledWith(params);
    expect(result).toEqual(response);
  });

  it('delegates launchAssignmentPresets', async () => {
    const response: ILaunchAssignmentPresetsResult = {
      results: [],
      errors: [],
      skippedPresetIds: ['p-labqual'],
    };
    rpcSpy.launchAssignmentPresets.and.resolveTo(response);

    const params = {
      assignmentId: 'a-1',
      selection: 'ALL' as const,
      pool: 'partner-pool',
      confirmSupplemental: false,
      testBuildOverrides: {'p-1': {testBuild: '123'}},
    };
    const result = await firstValueFrom(
      service.launchAssignmentPresets(params)
    );
    expect(rpcSpy.launchAssignmentPresets).toHaveBeenCalledWith(params);
    expect(result).toEqual(response);
  });

  it('delegates listEnrolledDuts', async () => {
    const duts = [makeDut('dut-1', 'brya', 'vell', ['pool-a'])];
    rpcSpy.listEnrolledDUTs.and.resolveTo(duts);

    const result = await firstValueFrom(service.listEnrolledDuts());
    expect(result).toEqual(duts);
  });

  it('defaults getDevicePresets forceRefresh to false', async () => {
    rpcSpy.getDevicePresets.and.resolveTo({
      assignments: [],
      lastUpdatedTime: null,
      stale: false,
    });

    await firstValueFrom(service.getDevicePresets());
    expect(rpcSpy.getDevicePresets).toHaveBeenCalledOnceWith(false);
  });

  describe('laziness', () => {
    beforeEach(() => {
      rpcSpy.getDevicePresets.and.resolveTo({
        assignments: [],
        lastUpdatedTime: null,
        stale: false,
      });
      rpcSpy.launchPreset.and.resolveTo({
        presetId: 'p-1',
        buildLinks: [],
        cliPreview: '',
        resolvedTestBuild: '',
        resolvedTestBuildName: '',
      });
      rpcSpy.launchAssignmentPresets.and.resolveTo({
        results: [],
        errors: [],
        skippedPresetIds: [],
      });
      rpcSpy.listEnrolledDUTs.and.resolveTo([]);
    });

    it('does not call the RPC until subscribed and re-invokes per subscription', async () => {
      const presets$ = service.getDevicePresets(true);
      const launch$ = service.launchPreset({assignmentId: 'a', presetId: 'p'});
      const runAll$ = service.launchAssignmentPresets({assignmentId: 'a'});
      const duts$ = service.listEnrolledDuts();

      expect(rpcSpy.getDevicePresets).not.toHaveBeenCalled();
      expect(rpcSpy.launchPreset).not.toHaveBeenCalled();
      expect(rpcSpy.launchAssignmentPresets).not.toHaveBeenCalled();
      expect(rpcSpy.listEnrolledDUTs).not.toHaveBeenCalled();

      await firstValueFrom(presets$);
      await firstValueFrom(launch$);
      await firstValueFrom(runAll$);
      await firstValueFrom(duts$);
      expect(rpcSpy.getDevicePresets).toHaveBeenCalledTimes(1);
      expect(rpcSpy.launchPreset).toHaveBeenCalledTimes(1);
      expect(rpcSpy.launchAssignmentPresets).toHaveBeenCalledTimes(1);
      expect(rpcSpy.listEnrolledDUTs).toHaveBeenCalledTimes(1);

      await firstValueFrom(presets$);
      await firstValueFrom(launch$);
      await firstValueFrom(runAll$);
      await firstValueFrom(duts$);
      expect(rpcSpy.getDevicePresets).toHaveBeenCalledTimes(2);
      expect(rpcSpy.launchPreset).toHaveBeenCalledTimes(2);
      expect(rpcSpy.launchAssignmentPresets).toHaveBeenCalledTimes(2);
      expect(rpcSpy.listEnrolledDUTs).toHaveBeenCalledTimes(2);
    });
  });

  describe('error propagation', () => {
    it('propagates getDevicePresets rejections', async () => {
      rpcSpy.getDevicePresets.and.rejectWith(new Error('presets failed'));
      await expectAsync(
        firstValueFrom(service.getDevicePresets())
      ).toBeRejectedWithError('presets failed');
    });

    it('propagates launchPreset rejections', async () => {
      rpcSpy.launchPreset.and.rejectWith(new Error('launch failed'));
      await expectAsync(
        firstValueFrom(service.launchPreset({assignmentId: 'a', presetId: 'p'}))
      ).toBeRejectedWithError('launch failed');
    });

    it('propagates launchAssignmentPresets rejections', async () => {
      rpcSpy.launchAssignmentPresets.and.rejectWith(
        new Error('run all failed')
      );
      await expectAsync(
        firstValueFrom(service.launchAssignmentPresets({assignmentId: 'a'}))
      ).toBeRejectedWithError('run all failed');
    });

    it('propagates listEnrolledDuts rejections', async () => {
      rpcSpy.listEnrolledDUTs.and.rejectWith(new Error('duts failed'));
      await expectAsync(
        firstValueFrom(service.listEnrolledDuts())
      ).toBeRejectedWithError('duts failed');
    });

    it('surfaces synchronous RPC throws as observable errors, not at call time', async () => {
      rpcSpy.getDevicePresets.and.throwError('sync boom');

      const presets$ = service.getDevicePresets();
      await expectAsync(firstValueFrom(presets$)).toBeRejectedWithError(
        'sync boom'
      );
    });
  });

  describe('getDutsForDevice', () => {
    it('tolerates null/undefined board, model, pools and status on DUTs', () => {
      const duts: IDut[] = [
        {
          ...makeDut('dut-null', 'x', 'y', []),
          board: null as unknown as string,
          model: null as unknown as string,
          pools: null as unknown as string[],
          status: null as unknown as string,
        },
        {
          ...makeDut('dut-undef', 'x', 'y', []),
          board: undefined as unknown as string,
          model: undefined as unknown as string,
          pools: undefined as unknown as string[],
          status: undefined as unknown as string,
        },
        makeDut('dut-ok', 'brya', 'vell', ['pool-a']),
      ];

      expect(
        service.getDutsForDevice(duts, 'brya', 'vell').map(d => d.hostname)
      ).toEqual(['dut-ok']);
      // Empty target board/model matches DUTs with missing metadata.
      expect(
        service.getDutsForDevice(duts, '', '').map(d => d.hostname)
      ).toEqual(['dut-null', 'dut-undef']);
      expect(service.getPoolsForDevice(duts, '', '')).toEqual([]);
    });

    it('treats null/undefined target board and model as empty', () => {
      const duts: IDut[] = [
        makeDut('dut-empty', '', '', []),
        makeDut('dut-brya', 'brya', 'vell', []),
      ];

      expect(
        service
          .getDutsForDevice(
            duts,
            null as unknown as string,
            undefined as unknown as string
          )
          .map(d => d.hostname)
      ).toEqual(['dut-empty']);
    });

    it('trims and lowercases both DUT metadata and target board/model', () => {
      const duts: IDut[] = [makeDut('dut-1', '  BRYA ', ' Vell  ', [])];

      expect(
        service.getDutsForDevice(duts, ' Brya', 'VELL ').map(d => d.hostname)
      ).toEqual(['dut-1']);
    });

    it('drops DUTs without a hostname', () => {
      const duts: IDut[] = [
        makeDut('', 'brya', 'vell', ['pool-empty']),
        {
          ...makeDut('x', 'brya', 'vell', ['pool-null']),
          hostname: null as unknown as string,
        },
        {
          ...makeDut('x', 'brya', 'vell', ['pool-undef']),
          hostname: undefined as unknown as string,
        },
        makeDut('dut-ok', 'brya', 'vell', ['pool-ok']),
      ];

      expect(
        service.getDutsForDevice(duts, 'brya', 'vell').map(d => d.hostname)
      ).toEqual(['dut-ok']);
      expect(service.getPoolsForDevice(duts, 'brya', 'vell')).toEqual([
        'pool-ok',
      ]);
    });

    it('returns a new sorted array without mutating the input', () => {
      const duts: IDut[] = [
        makeDut('dut-c', 'brya', 'vell', []),
        makeDut('dut-a', 'brya', 'vell', []),
        makeDut('dut-b', 'brya', 'vell', []),
      ];
      const original = [...duts];

      const result = service.getDutsForDevice(duts, 'brya', 'vell');

      expect(result.map(d => d.hostname)).toEqual(['dut-a', 'dut-b', 'dut-c']);
      expect(result).not.toBe(duts);
      expect(duts).toEqual(original);
    });

    it('returns an empty list when nothing matches', () => {
      expect(service.getDutsForDevice([], 'brya', 'vell')).toEqual([]);
      expect(
        service.getDutsForDevice(
          [makeDut('dut-1', 'nissa', 'craask', [])],
          'brya',
          'vell'
        )
      ).toEqual([]);
    });
  });

  describe('getPoolsForDevice', () => {
    it('trims, dedupes, drops empty pool strings, and sorts', () => {
      const duts: IDut[] = [
        makeDut('dut-1', 'brya', 'vell', [' pool-b ', 'pool-a', '', '   ']),
        makeDut('dut-2', 'brya', 'vell', ['pool-a', 'pool-b', '\tpool-c\n']),
        makeDut('dut-3', 'nissa', 'craask', ['pool-other']),
      ];

      expect(service.getPoolsForDevice(duts, 'brya', 'vell')).toEqual([
        'pool-a',
        'pool-b',
        'pool-c',
      ]);
    });

    it('returns an empty list when matching DUTs have no pools', () => {
      const duts: IDut[] = [
        makeDut('dut-1', 'brya', 'vell', []),
        makeDut('dut-2', 'brya', 'vell', ['', ' ']),
      ];

      expect(service.getPoolsForDevice(duts, 'brya', 'vell')).toEqual([]);
    });

    it('keeps pool names case-sensitive', () => {
      const duts: IDut[] = [makeDut('dut-1', 'brya', 'vell', ['Pool', 'pool'])];

      expect(service.getPoolsForDevice(duts, 'brya', 'vell').sort()).toEqual(
        ['Pool', 'pool'].sort()
      );
    });
  });

  describe('launchPresetSequentially', () => {
    function deferred<T>() {
      let resolve!: (value: T) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return {promise, resolve, reject};
    }

    it('emits an empty list and completes immediately when dutHostnames is empty', async () => {
      const emissions = await lastValueFrom(
        service
          .launchPresetSequentially({assignmentId: 'a-1', presetId: 'p-lq'}, [])
          .pipe(toArray())
      );

      expect(emissions).toEqual([[]]);
      expect(rpcSpy.launchPreset).not.toHaveBeenCalled();
    });

    it('does not launch until subscribed and runs one DUT at a time', async () => {
      const d1 = deferred<ILaunchPresetResult>();
      const d2 = deferred<ILaunchPresetResult>();
      rpcSpy.launchPreset.and.returnValues(d1.promise, d2.promise);

      const snapshots: Array<readonly IDutLaunchProgress[]> = [];
      let completed = false;
      const obs$ = service.launchPresetSequentially(
        {assignmentId: 'a-1', presetId: 'p-lq', osBuild: '15200215'},
        ['dut-1', 'dut-2']
      );

      expect(rpcSpy.launchPreset).not.toHaveBeenCalled();

      const sub = obs$.subscribe({
        next: rows => snapshots.push(rows),
        complete: () => {
          completed = true;
        },
      });

      expect(snapshots).toEqual([
        [
          {dutHostname: 'dut-1', state: 'pending'},
          {dutHostname: 'dut-2', state: 'pending'},
        ],
        [
          {dutHostname: 'dut-1', state: 'launching'},
          {dutHostname: 'dut-2', state: 'pending'},
        ],
      ]);
      expect(rpcSpy.launchPreset).toHaveBeenCalledTimes(1);
      expect(rpcSpy.launchPreset).toHaveBeenCalledWith({
        assignmentId: 'a-1',
        presetId: 'p-lq',
        osBuild: '15200215',
        dutHostname: 'dut-1',
      });

      const res1: ILaunchPresetResult = {
        presetId: 'p-lq',
        buildLinks: ['https://ci.chromium.org/ui/b/1'],
        cliPreview: 'shivas labqual dut-1',
        resolvedTestBuild: '',
        resolvedTestBuildName: '',
      };
      d1.resolve(res1);
      await Promise.resolve();
      await Promise.resolve();

      expect(snapshots[2]).toEqual([
        {dutHostname: 'dut-1', state: 'launched', result: res1},
        {dutHostname: 'dut-2', state: 'pending'},
      ]);
      expect(snapshots[3]).toEqual([
        {dutHostname: 'dut-1', state: 'launched', result: res1},
        {dutHostname: 'dut-2', state: 'launching'},
      ]);
      expect(rpcSpy.launchPreset).toHaveBeenCalledTimes(2);
      expect(rpcSpy.launchPreset).toHaveBeenCalledWith({
        assignmentId: 'a-1',
        presetId: 'p-lq',
        osBuild: '15200215',
        dutHostname: 'dut-2',
      });
      expect(completed).toBeFalse();

      const res2: ILaunchPresetResult = {
        presetId: 'p-lq',
        buildLinks: ['https://ci.chromium.org/ui/b/2'],
        cliPreview: 'shivas labqual dut-2',
        resolvedTestBuild: '',
        resolvedTestBuildName: '',
      };
      d2.resolve(res2);
      await Promise.resolve();
      await Promise.resolve();

      expect(snapshots[4]).toEqual([
        {dutHostname: 'dut-1', state: 'launched', result: res1},
        {dutHostname: 'dut-2', state: 'launched', result: res2},
      ]);
      expect(completed).toBeTrue();
      sub.unsubscribe();
    });

    it('continues after an ordinary DUT failure and records extracted error message', async () => {
      const res2: ILaunchPresetResult = {
        presetId: 'p-lq',
        buildLinks: ['https://ci.chromium.org/ui/b/2'],
        cliPreview: 'shivas labqual dut-2',
        resolvedTestBuild: '',
        resolvedTestBuildName: '',
      };
      rpcSpy.launchPreset.and.returnValues(
        Promise.reject({code: 4, message: 'deadline exceeded'}),
        Promise.resolve(res2)
      );

      const emissions = await lastValueFrom(
        service
          .launchPresetSequentially({assignmentId: 'a-1', presetId: 'p-lq'}, [
            'dut-1',
            'dut-2',
          ])
          .pipe(toArray())
      );

      expect(rpcSpy.launchPreset).toHaveBeenCalledTimes(2);
      expect(emissions[emissions.length - 1]).toEqual([
        {
          dutHostname: 'dut-1',
          state: 'failed',
          error:
            'Request timed out. Jobs may still be starting \u2014 check View Jobs before relaunching.',
          errorDetail: 'deadline exceeded',
        },
        {dutHostname: 'dut-2', state: 'launched', result: res2},
      ]);
    });

    it('treats a supplemental error after confirmation as an ordinary failure and keeps going', async () => {
      const res2: ILaunchPresetResult = {
        presetId: 'p-lq',
        buildLinks: ['https://ci.chromium.org/ui/b/2'],
        cliPreview: 'shivas labqual dut-2',
        resolvedTestBuild: '',
        resolvedTestBuildName: '',
      };
      rpcSpy.launchPreset.and.returnValues(
        Promise.reject({
          code: 9,
          message:
            'supplemental confirmation required for completed assignment',
        }),
        Promise.resolve(res2)
      );

      const emissions = await lastValueFrom(
        service
          .launchPresetSequentially(
            {assignmentId: 'a-1', presetId: 'p-lq', confirmSupplemental: true},
            ['dut-1', 'dut-2']
          )
          .pipe(toArray())
      );

      expect(rpcSpy.launchPreset).toHaveBeenCalledTimes(2);
      expect(emissions[emissions.length - 1]).toEqual([
        {
          dutHostname: 'dut-1',
          state: 'failed',
          error: "Couldn't launch on this DUT. See Technical details.",
          errorDetail:
            'supplemental confirmation required for completed assignment',
        },
        {dutHostname: 'dut-2', state: 'launched', result: res2},
      ]);
    });

    it('stops immediately on supplemental-confirmation error without launching remaining DUTs', async () => {
      const res1: ILaunchPresetResult = {
        presetId: 'p-lq',
        buildLinks: ['https://ci.chromium.org/ui/b/1'],
        cliPreview: 'shivas labqual dut-1',
        resolvedTestBuild: '',
        resolvedTestBuildName: '',
      };
      rpcSpy.launchPreset.and.returnValues(
        Promise.resolve(res1),
        Promise.reject({
          code: 9,
          message:
            'supplemental confirmation required for completed assignment',
        }),
        Promise.resolve(res1)
      );

      const emissions = await lastValueFrom(
        service
          .launchPresetSequentially({assignmentId: 'a-1', presetId: 'p-lq'}, [
            'dut-1',
            'dut-2',
            'dut-3',
          ])
          .pipe(toArray())
      );

      expect(rpcSpy.launchPreset).toHaveBeenCalledTimes(2);
      expect(emissions[emissions.length - 1]).toEqual([
        {dutHostname: 'dut-1', state: 'launched', result: res1},
        {
          dutHostname: 'dut-2',
          state: 'failed',
          error: 'Extra run needs confirmation.',
          supplementalRequired: true,
        },
        {dutHostname: 'dut-3', state: 'pending'},
      ]);
    });

    it('stops launching when unsubscribed mid-flight or synchronously', async () => {
      // Unsubscribe synchronously during initial pending emission.
      await lastValueFrom(
        service
          .launchPresetSequentially({assignmentId: 'a-1', presetId: 'p-lq'}, [
            'dut-1',
          ])
          .pipe(take(1))
      );
      expect(rpcSpy.launchPreset).not.toHaveBeenCalled();

      // Unsubscribe synchronously during the first 'launching' emission.
      await lastValueFrom(
        service
          .launchPresetSequentially({assignmentId: 'a-1', presetId: 'p-lq'}, [
            'dut-1',
            'dut-2',
          ])
          .pipe(take(2))
      );
      expect(rpcSpy.launchPreset).not.toHaveBeenCalled();

      // Unsubscribe while first call is in flight (resolves after unsubscribe).
      const d1 = deferred<ILaunchPresetResult>();
      rpcSpy.launchPreset.and.returnValue(d1.promise);
      const snapshots: Array<readonly IDutLaunchProgress[]> = [];
      const sub2 = service
        .launchPresetSequentially({assignmentId: 'a-1', presetId: 'p-lq'}, [
          'dut-1',
          'dut-2',
        ])
        .subscribe(rows => snapshots.push(rows));
      sub2.unsubscribe();
      d1.resolve({
        presetId: 'p-lq',
        buildLinks: [],
        cliPreview: '',
        resolvedTestBuild: '',
        resolvedTestBuildName: '',
      });
      await Promise.resolve();
      await Promise.resolve();
      expect(rpcSpy.launchPreset).toHaveBeenCalledTimes(1);
      expect(snapshots.length).toBe(2);

      // Unsubscribe while a call is in flight (rejects after unsubscribe).
      const d2 = deferred<ILaunchPresetResult>();
      rpcSpy.launchPreset.and.returnValue(d2.promise);
      const sub3 = service
        .launchPresetSequentially({assignmentId: 'a-1', presetId: 'p-lq'}, [
          'dut-1',
          'dut-2',
        ])
        .subscribe(() => {});
      sub3.unsubscribe();
      d2.reject(new Error('boom'));
      await Promise.resolve();
      await Promise.resolve();
      expect(rpcSpy.launchPreset).toHaveBeenCalledTimes(2);

      // Unsubscribe during emission of the last DUT's completion.
      rpcSpy.launchPreset.and.resolveTo({
        presetId: 'p-lq',
        buildLinks: [],
        cliPreview: '',
        resolvedTestBuild: '',
        resolvedTestBuildName: '',
      });
      let completedAfterUnsub = false;
      const obs4$ = service.launchPresetSequentially(
        {assignmentId: 'a-1', presetId: 'p-lq'},
        ['dut-1']
      );
      const sub4 = obs4$.subscribe({
        next: rows => {
          if (rows[0].state === 'launched') {
            sub4.unsubscribe();
          }
        },
        complete: () => {
          completedAfterUnsub = true;
        },
      });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      expect(completedAfterUnsub).toBeFalse();
    });

    it('unsubscribes the pending second step when the first step settles synchronously', () => {
      const res1: ILaunchPresetResult = {
        presetId: 'p-lq',
        buildLinks: [],
        cliPreview: '',
        resolvedTestBuild: '',
        resolvedTestBuildName: '',
      };
      const step2$ = new Subject<ILaunchPresetResult>();
      spyOn(service, 'launchPreset').and.returnValues(
        of(res1),
        step2$.asObservable()
      );

      const snapshots: Array<readonly IDutLaunchProgress[]> = [];
      const sub = service
        .launchPresetSequentially({assignmentId: 'a-1', presetId: 'p-lq'}, [
          'dut-1',
          'dut-2',
        ])
        .subscribe(rows => snapshots.push(rows));

      expect(step2$.observed).toBeTrue();
      sub.unsubscribe();
      expect(step2$.observed).toBeFalse();
      expect(snapshots[snapshots.length - 1]).toEqual([
        {dutHostname: 'dut-1', state: 'launched', result: res1},
        {dutHostname: 'dut-2', state: 'launching'},
      ]);

      // Also when step 1 errors synchronously before pending step 2.
      const step2AfterErr$ = new Subject<ILaunchPresetResult>();
      (service.launchPreset as jasmine.Spy).and.returnValues(
        throwError(() => new Error('dut-1 failed')),
        step2AfterErr$.asObservable()
      );
      const subAfterErr = service
        .launchPresetSequentially({assignmentId: 'a-1', presetId: 'p-lq'}, [
          'dut-1',
          'dut-2',
        ])
        .subscribe(() => {});
      expect(step2AfterErr$.observed).toBeTrue();
      subAfterErr.unsubscribe();
      expect(step2AfterErr$.observed).toBeFalse();

      // And when outer subscription is cancelled synchronously inside subscribe.
      const stop$ = new Subject<void>();
      let innerCleaned = false;
      (service.launchPreset as jasmine.Spy).and.returnValue(
        new Observable<ILaunchPresetResult>(() => {
          stop$.next();
          return () => {
            innerCleaned = true;
          };
        })
      );
      service
        .launchPresetSequentially({assignmentId: 'a-1', presetId: 'p-lq'}, [
          'dut-1',
        ])
        .pipe(takeUntil(stop$))
        .subscribe(() => {});
      expect(innerCleaned).toBeTrue();

      // And when outer subscription is cancelled synchronously inside a later step.
      const step1$ = new Subject<ILaunchPresetResult>();
      const stopLater$ = new Subject<void>();
      let step2Cleaned = false;
      (service.launchPreset as jasmine.Spy).and.returnValues(
        step1$.asObservable(),
        new Observable<ILaunchPresetResult>(() => {
          stopLater$.next();
          return () => {
            step2Cleaned = true;
          };
        })
      );
      service
        .launchPresetSequentially({assignmentId: 'a-1', presetId: 'p-lq'}, [
          'dut-1',
          'dut-2',
        ])
        .pipe(takeUntil(stopLater$))
        .subscribe(() => {});
      step1$.next(res1);
      step1$.complete();
      expect(step2Cleaned).toBeTrue();
    });
  });
});
