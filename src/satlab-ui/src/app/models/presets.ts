import {
  DUT_LAUNCH_FALLBACK_ERROR,
  extractFriendlyError,
  EXTRA_RUN_UNCONFIRMED_ERROR,
  isSupplementalConfirmationError,
} from './preset-errors';

export * from './preset-errors';

export type PresetTab =
  | 'SUITE'
  | 'TEST'
  | 'TESTPLAN'
  | 'AVL'
  | 'LABQUAL'
  | 'UNKNOWN';

export type PresetTestBuild = 'NONE' | 'OPTIONAL' | 'REQUIRED' | 'UNKNOWN';

export type AssignmentSelection = 'ALL' | 'PENDING_AND_INCOMPLETE';

export interface IPresetView {
  readonly presetId: string;
  readonly presetVersion: number;
  readonly displayName: string;
  readonly description: string;
  readonly signoffRequired: boolean;
  readonly overridden: boolean;
  readonly launchable: boolean;
  readonly tab: PresetTab;
  readonly singleDut: boolean;
  readonly testBuild: PresetTestBuild;
  readonly customizable: boolean;
  /**
   * True when launching requires an OS build (satlab_run presets that
   * provision an OS). False for skip-provisioning presets and LabQual.
   */
  readonly requiresOsBuild: boolean;
  /**
   * Resolved OS build target (from satlab_run.os_target when
   * skip-provisioning != "true", or labqual.os_target); empty otherwise.
   */
  readonly osTarget: string;
  /** satlab_run flags["test-branch"]; empty when unset or not satlab_run. */
  readonly testBranch: string;
  /** satlab_run flags["test-target"]; empty when unset or not satlab_run. */
  readonly testTarget: string;
  /** Bare LabQual firmware version from the checklist; empty when unset or not LabQual. */
  readonly firmwareVersion: string;
}

export interface IAssignmentView {
  readonly assignmentId: string;
  readonly displayName: string;
  readonly state: string;
  readonly board: string;
  readonly model: string;
  readonly cycle: number;
  readonly osBuild: string;
  readonly presets: readonly IPresetView[];
}

export interface IDevicePresetsResponse {
  readonly assignments: readonly IAssignmentView[];
  readonly lastUpdatedTime: Date | null;
  readonly stale: boolean;
}

export interface ILaunchPresetParams {
  readonly assignmentId: string;
  readonly presetId: string;
  readonly osBuild?: string;
  readonly dutHostname?: string;
  readonly testBuild?: string;
  readonly pool?: string;
  readonly confirmSupplemental?: boolean;
  /** Optional bare LabQual firmware version override (e.g. "15217.500.0"). */
  readonly firmwareVersion?: string;
}

export type DutLaunchState = 'pending' | 'launching' | 'launched' | 'failed';

export interface IDutLaunchProgress {
  readonly dutHostname: string;
  readonly state: DutLaunchState;
  readonly result?: ILaunchPresetResult;
  /** Partner-facing summary of why the launch on this DUT failed. */
  readonly error?: string;
  /** Raw error message, shown only in Technical details. */
  readonly errorDetail?: string;
  /** The launch was not attempted: the extra run needs confirmation first. */
  readonly supplementalRequired?: boolean;
}

export interface ILaunchPresetResult {
  readonly presetId: string;
  readonly buildLinks: readonly string[];
  readonly cliPreview: string;
}

export interface ILaunchAssignmentPresetsParams {
  readonly assignmentId: string;
  readonly selection?: AssignmentSelection;
  readonly osBuild?: string;
  readonly confirmSupplemental?: boolean;
  readonly pool?: string;
  /** Explicit subset to launch, in checklist order; empty uses `selection`. */
  readonly presetIds?: readonly string[];
}

export interface ILaunchAssignmentPresetsResult {
  readonly results: readonly ILaunchPresetResult[];
  readonly errors: readonly string[];
  readonly skippedPresetIds: readonly string[];
}

