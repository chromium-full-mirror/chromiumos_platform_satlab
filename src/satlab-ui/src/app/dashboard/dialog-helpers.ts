import {IDut} from '../models/dut';
import {
  IAssignmentView,
  ILaunchPresetParams,
  IPresetView,
} from '../models/presets';
import {
  extractFriendlyError,
  isSupplementalConfirmationError,
} from '../models/presets';
import {classifyDutStatus, getDutPools} from './dut-helpers';
export * from './dut-helpers';
export {isSupplementalConfirmationError};

/**
 * DUT and pool context passed from the dashboard into launch dialogs.
 */
export interface IDutDialogContext {
  readonly availablePools: readonly string[];
  readonly availableDuts: readonly IDut[];
  /** True while the dashboard is still fetching enrolled DUTs. */
  readonly dutsLoading?: boolean;
  /** User-facing message when fetching enrolled DUTs failed. */
  readonly dutsError?: string | null;
}

export interface ILaunchPresetDialogData extends IDutDialogContext {
  readonly assignment: IAssignmentView;
  readonly preset: IPresetView;
}

/**
 * Returns true when `input` is a non-empty OS build that differs from the
 * checklist's assigned build. Both sides are trimmed so whitespace padding never
 * produces a false override.
 */
export function isOsBuildOverride(input: string, cycleBuild: string): boolean {
  const current = (input ?? '').trim();
  const cycle = (cycleBuild ?? '').trim();
  return cycle !== '' && current !== '' && current !== cycle;
}

const LUCI_HOST_PATTERNS: readonly RegExp[] = [
  /^ci\.chromium\.org$/i,
  /(^|\.)luci\.app$/i,
  /^cr-buildbucket\.appspot\.com$/i,
  /^chromeos-swarming\.appspot\.com$/i,
  /^chromium-swarm\.appspot\.com$/i,
];

const MAX_LINK_LABEL_LENGTH = 56;

/**
 * Returns the default hint of an OS build field: the checklist's assigned
 * build when it has one, otherwise whether a build must be entered.
 */
export function formatOsBuildHint(
  assignedBuild: string,
  optional = false
): string {
  const build = (assignedBuild ?? '').trim();
  if (build) {
    return `Assigned build ${build}. Edit to use a different build.`;
  }
  return optional
    ? 'Optional. Leave blank to use the Satlab stable OS version.'
    : 'Required. Enter the Android Desktop OS build ID.';
}

/**
 * Formats a validated HTTPS build URL into a scannable label.
 *
 * Only labels a URL as "Job b<id>" when it is served from a known LUCI host
 * and its path has a canonical `/b/<digits>`, `b<digits>`, or numeric final
 * build segment. Everything else falls back to a clean, truncated host + path.
 */
export function formatLuciBuildLabel(safeUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(safeUrl);
  } catch {
    return safeUrl;
  }
  const isLuciHost = LUCI_HOST_PATTERNS.some(re => re.test(parsed.hostname));
  if (isLuciHost) {
    const segments = parsed.pathname.split('/').filter(Boolean);
    const bIndex = segments.findIndex(seg => seg.toLowerCase() === 'b');
    const afterB = bIndex >= 0 ? segments[bIndex + 1] ?? '' : '';
    if (/^\d+$/.test(afterB)) {
      return `Job b${afterB}`;
    }

    const last = segments[segments.length - 1] ?? '';
    if (/^b\d+$/i.test(last)) {
      return `Job b${last.slice(1)}`;
    }
    if (/^\d+$/.test(last)) {
      return `Job b${last}`;
    }
  }

  const hostPath = `${parsed.host}${parsed.pathname}`.replace(/\/$/, '');
  return hostPath.length > MAX_LINK_LABEL_LENGTH
    ? `${hostPath.slice(0, MAX_LINK_LABEL_LENGTH - 3)}...`
    : hostPath;
}

export const SUPPLEMENTAL_NOW_REQUIRED_MESSAGE =
  'This checklist was completed while this dialog was open. Confirm an ' +
  'extra run below to launch anyway.';

export const LAUNCH_FALLBACK_ERROR = "Couldn't launch this preset.";

/** Partner copy used when classifying a failed launch call. */
export interface ILaunchErrorCopy {
  /** Shown when the server newly asks to confirm an extra run. */
  readonly supplementalRequired: string;
  /** Summary used when the raw error cannot be shown. */
  readonly fallback: string;
}

const SINGLE_LAUNCH_ERROR_COPY: ILaunchErrorCopy = {
  supplementalRequired: SUPPLEMENTAL_NOW_REQUIRED_MESSAGE,
  fallback: LAUNCH_FALLBACK_ERROR,
};

