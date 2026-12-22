import {
  AssignmentSelection,
  IAndroidBuildInput,
  IAssignmentView,
  IDevicePresetsResponse,
  IDriveArchiveInput,
  IDriveFile,
  ILaunchAssignmentPresetsResult,
  ILaunchPresetResult,
  IPresetTestBuildInput,
  IPresetTestBuildResolution,
  IPresetView,
  IResolvedTestBuild,
  IXtsPinVariant,
  PresetTab,
  PresetTestBuild,
  ResolvedTestBuildSource,
} from '../models/presets';
import {
  AndroidBuildInput,
  AssignmentView,
  DriveArchiveInput,
  GetDevicePresetsResponse,
  LaunchAssignmentPresetsRequest,
  LaunchAssignmentPresetsResponse,
  LaunchPresetResponse,
  ListDriveResponse,
  PresetTestBuildResolution,
  PresetView,
  ResolvedTestBuild,
  ResolvePresetTestBuildsResponse,
  TestBuildInput,
  TestSource,
  XtsPinVariant,
} from './satlabrpc_pb';

export function toPresetTab(tab: PresetView.Tab): PresetTab {
  switch (tab) {
    case PresetView.Tab.SUITE:
      return 'SUITE';
    case PresetView.Tab.TEST:
      return 'TEST';
    case PresetView.Tab.TESTPLAN:
      return 'TESTPLAN';
    case PresetView.Tab.AVL:
      return 'AVL';
    case PresetView.Tab.LABQUAL:
      return 'LABQUAL';
    default:
      return 'UNKNOWN';
  }
}

export function toPresetTestBuild(tb: PresetView.TestBuild): PresetTestBuild {
  switch (tb) {
    case PresetView.TestBuild.NONE:
      return 'NONE';
    case PresetView.TestBuild.OPTIONAL:
      return 'OPTIONAL';
    case PresetView.TestBuild.REQUIRED:
      return 'REQUIRED';
    default:
      return 'UNKNOWN';
  }
}

export function toProtoSelection(
  selection?: AssignmentSelection
): LaunchAssignmentPresetsRequest.Selection {
  if (selection === 'PENDING_AND_INCOMPLETE') {
    return LaunchAssignmentPresetsRequest.Selection.PENDING_AND_INCOMPLETE;
  }
  return LaunchAssignmentPresetsRequest.Selection.ALL;
}

export function toProtoTestSource(
  source?: IPresetTestBuildInput['kind']
): TestSource {
  switch (source) {
    case 'android_build':
      return TestSource.TEST_SOURCE_ANDROID_BUILD;
    case 'drive_archive':
      return TestSource.TEST_SOURCE_DRIVE_ARCHIVE;
    default:
      return TestSource.TEST_SOURCE_UNSPECIFIED;
  }
}

export function toPresetView(proto: PresetView): IPresetView {
  return {
    presetId: proto.getPresetId(),
    presetVersion: proto.getPresetVersion(),
    displayName: proto.getDisplayName(),
    description: proto.getDescription(),
    signoffRequired: proto.getSignoffRequired(),
    overridden: proto.getOverridden(),
    launchable: proto.getLaunchable(),
    tab: toPresetTab(proto.getTab()),
    singleDut: proto.getSingleDut(),
    testBuild: toPresetTestBuild(proto.getTestBuild()),
    customizable: proto.getCustomizable(),
    requiresOsBuild: proto.getRequiresOsBuild(),
    osTarget: proto.getOsTarget(),
    testBranch: proto.getTestBranch(),
    testTarget: proto.getTestTarget(),
    firmwareVersion: proto.getFirmwareVersion(),
  };
}

export function toAssignmentView(proto: AssignmentView): IAssignmentView {
  return {
    assignmentId: proto.getAssignmentId(),
    displayName: proto.getDisplayName(),
    state: proto.getState(),
    board: proto.getBoard(),
    model: proto.getModel(),
    cycle: proto.getCycle(),
    osBuild: proto.getOsBuild(),
    presets: proto.getPresetsList().map(toPresetView),
  };
}

export function toDevicePresetsResponse(
  proto: GetDevicePresetsResponse
): IDevicePresetsResponse {
  const ts = proto.getLastUpdatedTime();
  return {
    assignments: proto.getAssignmentsList().map(toAssignmentView),
    lastUpdatedTime: ts ? ts.toDate() : null,
    stale: proto.getStale(),
  };
}

