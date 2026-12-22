import {TestBed} from '@angular/core/testing';
import {Timestamp} from 'google-protobuf/google/protobuf/timestamp_pb';
import {
  ILaunchAssignmentPresetsParams,
  ILaunchPresetParams,
  IResolvePresetTestBuildsParams,
} from '../models/presets';
import {
  LAUNCH_PRESET_RPC_TIMEOUT_MS,
  PRESETS_RPC_TIMEOUT_MS,
  RESOLVE_TEST_BUILDS_RPC_TIMEOUT_MS,
  RUN_ALL_RPC_TIMEOUT_MS,
  SatlabRpcService,
  deadlineMetadata,
} from './satlab-rpc.service';
import {
  AndroidBuildInput,
  AssignmentView,
  GetDevicePresetsRequest,
  GetDevicePresetsResponse,
  LaunchAssignmentPresetsRequest,
  LaunchAssignmentPresetsResponse,
  LaunchPresetRequest,
  LaunchPresetResponse,
  PresetTestBuildResolution,
  PresetView,
  ResolvedTestBuild,
  ResolvePresetTestBuildsRequest,
  ResolvePresetTestBuildsResponse,
  TaskBuildLinkRequest,
  TaskBuildLinkResponse,
  TestSource,
} from './satlabrpc_pb';

type Metadata = {[key: string]: string};

interface PresetsClientSpy {
  getDevicePresets: jasmine.Spy<
    (
      req: GetDevicePresetsRequest,
      metadata: Metadata
    ) => Promise<GetDevicePresetsResponse>
  >;
  launchPreset: jasmine.Spy<
    (
      req: LaunchPresetRequest,
      metadata: Metadata
    ) => Promise<LaunchPresetResponse>
  >;
  launchAssignmentPresets: jasmine.Spy<
    (
      req: LaunchAssignmentPresetsRequest,
      metadata: Metadata
    ) => Promise<LaunchAssignmentPresetsResponse>
  >;
  resolvePresetTestBuilds: jasmine.Spy<
    (
      req: ResolvePresetTestBuildsRequest,
      metadata: Metadata
    ) => Promise<ResolvePresetTestBuildsResponse>
  >;
  taskBuildLink: jasmine.Spy<
    (
      req: TaskBuildLinkRequest,
      metadata: Metadata
    ) => Promise<TaskBuildLinkResponse>
  >;
}

const NOW_MS = 1_700_000_000_000;

