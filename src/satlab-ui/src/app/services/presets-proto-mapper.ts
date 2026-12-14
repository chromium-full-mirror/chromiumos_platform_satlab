import {
  AssignmentSelection,
  IAssignmentView,
  IDevicePresetsResponse,
  ILaunchAssignmentPresetsResult,
  ILaunchPresetResult,
  IPresetView,
  PresetTab,
  PresetTestBuild,
} from '../models/presets';
import {
  AssignmentView,
  GetDevicePresetsResponse,
  LaunchAssignmentPresetsRequest,
  LaunchAssignmentPresetsResponse,
  LaunchPresetResponse,
  PresetView,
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