export function resolveSingleDutPool(
  pools: readonly string[],
  currentPool: string
): string {
  if (pools.length === 1) {
    return pools[0];
  }
  return pools.length === 0 || !pools.includes(currentPool) ? '' : currentPool;
}

export function buildPresetLaunchParams(opts: {
  assignment: IAssignmentView;
  preset: IPresetView;
  dutHostname: string;
  osBuild: string;
  testBuild: string;
  pool: string;
  confirmSupplemental: boolean;
  firmwareVersion?: string;
}): ILaunchPresetParams {
  const firmwareVersion = (opts.firmwareVersion ?? '').trim();
  return {
    assignmentId: opts.assignment.assignmentId,
    presetId: opts.preset.presetId,
    osBuild: opts.osBuild.trim(),
    dutHostname: opts.dutHostname.trim(),
    testBuild: opts.testBuild.trim(),
    pool: opts.pool.trim(),
    confirmSupplemental: opts.confirmSupplemental,
    ...(firmwareVersion ? {firmwareVersion} : {}),
  };
}

export function formatDutsErrorWarning(
  dutsError: string | null,
  hasCachedOptions: boolean,
  isLabqual: boolean,
  isSingleDut: boolean
): string {
  if (!dutsError) {
    return '';
  }
  if (hasCachedOptions) {
    return `${dutsError} List may be outdated.`;
  }
  const manual = isLabqual
    ? 'Enter DUT hostnames manually.'
    : isSingleDut
    ? 'Enter DUT and pool details manually.'
    : 'Enter the pool manually.';
  return `${dutsError} ${manual}`;
}

export interface ILaunchErrorResolution {
  readonly promptSupplemental: boolean;
  /** Partner-facing text for the dialog's error box. */
  readonly message: string;
  /** Raw error for Technical details; empty for a confirmation prompt. */
  readonly detail: string;
}

/**
 * Classifies a failed launch call: a prompt to confirm an extra run when the
 * server newly requires it, otherwise a friendly summary plus raw detail.
 */
export function resolveLaunchError(
  err: unknown,
  alreadyConfirmed: boolean,
  copy: ILaunchErrorCopy = SINGLE_LAUNCH_ERROR_COPY
): ILaunchErrorResolution {
  if (!alreadyConfirmed && isSupplementalConfirmationError(err)) {
    return {
      promptSupplemental: true,
      message: copy.supplementalRequired,
      detail: '',
    };
  }
  const friendly = extractFriendlyError(err, copy.fallback);
  return {
    promptSupplemental: false,
    message: friendly.summary,
    detail: friendly.detail,
  };
}

/** Derives initial field values for LaunchPresetDialogComponent. */
export function resolveInitialSelections(
  data: {
    readonly preset: IPresetView;
    readonly assignment: IAssignmentView;
    readonly availablePools: readonly string[];
  },
  availableDuts: readonly IDut[]
): {osBuild: string; pool: string; dut: string; duts: string[]} {
  const {preset, assignment, availablePools} = data;
  const isLabqual = preset.tab === 'LABQUAL';
  const isSingleDut = !isLabqual && preset.singleDut;
  const needsPool = !isLabqual;
  const osBuild =
    isLabqual || preset.requiresOsBuild
      ? (assignment.osBuild ?? '').trim()
      : '';
  // A lone DUT is pre-selected when it is ready or only busy (the run will
  // queue), never when it is not ready: a broken DUT is not launched on
  // without the user picking it.
  const loneUsableDut =
    availableDuts.length === 1 &&
    classifyDutStatus(availableDuts[0].status, availableDuts[0].isBusy) !==
      'not-ready'
      ? availableDuts[0]
      : null;
  const singleDut = isSingleDut && loneUsableDut ? loneUsableDut.hostname : '';
  let pool = '';
  if (!isSingleDut && needsPool && availablePools.length === 1) {
    pool = availablePools[0];
  } else if (singleDut) {
    pool = resolveSingleDutPool(getDutPools(loneUsableDut), '');
  }
  const duts = isLabqual && loneUsableDut ? [loneUsableDut.hostname] : [];
  return {osBuild, pool, dut: singleDut, duts};
}

/** Resolves the dut_hostname to send for a LaunchPreset call. */
export function resolveTargetDut(
  isLabqual: boolean,
  isSingleDut: boolean,
  labqualDut: string,
  selectedDut: string
): string {
  if (isLabqual) {
    return labqualDut;
  }
  return isSingleDut ? selectedDut : '';
}