describe('SatlabRpcService presets RPCs', () => {
  let service: SatlabRpcService;
  let client: PresetsClientSpy;

  beforeEach(() => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(NOW_MS));

    TestBed.configureTestingModule({providers: [SatlabRpcService]});
    service = TestBed.inject(SatlabRpcService);
    client = jasmine.createSpyObj<PresetsClientSpy>('client', [
      'getDevicePresets',
      'launchPreset',
      'launchAssignmentPresets',
      'resolvePresetTestBuilds',
      'taskBuildLink',
    ]);
    (service as unknown as {client: unknown}).client = client;
  });

  afterEach(() => {
    jasmine.clock().uninstall();
  });

  describe('timeout constants and deadlineMetadata', () => {
    it('exposes the expected timeouts', () => {
      expect(PRESETS_RPC_TIMEOUT_MS).toBe(60_000);
      expect(LAUNCH_PRESET_RPC_TIMEOUT_MS).toBe(300_000);
      expect(RUN_ALL_RPC_TIMEOUT_MS).toBe(300_000);
      expect(RESOLVE_TEST_BUILDS_RPC_TIMEOUT_MS).toBe(60_000);
    });

    it('builds an absolute stringified deadline from Date.now()', () => {
      expect(deadlineMetadata(1234)).toEqual({
        deadline: String(NOW_MS + 1234),
      });
      expect(deadlineMetadata(0)).toEqual({deadline: String(NOW_MS)});
    });
  });

  describe('getDevicePresets', () => {
    beforeEach(() => {
      client.getDevicePresets.and.resolveTo(new GetDevicePresetsResponse());
    });

    it('defaults forceRefresh to false', async () => {
      await service.getDevicePresets();

      expect(client.getDevicePresets).toHaveBeenCalledTimes(1);
      const [req] = client.getDevicePresets.calls.mostRecent().args;
      expect(req).toBeInstanceOf(GetDevicePresetsRequest);
      expect(req.getForceRefresh()).toBeFalse();
    });

    it('passes forceRefresh=true through', async () => {
      await service.getDevicePresets(true);

      const [req] = client.getDevicePresets.calls.mostRecent().args;
      expect(req.getForceRefresh()).toBeTrue();
    });

    it('sends a PRESETS_RPC_TIMEOUT_MS deadline', async () => {
      await service.getDevicePresets();

      const [, metadata] = client.getDevicePresets.calls.mostRecent().args;
      expect(metadata).toEqual({
        deadline: String(NOW_MS + PRESETS_RPC_TIMEOUT_MS),
      });
    });

    it('computes the deadline at call time', async () => {
      jasmine.clock().mockDate(new Date(NOW_MS + 5_000));
      await service.getDevicePresets();

      const [, metadata] = client.getDevicePresets.calls.mostRecent().args;
      expect(metadata.deadline).toBe(
        String(NOW_MS + 5_000 + PRESETS_RPC_TIMEOUT_MS)
      );
    });

    it('maps the response proto', async () => {
      const updated = new Date('2026-12-01T10:00:00Z');
      client.getDevicePresets.and.resolveTo(
        new GetDevicePresetsResponse()
          .setStale(true)
          .setLastUpdatedTime(Timestamp.fromDate(updated))
          .setAssignmentsList([
            new AssignmentView()
              .setAssignmentId('a-1')
              .setState('ACTIVE')
              .setBoard('brya')
              .setModel('vell')
              .setPresetsList([
                new PresetView()
                  .setPresetId('p-1')
                  .setTab(PresetView.Tab.LABQUAL)
                  .setTestBuild(PresetView.TestBuild.REQUIRED)
                  .setRequiresOsBuild(true)
                  .setOsTarget('brya-trunk_staging-userdebug')
                  .setTestBranch('git_main-xts')
                  .setTestTarget('test_suites_x86_64')
                  .setFirmwareVersion('15217.400.0'),
              ]),
          ])
      );

      const result = await service.getDevicePresets();

      expect(result.stale).toBeTrue();
      expect(result.lastUpdatedTime?.getTime()).toBe(updated.getTime());
      expect(result.assignments.length).toBe(1);
      expect(result.assignments[0].assignmentId).toBe('a-1');
      expect(result.assignments[0].board).toBe('brya');
      expect(result.assignments[0].presets[0]).toEqual(
        jasmine.objectContaining({
          presetId: 'p-1',
          tab: 'LABQUAL',
          testBuild: 'REQUIRED',
          requiresOsBuild: true,
          osTarget: 'brya-trunk_staging-userdebug',
          testBranch: 'git_main-xts',
          testTarget: 'test_suites_x86_64',
          firmwareVersion: '15217.400.0',
        })
      );
    });

    it('maps an empty response', async () => {
      expect(await service.getDevicePresets()).toEqual({
        assignments: [],
        lastUpdatedTime: null,
        stale: false,
      });
    });

    it('propagates RPC rejections', async () => {
      client.getDevicePresets.and.rejectWith(new Error('unavailable'));

      await expectAsync(service.getDevicePresets()).toBeRejectedWithError(
        'unavailable'
      );
    });
  });

  describe('launchPreset', () => {
    const minimal: ILaunchPresetParams = {
      assignmentId: 'a-1',
      presetId: 'p-1',
    };

    beforeEach(() => {
      client.launchPreset.and.resolveTo(new LaunchPresetResponse());
    });

    function lastRequest(): LaunchPresetRequest {
      return client.launchPreset.calls.mostRecent().args[0];
    }

    it('defaults optional fields for a minimal request', async () => {
      await service.launchPreset(minimal);

      const req = lastRequest();
      expect(req).toBeInstanceOf(LaunchPresetRequest);
      expect(req.getAssignmentId()).toBe('a-1');
      expect(req.getPresetId()).toBe('p-1');
      expect(req.getOsBuild()).toBe('');
      expect(req.getDutHostname()).toBe('');
      expect(req.getTestBuild()).toBe('');
      expect(req.getTestTarget()).toBe('');
      expect(req.getPool()).toBe('');
      expect(req.getConfirmSupplemental()).toBeFalse();
      expect(req.getFirmwareVersion()).toBe('');
    });

    it('sets every provided field', async () => {
      await service.launchPreset({
        assignmentId: 'a-2',
        presetId: 'p-2',
        osBuild: '15200215',
        dutHostname: 'dut-1',
        testBuild: 'R120-1234.0.0',
        pool: 'partner-pool',
        confirmSupplemental: true,
        firmwareVersion: '15217.500.0',
      });

      const req = lastRequest();
      expect(req.getAssignmentId()).toBe('a-2');
      expect(req.getPresetId()).toBe('p-2');
      expect(req.getOsBuild()).toBe('15200215');
      expect(req.getDutHostname()).toBe('dut-1');
      expect(req.getTestBuild()).toBe('R120-1234.0.0');
      expect(req.getTestSource()).toBe(TestSource.TEST_SOURCE_UNSPECIFIED);
      expect(req.getPool()).toBe('partner-pool');
      expect(req.getConfirmSupplemental()).toBeTrue();
      expect(req.getFirmwareVersion()).toBe('15217.500.0');
    });

    it('serializes source and target only with an explicit test build', async () => {
      const params: ILaunchPresetParams = {
        ...minimal,
        testTarget: ' test_suites_arm64 ',
        testSource: 'android_build',
      };
      await service.launchPreset({...params, testBuild: ' 123 '});
      const req = LaunchPresetRequest.deserializeBinary(
        lastRequest().serializeBinary()
      );
      expect(req.getTestBuild()).toBe('123');
      expect(req.getTestTarget()).toBe('test_suites_arm64');
      expect(req.getTestSource()).toBe(TestSource.TEST_SOURCE_ANDROID_BUILD);

      await service.launchPreset({...params, testBuild: ' '});
      expect(lastRequest().getTestBuild()).toBe('');
      expect(lastRequest().getTestTarget()).toBe('');
      expect(lastRequest().getTestSource()).toBe(
        TestSource.TEST_SOURCE_UNSPECIFIED
      );
    });

    it('maps undefined dutHostname to an empty string', async () => {
      await service.launchPreset({...minimal, dutHostname: undefined});

      expect(lastRequest().getDutHostname()).toBe('');
    });

    it('coerces confirmSupplemental to a boolean', async () => {
      const cases: ReadonlyArray<[unknown, boolean]> = [
        [undefined, false],
        [null, false],
        [false, false],
        [0, false],
        [true, true],
        [1, true],
      ];
      for (const [input, expected] of cases) {
        await service.launchPreset({
          ...minimal,
          confirmSupplemental: input as boolean,
        });
        expect(lastRequest().getConfirmSupplemental())
          .withContext(String(input))
          .toBe(expected);
      }
    });

    it('always sends a fixed LAUNCH_PRESET_RPC_TIMEOUT_MS deadline', async () => {
      await service.launchPreset(minimal);

      const [, metadata] = client.launchPreset.calls.mostRecent().args;
      expect(metadata).toEqual({
        deadline: String(NOW_MS + LAUNCH_PRESET_RPC_TIMEOUT_MS),
      });

      await service.launchPreset({
        ...minimal,
        dutHostname: 'dut-1',
      });
      const [, labqualMeta] = client.launchPreset.calls.mostRecent().args;
      expect(labqualMeta).toEqual({
        deadline: String(NOW_MS + LAUNCH_PRESET_RPC_TIMEOUT_MS),
      });
    });

    it('maps the response proto', async () => {
      client.launchPreset.and.resolveTo(
        new LaunchPresetResponse()
          .setPresetId('p-1')
          .setBuildLinksList(['https://ci.chromium.org/ui/b/1'])
          .setCliPreview('satlab run -suite cts')
          .setResolvedTestBuild('15300001')
          .setResolvedTestBuildName('android-cts-15.zip')
      );

      expect(await service.launchPreset(minimal)).toEqual({
        presetId: 'p-1',
        buildLinks: ['https://ci.chromium.org/ui/b/1'],
        cliPreview: 'satlab run -suite cts',
        resolvedTestBuild: '15300001',
        resolvedTestBuildName: 'android-cts-15.zip',
      });
    });

    it('propagates RPC rejections', async () => {
      client.launchPreset.and.rejectWith(new Error('launch failed'));

      await expectAsync(service.launchPreset(minimal)).toBeRejectedWithError(
        'launch failed'
      );
    });
  });

  describe('launchAssignmentPresets', () => {
    const minimal: ILaunchAssignmentPresetsParams = {assignmentId: 'a-1'};

    beforeEach(() => {
      client.launchAssignmentPresets.and.resolveTo(
        new LaunchAssignmentPresetsResponse()
      );
    });

    function lastRequest(): LaunchAssignmentPresetsRequest {
      return client.launchAssignmentPresets.calls.mostRecent().args[0];
    }

    it('defaults selection to ALL and optional fields to empty', async () => {
      await service.launchAssignmentPresets(minimal);

      const req = lastRequest();
      expect(req).toBeInstanceOf(LaunchAssignmentPresetsRequest);
      expect(req.getAssignmentId()).toBe('a-1');
      expect(req.getSelection()).toBe(
        LaunchAssignmentPresetsRequest.Selection.ALL
      );
      expect(req.getOsBuild()).toBe('');
      expect(req.getPool()).toBe('');
      expect(req.getConfirmSupplemental()).toBeFalse();
      expect(req.getPresetIdsList()).toEqual([]);
      expect(req.getTestBuildOverridesMap().getLength()).toBe(0);
    });

    it('serializes only nonempty, trimmed per-preset test builds', async () => {
      await service.launchAssignmentPresets({
        ...minimal,
        testBuildOverrides: {
          a: {
            testBuild: ' 123 ',
            testTarget: ' test_suites_arm64 ',
            testSource: 'android_build',
          },
          b: {testBuild: ''},
          c: {
            testBuild: '  ',
            testTarget: 'unused',
            testSource: 'android_build',
          },
          d: {testBuild: 'drive-file', testSource: 'drive_archive'},
        },
      });

      const builds = LaunchAssignmentPresetsRequest.deserializeBinary(
        lastRequest().serializeBinary()
      ).getTestBuildOverridesMap();
      expect(builds.getLength()).toBe(2);
      expect(builds.get('a')?.getTestBuild()).toBe('123');
      expect(builds.get('a')?.getTestTarget()).toBe('test_suites_arm64');
      expect(builds.get('a')?.getTestSource()).toBe(
        TestSource.TEST_SOURCE_ANDROID_BUILD
      );
      expect(builds.get('d')?.getTestBuild()).toBe('drive-file');
      expect(builds.get('d')?.getTestTarget()).toBe('');
      expect(builds.get('d')?.getTestSource()).toBe(
        TestSource.TEST_SOURCE_DRIVE_ARCHIVE
      );
    });

    it('maps undefined presetIds to an empty list', async () => {
      await service.launchAssignmentPresets({...minimal, presetIds: undefined});

      expect(lastRequest().getPresetIdsList()).toEqual([]);
    });

    it('sends an explicit presetIds subset in order', async () => {
      await service.launchAssignmentPresets({
        ...minimal,
        presetIds: ['p-3', 'p-1'],
      });

      expect(lastRequest().getPresetIdsList()).toEqual(['p-3', 'p-1']);
    });

    it('defensively copies presetIds', async () => {
      const presetIds = ['p-1'];
      await service.launchAssignmentPresets({...minimal, presetIds});

      presetIds.push('p-2');
      presetIds[0] = 'mutated';

      expect(lastRequest().getPresetIdsList()).toEqual(['p-1']);
    });

    it('maps explicit ALL selection', async () => {
      await service.launchAssignmentPresets({...minimal, selection: 'ALL'});

      expect(lastRequest().getSelection()).toBe(
        LaunchAssignmentPresetsRequest.Selection.ALL
      );
    });

    it('sets every provided field including PENDING_AND_INCOMPLETE', async () => {
      await service.launchAssignmentPresets({
        assignmentId: 'a-2',
        selection: 'PENDING_AND_INCOMPLETE',
        osBuild: '15200215',
        confirmSupplemental: true,
        pool: 'partner-pool',
        presetIds: ['p-1', 'p-2'],
      });

      const req = lastRequest();
      expect(req.getAssignmentId()).toBe('a-2');
      expect(req.getSelection()).toBe(
        LaunchAssignmentPresetsRequest.Selection.PENDING_AND_INCOMPLETE
      );
      expect(req.getOsBuild()).toBe('15200215');
      expect(req.getConfirmSupplemental()).toBeTrue();
      expect(req.getPool()).toBe('partner-pool');
      expect(req.getPresetIdsList()).toEqual(['p-1', 'p-2']);
    });

    it('coerces confirmSupplemental to a boolean', async () => {
      const cases: ReadonlyArray<[unknown, boolean]> = [
        [undefined, false],
        [null, false],
        ['', false],
        [true, true],
        ['yes', true],
      ];
      for (const [input, expected] of cases) {
        await service.launchAssignmentPresets({
          ...minimal,
          confirmSupplemental: input as boolean,
        });
        expect(lastRequest().getConfirmSupplemental())
          .withContext(String(input))
          .toBe(expected);
      }
    });

    it('sends a RUN_ALL_RPC_TIMEOUT_MS deadline', async () => {
      await service.launchAssignmentPresets(minimal);

      const [, metadata] =
        client.launchAssignmentPresets.calls.mostRecent().args;
      expect(metadata).toEqual({
        deadline: String(NOW_MS + RUN_ALL_RPC_TIMEOUT_MS),
      });
    });

    it('maps the response proto', async () => {
      client.launchAssignmentPresets.and.resolveTo(
        new LaunchAssignmentPresetsResponse()
          .setResultsList([
            new LaunchPresetResponse()
              .setPresetId('p-1')
              .setBuildLinksList(['https://ci.chromium.org/ui/b/1'])
              .setCliPreview('satlab run'),
          ])
          .setErrorsList(['p-2: pool empty'])
          .setSkippedPresetIdsList(['p-labqual'])
      );

      expect(await service.launchAssignmentPresets(minimal)).toEqual({
        results: [
          {
            presetId: 'p-1',
            buildLinks: ['https://ci.chromium.org/ui/b/1'],
            cliPreview: 'satlab run',
            resolvedTestBuild: '',
            resolvedTestBuildName: '',
          },
        ],
        errors: ['p-2: pool empty'],
        skippedPresetIds: ['p-labqual'],
      });
    });

    it('propagates RPC rejections', async () => {
      client.launchAssignmentPresets.and.rejectWith(
        new Error('deadline exceeded')
      );

      await expectAsync(
        service.launchAssignmentPresets(minimal)
      ).toBeRejectedWithError('deadline exceeded');
    });
  });

  describe('resolvePresetTestBuilds', () => {
    const minimal: IResolvePresetTestBuildsParams = {assignmentId: 'a-1'};

    beforeEach(() => {
      client.resolvePresetTestBuilds.and.resolveTo(
        new ResolvePresetTestBuildsResponse()
      );
    });

    function lastRequest(): ResolvePresetTestBuildsRequest {
      return client.resolvePresetTestBuilds.calls.mostRecent().args[0];
    }

    it('defaults optional fields for a minimal request', async () => {
      await service.resolvePresetTestBuilds(minimal);

      const req = lastRequest();
      expect(req).toBeInstanceOf(ResolvePresetTestBuildsRequest);
      expect(req.getAssignmentId()).toBe('a-1');
      expect(req.getPresetIdsList()).toEqual([]);
      expect(req.getOsBuild()).toBe('');
    });

    it('sets every provided field and defensively copies presetIds', async () => {
      const presetIds = ['p-2', 'p-1'];
      await service.resolvePresetTestBuilds({
        assignmentId: 'a-2',
        presetIds,
        osBuild: '15200215',
      });
      presetIds.push('p-3');
      presetIds[0] = 'mutated';

      const req = lastRequest();
      expect(req.getAssignmentId()).toBe('a-2');
      expect(req.getPresetIdsList()).toEqual(['p-2', 'p-1']);
      expect(req.getOsBuild()).toBe('15200215');
    });

    it('sends a call-time RESOLVE_TEST_BUILDS_RPC_TIMEOUT_MS deadline', async () => {
      jasmine.clock().mockDate(new Date(NOW_MS + 2_500));
      await service.resolvePresetTestBuilds(minimal);

      const [, metadata] =
        client.resolvePresetTestBuilds.calls.mostRecent().args;
      expect(metadata).toEqual({
        deadline: String(NOW_MS + 2_500 + RESOLVE_TEST_BUILDS_RPC_TIMEOUT_MS),
      });
    });

    it('maps the response proto', async () => {
      client.resolvePresetTestBuilds.and.resolveTo(
        new ResolvePresetTestBuildsResponse().setItemsList([
          new PresetTestBuildResolution()
            .setPresetId('p-cts')
            .setSuite('cts')
            .setDefaultBuild(
              new ResolvedTestBuild()
                .setSource(ResolvedTestBuild.Source.OS_BUILD)
                .setBuildId('15200215')
            )
            .setRequired(false)
            .setAllowOverride(true)
            .setAndroidBuild(
              new AndroidBuildInput().setTargetsList(['test_suites_x86_64'])
            ),
        ])
      );

      expect(await service.resolvePresetTestBuilds(minimal)).toEqual([
        {
          presetId: 'p-cts',
          suite: 'cts',
          defaultBuild: {
            source: 'OS_BUILD',
            buildId: '15200215',
            displayName: '',
            device: '',
            branch: '',
          },
          required: false,
          allowOverride: true,
          warnings: [],
          input: {
            kind: 'android_build',
            targets: ['test_suites_x86_64'],
            branchLookupTargets: [],
            defaultBranch: '',
            branchLocked: false,
            targetSelectable: false,
            defaultTarget: '',
          },
          alternativeInputs: [],
        },
      ]);
    });

    it('propagates RPC rejections', async () => {
      client.resolvePresetTestBuilds.and.rejectWith(new Error('not found'));

      await expectAsync(
        service.resolvePresetTestBuilds(minimal)
      ).toBeRejectedWithError('not found');
    });
  });

  describe('taskBuildLink', () => {
    const taskUrl =
      'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-123';

    it('sends empty metadata when timeoutMs is omitted and maps response', async () => {
      client.taskBuildLink.and.resolveTo(
        new TaskBuildLinkResponse()
          .setBuildLink('https://ci.chromium.org/p/chromeos/builders/lq/b123')
          .setIsReady(true)
      );

      const res = await service.taskBuildLink(taskUrl);

      const [req, metadata] = client.taskBuildLink.calls.mostRecent().args;
      expect(req.getTaskUrl()).toBe(taskUrl);
      expect(metadata).toEqual({});
      expect(res).toEqual({
        buildLink: 'https://ci.chromium.org/p/chromeos/builders/lq/b123',
        isReady: true,
      });
    });

    it('attaches floored and 8-digit-capped deadline metadata when timeoutMs >= 1', async () => {
      client.taskBuildLink.and.resolveTo(new TaskBuildLinkResponse());

      await service.taskBuildLink(taskUrl, 15_000.9);
      expect(client.taskBuildLink.calls.mostRecent().args[1]).toEqual({
        deadline: String(NOW_MS + 15_000),
      });

      await service.taskBuildLink(taskUrl, 99_999_999);
      expect(client.taskBuildLink.calls.mostRecent().args[1]).toEqual({
        deadline: String(NOW_MS + 99_999_999),
      });

      await service.taskBuildLink(taskUrl, 100_000_000);
      expect(client.taskBuildLink.calls.mostRecent().args[1]).toEqual({
        deadline: String(NOW_MS + 99_999_999),
      });
    });

    it('sends empty metadata when timeoutMs is sub-ms, zero, negative, or non-finite', async () => {
      client.taskBuildLink.and.resolveTo(new TaskBuildLinkResponse());

      for (const badTimeout of [
        0.4,
        0,
        -500,
        Number.NaN,
        Infinity,
        -Infinity,
      ]) {
        await service.taskBuildLink(taskUrl, badTimeout);
        expect(client.taskBuildLink.calls.mostRecent().args[1])
          .withContext(String(badTimeout))
          .toEqual({});
      }
    });
  });
});