/**
 * Matches a bare LabQual firmware version without the `Google_<Board>.` prefix
 * (e.g. `15217.500.0`), bounding each segment to 1-10 digits (<= 32 chars).
 * Mirrors Go `ValidateBareFirmwareVersion`.
 */
export const BARE_FIRMWARE_VERSION_RE = /^\d{1,10}\.\d{1,10}\.\d{1,10}$/;

/** Trims a nullable string into a safe string. */
export function trimText(value: string | null | undefined): string {
  return (value ?? '').trim();
}

/**
 * Returns the canonical trimmed HTTPS URL if `rawUrl` is a syntactically valid
 * HTTPS URL, or null otherwise so rendered LUCI build links cannot inject
 * javascript:, data:, or insecure http: links.
 */
export function toSafeHttpsUrl(rawUrl: string): string | null {
  if (!rawUrl || !rawUrl.trim()) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

/**
 * Formats a stable human-readable device key from board and model.
 */
export function formatDeviceKey(board: string, model: string): string {
  return `${board} / ${model}`;
}

/**
 * Returns whether a preset is eligible for bulk launch via "Run all".
 * LabQual, SINGLE_DUT, and REQUIRED test_build presets must be launched
 * individually.
 */
export function isBulkLaunchable(preset: IPresetView): boolean {
  return (
    preset.launchable &&
    preset.tab !== 'LABQUAL' &&
    !preset.singleDut &&
    preset.testBuild !== 'REQUIRED'
  );
}

/**
 * Explains why a preset will be skipped by "Run all", or null if eligible.
 */
export function getBulkSkipReason(preset: IPresetView): string | null {
  if (!preset.launchable) {
    return "Can't be launched from this dashboard";
  }
  if (preset.tab === 'LABQUAL') {
    return 'LabQual needs DUTs selected individually';
  }
  if (preset.singleDut) {
    return 'Runs on a single selected DUT';
  }
  if (preset.testBuild === 'REQUIRED') {
    return 'Requires a test build ID';
  }
  return null;
}

/** Shown for presets the server reports as not launchable. */
export const NOT_LAUNCHABLE_REASON =
  "Can't be launched from this dashboard. Contact your Google support " +
  'team if you need to run it.';

/**
 * Explains why a preset of `assignment` that is not launchable cannot be
 * launched: because of the checklist's state, or else for the generic reason.
 */
export function getNonLaunchableReason(assignment: IAssignmentView): string {
  // The page never renders UPCOMING checklists; this guards the server
  // contract in case one reaches a card anyway.
  if (assignment.state === 'UPCOMING') {
    return "This checklist isn't active yet.";
  }
  if (assignment.state !== 'ACTIVE' && assignment.state !== 'COMPLETED') {
    return "This checklist can't be launched right now.";
  }
  // The server derives `launchable` from several checks (runner and OS type,
  // flag policy, DUT selection) that are not individually exposed, so do not
  // guess which one failed.
  return NOT_LAUNCHABLE_REASON;
}

/**
 * Builds the row of a DUT whose launch call failed. A launch refused for lack
 * of extra-run confirmation is not a failure: the row is flagged
 * `supplementalRequired`, worded as such and carries no raw error. Once the
 * user has confirmed (`alreadyConfirmed`), the same answer is an ordinary
 * failure: a partner-facing summary in `error` and the raw message in
 * `errorDetail` (omitted when there is none).
 */
export function toFailedDutProgress(
  dutHostname: string,
  err: unknown,
  alreadyConfirmed = false
): IDutLaunchProgress {
  if (!alreadyConfirmed && isSupplementalConfirmationError(err)) {
    return {
      dutHostname,
      state: 'failed',
      error: EXTRA_RUN_UNCONFIRMED_ERROR,
      supplementalRequired: true,
    };
  }
  const friendly = extractFriendlyError(err, DUT_LAUNCH_FALLBACK_ERROR);
  return {
    dutHostname,
    state: 'failed',
    error: friendly.summary,
    ...(friendly.detail ? {errorDetail: friendly.detail} : {}),
  };
}
