import {Timestamp} from 'google-protobuf/google/protobuf/timestamp_pb';
import {
  toAssignmentView,
  toDevicePresetsResponse,
  toLaunchAssignmentPresetsResult,
  toLaunchPresetResult,
  toPresetTab,
  toPresetTestBuild,
  toPresetView,
  toProtoSelection,
} from './presets-proto-mapper';
import {
  AssignmentView,
  GetDevicePresetsResponse,
  LaunchAssignmentPresetsRequest,
  LaunchAssignmentPresetsResponse,
  LaunchPresetResponse,
  PresetView,
} from './satlabrpc_pb';

describe('presets-proto-mapper', () => {
  it('maps all PresetView.Tab enum values', () => {
    expect(toPresetTab(PresetView.Tab.SUITE)).toBe('SUITE');
    expect(toPresetTab(PresetView.Tab.TEST)).toBe('TEST');
    expect(toPresetTab(PresetView.Tab.TESTPLAN)).toBe('TESTPLAN');
    expect(toPresetTab(PresetView.Tab.AVL)).toBe('AVL');
    expect(toPresetTab(PresetView.Tab.LABQUAL)).toBe('LABQUAL');
    expect(toPresetTab(PresetView.Tab.TAB_UNSPECIFIED)).toBe('UNKNOWN');
  });

  it('maps all PresetView.TestBuild enum values', () => {
    expect(toPresetTestBuild(PresetView.TestBuild.NONE)).toBe('NONE');
    expect(toPresetTestBuild(PresetView.TestBuild.OPTIONAL)).toBe('OPTIONAL');
    expect(toPresetTestBuild(PresetView.TestBuild.REQUIRED)).toBe('REQUIRED');
    expect(toPresetTestBuild(PresetView.TestBuild.TEST_BUILD_UNSPECIFIED)).toBe(
      'UNKNOWN'
    );
  });

  it('maps AssignmentSelection to proto enum', () => {
    expect(toProtoSelection(undefined)).toBe(
      LaunchAssignmentPresetsRequest.Selection.ALL
    );
    expect(toProtoSelection('ALL')).toBe(
      LaunchAssignmentPresetsRequest.Selection.ALL
    );
    expect(toProtoSelection('PENDING_AND_INCOMPLETE')).toBe(
      LaunchAssignmentPresetsRequest.Selection.PENDING_AND_INCOMPLETE
    );
  });

  it('maps GetDevicePresetsResponse with timestamp and nested views', () => {
    const presetProto = new PresetView()
      .setPresetId('p-cts')
      .setPresetVersion(3)
      .setDisplayName('CTS Full')
      .setDescription('Core CTS run')
      .setSignoffRequired(true)
      .setOverridden(true)
      .setLaunchable(true)
      .setTab(PresetView.Tab.SUITE)
      .setSingleDut(false)
      .setTestBuild(PresetView.TestBuild.OPTIONAL)
      .setCustomizable(true)
      .setOsTarget('brya-trunk_staging-userdebug')
      .setTestBranch('git_main-cts')
      .setTestTarget('test_suites_x86_64')
      .setFirmwareVersion('15217.400.0');

    const assignmentProto = new AssignmentView()
      .setAssignmentId('a-123')
      .setDisplayName('DVT Checklist')
      .setState('ACTIVE')
      .setBoard('brya')
      .setModel('vell')
      .setCycle(2)
      .setOsBuild('15200215')
      .setPresetsList([presetProto]);

    const expectedDate = new Date('2026-12-01T10:00:00Z');
    const respProto = new GetDevicePresetsResponse()
      .setAssignmentsList([assignmentProto])
      .setLastUpdatedTime(Timestamp.fromDate(expectedDate))
      .setStale(true);

    const mapped = toDevicePresetsResponse(respProto);
    expect(mapped.stale).toBeTrue();
    expect(mapped.lastUpdatedTime?.getTime()).toBe(expectedDate.getTime());
    expect(mapped.assignments.length).toBe(1);
    expect(mapped.assignments[0].assignmentId).toBe('a-123');
    expect(mapped.assignments[0].presets[0]).toEqual({
      presetId: 'p-cts',
      presetVersion: 3,
      displayName: 'CTS Full',
      description: 'Core CTS run',
      signoffRequired: true,
      overridden: true,
      launchable: true,
      tab: 'SUITE',
      singleDut: false,
      testBuild: 'OPTIONAL',
      customizable: true,
      requiresOsBuild: false,
      osTarget: 'brya-trunk_staging-userdebug',
      testBranch: 'git_main-cts',
      testTarget: 'test_suites_x86_64',
      firmwareVersion: '15217.400.0',
    });
  });

  it('maps AssignmentView independently', () => {
    const proto = new AssignmentView()
      .setAssignmentId('a-2')
      .setDisplayName('EVT')
      .setState('UPCOMING');
    const mapped = toAssignmentView(proto);
    expect(mapped.assignmentId).toBe('a-2');
    expect(mapped.state).toBe('UPCOMING');
    expect(mapped.presets).toEqual([]);
  });

  it('maps LaunchPresetResponse and LaunchAssignmentPresetsResponse', () => {
    const launchProto = new LaunchPresetResponse()
      .setPresetId('p-cts')
      .setBuildLinksList(['https://ci.chromium.org/ui/b/101'])
      .setCliPreview('satlab run -desktop=true -cft=true');

    expect(toLaunchPresetResult(launchProto)).toEqual({
      presetId: 'p-cts',
      buildLinks: ['https://ci.chromium.org/ui/b/101'],
      cliPreview: 'satlab run -desktop=true -cft=true',
    });

    // Empty links have nothing to open or report and are dropped here, so no
    // result view shows a chip or a Technical details row for them.
    const blankLinks = new LaunchPresetResponse()
      .setPresetId('p-gts')
      .setBuildLinksList(['', 'https://ci.chromium.org/ui/b/102', '   ']);
    expect(toLaunchPresetResult(blankLinks).buildLinks).toEqual([
      'https://ci.chromium.org/ui/b/102',
    ]);
    expect(
      toLaunchAssignmentPresetsResult(
        new LaunchAssignmentPresetsResponse().setResultsList([blankLinks])
      ).results[0].buildLinks
    ).toEqual(['https://ci.chromium.org/ui/b/102']);

    const bulkProto = new LaunchAssignmentPresetsResponse()
      .setResultsList([launchProto])
      .setErrorsList(['p-gts: pool empty'])
      .setSkippedPresetIdsList(['p-labqual']);

    expect(toLaunchAssignmentPresetsResult(bulkProto)).toEqual({
      results: [
        {
          presetId: 'p-cts',
          buildLinks: ['https://ci.chromium.org/ui/b/101'],
          cliPreview: 'satlab run -desktop=true -cft=true',
        },
      ],
      errors: ['p-gts: pool empty'],
      skippedPresetIds: ['p-labqual'],
    });
  });

  it('falls back to UNKNOWN for out-of-range enum values', () => {
    expect(toPresetTab(99 as PresetView.Tab)).toBe('UNKNOWN');
    expect(toPresetTab(-1 as PresetView.Tab)).toBe('UNKNOWN');
    expect(toPresetTestBuild(99 as PresetView.TestBuild)).toBe('UNKNOWN');
    expect(toPresetTestBuild(-1 as PresetView.TestBuild)).toBe('UNKNOWN');
  });

  it('maps out-of-range enums inside a PresetView to UNKNOWN', () => {
    const proto = new PresetView()
      .setTab(99 as PresetView.Tab)
      .setTestBuild(99 as PresetView.TestBuild);
    const mapped = toPresetView(proto);
    expect(mapped.tab).toBe('UNKNOWN');
    expect(mapped.testBuild).toBe('UNKNOWN');
  });

  it('maps requiresOsBuild true and false', () => {
    expect(
      toPresetView(new PresetView().setRequiresOsBuild(true)).requiresOsBuild
    ).toBeTrue();
    expect(
      toPresetView(new PresetView().setRequiresOsBuild(false)).requiresOsBuild
    ).toBeFalse();
  });

  it('maps a default (empty) PresetView to proto3 defaults', () => {
    expect(toPresetView(new PresetView())).toEqual({
      presetId: '',
      presetVersion: 0,
      displayName: '',
      description: '',
      signoffRequired: false,
      overridden: false,
      launchable: false,
      tab: 'UNKNOWN',
      singleDut: false,
      testBuild: 'UNKNOWN',
      customizable: false,
      requiresOsBuild: false,
      osTarget: '',
      testBranch: '',
      testTarget: '',
      firmwareVersion: '',
    });
  });

  it('maps a default (empty) AssignmentView to proto3 defaults', () => {
    expect(toAssignmentView(new AssignmentView())).toEqual({
      assignmentId: '',
      displayName: '',
      state: '',
      board: '',
      model: '',
      cycle: 0,
      osBuild: '',
      presets: [],
    });
  });

  it('maps a default (empty) GetDevicePresetsResponse', () => {
    expect(toDevicePresetsResponse(new GetDevicePresetsResponse())).toEqual({
      assignments: [],
      lastUpdatedTime: null,
      stale: false,
    });
  });

  it('maps a zero-valued (epoch) timestamp to a Date rather than null', () => {
    const proto = new GetDevicePresetsResponse().setLastUpdatedTime(
      new Timestamp()
    );
    const mapped = toDevicePresetsResponse(proto);
    expect(mapped.lastUpdatedTime).toEqual(new Date(0));
  });

  it('preserves preset and assignment ordering', () => {
    const assignment = new AssignmentView()
      .setAssignmentId('a-1')
      .setPresetsList([
        new PresetView().setPresetId('p-2').setTab(PresetView.Tab.LABQUAL),
        new PresetView()
          .setPresetId('p-1')
          .setTestBuild(PresetView.TestBuild.REQUIRED)
          .setRequiresOsBuild(true),
      ]);
    const proto = new GetDevicePresetsResponse().setAssignmentsList([
      assignment,
      new AssignmentView().setAssignmentId('a-2'),
    ]);

    const mapped = toDevicePresetsResponse(proto);
    expect(mapped.assignments.map(a => a.assignmentId)).toEqual(['a-1', 'a-2']);
    const presets = mapped.assignments[0].presets;
    expect(presets.map(p => p.presetId)).toEqual(['p-2', 'p-1']);
    expect(presets[0].tab).toBe('LABQUAL');
    expect(presets[0].requiresOsBuild).toBeFalse();
    expect(presets[1].testBuild).toBe('REQUIRED');
    expect(presets[1].requiresOsBuild).toBeTrue();
  });

  it('maps default (empty) launch responses', () => {
    expect(toLaunchPresetResult(new LaunchPresetResponse())).toEqual({
      presetId: '',
      buildLinks: [],
      cliPreview: '',
    });
    expect(
      toLaunchAssignmentPresetsResult(new LaunchAssignmentPresetsResponse())
    ).toEqual({results: [], errors: [], skippedPresetIds: []});
  });
});
