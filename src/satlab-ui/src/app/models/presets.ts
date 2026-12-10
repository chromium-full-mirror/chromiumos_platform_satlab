import {
  DUT_LAUNCH_FALLBACK_ERROR,
  extractFriendlyError,
  EXTRA_RUN_UNCONFIRMED_ERROR,
  isSupplementalConfirmationError as isSuppErr,
} from './preset-errors';

export {extractFriendlyError, IFriendlyError} from './preset-errors';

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
    return 'Not launchable on this Satlab version or assignment state';
  }
  if (preset.tab === 'LABQUAL') {
    return 'LabQual requires selecting DUTs individually';
  }
  if (preset.singleDut) {
    return 'Single-DUT preset requires selecting a DUT individually';
  }
  if (preset.testBuild === 'REQUIRED') {
    return 'Requires a test build ID at launch';
  }
  return null;
}

/** Shown for presets the server reports as not launchable. */
export const NOT_LAUNCHABLE_REASON =
  "Can't be launched from this dashboard. Contact your Google support " +
  'team if you need to run it.';

/**
 * Explains why a preset of `assignment` that is not launchable cannot be
 * launched: because of the checklist'''s state, or else for the generic reason.
 */
export function getNonLaunchableReason(assignment: IAssignmentView): string {
  if (assignment.state === 'UPCOMING') {
    return "This checklist isn't active yet.";
  }
  if (assignment.state !== 'ACTIVE' && assignment.state !== 'COMPLETED') {
    return "This checklist can't be launched right now.";
  }
  return NOT_LAUNCHABLE_REASON;
}

/** gRPC status code DEADLINE_EXCEEDED. */
export const GRPC_DEADLINE_EXCEEDED = 4;

/** gRPC status code UNIMPLEMENTED. */
export const GRPC_UNIMPLEMENTED = 12;

/** Shown when the Satlab RPC server predates the presets dashboard RPCs. */
export const UNIMPLEMENTED_ERROR_MESSAGE =
  'Satlab RPC server update required: this Satlab version does not support ' +
  'checklist presets yet. Update Satlab and try again.';

/** Default timeout message for launch RPCs, which may outlive the deadline. */
export const LAUNCH_TIMEOUT_ERROR_MESSAGE =
  'Request timed out. Jobs may still be launching \u2014 check View jobs.';

/**
 * Returns true when a launch RPC failed because the assignment became
 * COMPLETED and the server now requires supplemental-run confirmation.
 */
export function isSupplementalConfirmationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const message = (err as {message?: unknown}).message;
  return (
    typeof message === 'string' &&
    /supplemental confirmation required/i.test(message)
  );
}

/**
 * Converts a preset RPC error into a concise user-facing message.
 *
 * Maps gRPC UNIMPLEMENTED to an "update Satlab" message and DEADLINE_EXCEEDED
 * to `timeoutMessage`; otherwise returns the trimmed error message, or
 * `fallback` when none is available.
 */
export function extractPresetErrorMessage(
  err: unknown,
  fallback: string,
  timeoutMessage: string = LAUNCH_TIMEOUT_ERROR_MESSAGE
): string {
  if (!err || typeof err !== 'object') {
    return fallback;
  }
  const {code, message} = err as {code?: unknown; message?: unknown};
  if (code === GRPC_UNIMPLEMENTED) {
    return UNIMPLEMENTED_ERROR_MESSAGE;
  }
  if (code === GRPC_DEADLINE_EXCEEDED) {
    return timeoutMessage;
  }
  const msg = typeof message === 'string' ? message.trim() : '';
  return msg || fallback;
}

/**
 * Builds the failed/unconfirmed DUT progress row from a LaunchPreset error.
 * After the partner has already confirmed an extra run, a repeated
 * supplemental error is treated as an ordinary opaque failure.
 */
export function toFailedDutProgress(
  dutHostname: string,
  err: unknown,
  alreadyConfirmed = false
): IDutLaunchProgress {
  if (!alreadyConfirmed && isSuppErr(err)) {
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
