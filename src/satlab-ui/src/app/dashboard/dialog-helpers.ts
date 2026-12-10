import {IDut} from '../models/dut';
import {
  IAssignmentView,
  ILaunchPresetParams,
  IPresetView,
  PresetTab,
} from '../models/presets';
import {isSupplementalConfirmationError} from '../models/presets';
import {extractErrorMessage} from './error-helpers';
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
 * Returns true when an enrolled DUT is currently in the ready state.
 */
export function isDutReady(dut: IDut): boolean {
  return (dut.status ?? '').trim().toLowerCase() === 'ready';
}

/**
 * Sorts DUTs with ready devices first, then alphabetically by hostname.
 */
export function sortDutsReadyFirst(duts: readonly IDut[]): IDut[] {
  return [...duts].sort((a, b) => {
    const aReady = isDutReady(a);
    const bReady = isDutReady(b);
    if (aReady !== bReady) {
      return aReady ? -1 : 1;
    }
    return a.hostname.localeCompare(b.hostname);
  });
}

/**
 * Formats a DUT option label, omitting the status suffix when it is unknown
 * (e.g. "dut-1 (ready)" or just "dut-1").
 */
export function formatDutOptionLabel(dut: IDut): string {
  const status = (dut.status ?? '').trim();
  return status ? `${dut.hostname} (${status})` : dut.hostname;
}

/**
 * Returns the distinct, trimmed, sorted pools a DUT belongs to.
 */
export function getDutPools(dut: IDut | null | undefined): string[] {
  const pools = new Set<string>();
  for (const pool of dut?.pools ?? []) {
    const trimmed = pool.trim();
    if (trimmed) {
      pools.add(trimmed);
    }
  }
  return Array.from(pools).sort((a, b) => a.localeCompare(b));
}

/**
 * Formats a pool option label with live ready/total DUT counts when matching
 * DUTs are known (e.g. "partner-dvt-pool (2/2 ready)").
 */
export function formatPoolOptionLabel(
  pool: string,
  duts: readonly IDut[]
): string {
  let total = 0;
  let ready = 0;
  for (const dut of duts) {
    const inPool = (dut.pools ?? []).some(p => p.trim() === pool);
    if (!inPool) {
      continue;
    }
    total++;
    if (isDutReady(dut)) {
      ready++;
    }
  }
  if (total === 0) {
    return pool;
  }
  return `${pool} (${ready}/${total} ready)`;
}

/**
 * Returns true when `input` is a non-empty OS build that differs from the
 * assignment's cycle build. Both sides are trimmed so whitespace padding never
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
 * Formats a validated HTTPS build URL into a scannable label.
 *
 * Only labels a URL as "LUCI build b<id>" when it is served from a known LUCI
 * host and its path has a canonical `/b/<digits>`, `b<digits>`, or numeric
 * final build segment. Everything else falls back to a clean, truncated
 * host + path.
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
      return `LUCI build b${afterB}`;
    }

    const last = segments[segments.length - 1] ?? '';
    if (/^b\d+$/i.test(last)) {
      return `LUCI build b${last.slice(1)}`;
    }
    if (/^\d+$/.test(last)) {
      return `LUCI build b${last}`;
    }
  }

  const hostPath = `${parsed.host}${parsed.pathname}`.replace(/\/$/, '');
  return hostPath.length > MAX_LINK_LABEL_LENGTH
    ? `${hostPath.slice(0, MAX_LINK_LABEL_LENGTH - 3)}...`
    : hostPath;
}

const TAB_LABELS: Readonly<Record<PresetTab, string>> = {
  SUITE: 'Suite',
  TEST: 'Test',
  TESTPLAN: 'Testplan',
  AVL: 'AVL',
  LABQUAL: 'LabQual',
  UNKNOWN: 'Unsupported',
};

export function formatPresetTabLabel(tab: PresetTab): string {
  return TAB_LABELS[tab] ?? 'Unsupported';
}

export const SUPPLEMENTAL_NOW_REQUIRED_MESSAGE =
  'This checklist was completed while this dialog was open. Confirm a ' +
  'supplemental run below to launch anyway.';

export const LAUNCH_FALLBACK_ERROR = 'Failed to launch preset.';

export function resolveSingleDutPool(
  pools: readonly string[],
  currentPool: string
): string {
  if (pools.length === 1) {
    return pools[0];
  }
  return pools.length === 0 || !pools.includes(currentPool) ? '' : currentPool;
}

export function cliPreviewTokens(preview: string): string[] {
  return preview.trim().split(/\s+/).filter(Boolean);
}

export function buildPresetLaunchParams(opts: {
  assignment: IAssignmentView;
  preset: IPresetView;
  dutHostname: string;
  osBuild: string;
  testBuild: string;
  pool: string;
  confirmSupplemental: boolean;
}): ILaunchPresetParams {
  return {
    assignmentId: opts.assignment.assignmentId,
    presetId: opts.preset.presetId,
    osBuild: opts.osBuild.trim(),
    dutHostname: opts.dutHostname.trim(),
    testBuild: opts.testBuild.trim(),
    pool: opts.pool.trim(),
    confirmSupplemental: opts.confirmSupplemental,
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

export interface ISingleLaunchErrorResolution {
  readonly promptSupplemental: boolean;
  readonly message: string;
}

/** Classifies a single-target LaunchPreset error into supplemental prompt vs text. */
export function resolveSingleLaunchError(
  err: unknown,
  alreadyConfirmed: boolean
): ISingleLaunchErrorResolution {
  if (!alreadyConfirmed && isSupplementalConfirmationError(err)) {
    return {
      promptSupplemental: true,
      message: SUPPLEMENTAL_NOW_REQUIRED_MESSAGE,
    };
  }
  return {
    promptSupplemental: false,
    message: extractErrorMessage(err, LAUNCH_FALLBACK_ERROR),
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
  const singleDut =
    isSingleDut && availableDuts.length === 1 ? availableDuts[0].hostname : '';
  let pool = '';
  if (!isSingleDut && needsPool && availablePools.length === 1) {
    pool = availablePools[0];
  } else if (singleDut) {
    pool = resolveSingleDutPool(getDutPools(availableDuts[0]), '');
  }
  const duts =
    isLabqual && availableDuts.length === 1 ? [availableDuts[0].hostname] : [];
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