export function toLaunchPresetResult(
  proto: LaunchPresetResponse
): ILaunchPresetResult {
  return {
    presetId: proto.getPresetId(),
    // An empty link has nothing to open or to report: drop it here so no
    // result view renders a chip or a Technical details row for it.
    buildLinks: proto.getBuildLinksList().filter(link => link.trim() !== ''),
    cliPreview: proto.getCliPreview(),
    resolvedTestBuild: proto.getResolvedTestBuild(),
    resolvedTestBuildName: proto.getResolvedTestBuildName(),
  };
}

export function toLaunchAssignmentPresetsResult(
  proto: LaunchAssignmentPresetsResponse
): ILaunchAssignmentPresetsResult {
  return {
    results: proto.getResultsList().map(toLaunchPresetResult),
    errors: proto.getErrorsList(),
    skippedPresetIds: proto.getSkippedPresetIdsList(),
  };
}

export function toResolvedTestBuildSource(
  source: ResolvedTestBuild.Source
): ResolvedTestBuildSource {
  switch (source) {
    case ResolvedTestBuild.Source.NONE:
      return 'NONE';
    case ResolvedTestBuild.Source.PINNED:
      return 'PINNED';
    case ResolvedTestBuild.Source.PINNED_MULTI_ARCH:
      return 'PINNED_MULTI_ARCH';
    case ResolvedTestBuild.Source.TEST_BRANCH:
      return 'TEST_BRANCH';
    case ResolvedTestBuild.Source.OS_BUILD:
      return 'OS_BUILD';
    default:
      return 'UNKNOWN';
  }
}

export function toXtsPinVariant(proto: XtsPinVariant): IXtsPinVariant {
  return {
    arch: proto.getArch(),
    testBuild: proto.getTestBuild(),
    testBuildName: proto.getTestBuildName(),
  };
}

export function toResolvedTestBuild(
  proto?: ResolvedTestBuild
): IResolvedTestBuild {
  if (!proto) {
    return {
      source: 'UNKNOWN',
      buildId: '',
      displayName: '',
      device: '',
      branch: '',
    };
  }
  return {
    source: toResolvedTestBuildSource(proto.getSource()),
    buildId: proto.getBuildId(),
    displayName: proto.getDisplayName(),
    device: proto.getDevice(),
    branch: proto.getBranch(),
  };
}

export function toAndroidBuildInput(
  proto: AndroidBuildInput
): IAndroidBuildInput {
  return {
    kind: 'android_build',
    targets: [...proto.getTargetsList()],
    branchLookupTargets: [...proto.getBranchLookupTargetsList()],
    defaultBranch: proto.getDefaultBranch(),
    branchLocked: proto.getBranchLocked(),
    targetSelectable: proto.getTargetSelectable(),
    defaultTarget: proto.getDefaultTarget(),
  };
}

export function toDriveArchiveInput(
  proto: DriveArchiveInput
): IDriveArchiveInput {
  return {
    kind: 'drive_archive',
    driveType: proto.getDriveType(),
    pinnedVariants: proto.getPinnedVariantsList().map(toXtsPinVariant),
  };
}

export function toPresetTestBuildInput(
  proto: PresetTestBuildResolution | TestBuildInput
): IPresetTestBuildInput | null {
  // The two oneofs have the same getters but different field numbers.
  const android = proto.getAndroidBuild();
  if (android) {
    return toAndroidBuildInput(android);
  }
  const drive = proto.getDriveArchive();
  return drive ? toDriveArchiveInput(drive) : null;
}

export function toPresetTestBuildResolution(
  proto: PresetTestBuildResolution
): IPresetTestBuildResolution {
  const input = toPresetTestBuildInput(proto);
  const alternativeInputs: IPresetTestBuildInput[] = [];
  // Never promote an alternative when the default source is unknown.
  if (input) {
    const seen = new Set([input.kind]);
    for (const candidate of proto.getAlternativeInputsList()) {
      const alternative = toPresetTestBuildInput(candidate);
      if (alternative && !seen.has(alternative.kind)) {
        seen.add(alternative.kind);
        alternativeInputs.push(alternative);
      }
    }
  }
  return {
    presetId: proto.getPresetId(),
    suite: proto.getSuite(),
    defaultBuild: toResolvedTestBuild(proto.getDefaultBuild()),
    required: proto.getRequired(),
    allowOverride: proto.getAllowOverride(),
    warnings: [...proto.getWarningsList()],
    input,
    alternativeInputs,
  };
}

export function toResolvePresetTestBuildsResponse(
  proto: ResolvePresetTestBuildsResponse
): IPresetTestBuildResolution[] {
  return proto.getItemsList().map(toPresetTestBuildResolution);
}

export function toDriveFile(proto: ListDriveResponse.File): IDriveFile {
  return {
    id: proto.getId(),
    name: proto.getName(),
  };
}
