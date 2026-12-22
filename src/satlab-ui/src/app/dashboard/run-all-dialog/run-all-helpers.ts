import {
  extractFriendlyError,
  getBulkSkipReason,
  getNonLaunchableReason,
  IAssignmentView,
  IPresetTestBuildResolution,
  IPresetView,
  isBulkLaunchable,
} from '../../models/presets';
import {ILaunchErrorCopy, LAUNCH_FALLBACK_ERROR} from '../dialog-helpers';

/** Partner copy for a failed LaunchAssignmentPresets call. */
export const RUN_ALL_ERROR_COPY: ILaunchErrorCopy = {
  supplementalRequired:
    'This checklist was completed while this dialog was open. Confirm ' +
    'extra runs below to launch anyway.',
  fallback: "Couldn't launch these presets.",
};

/**
 * Words that follow "pool" in prose ("pool is required", "POOL preset does
 * not accept ...") and must never be highlighted as a pool name.
 */
const POOL_STOPWORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'and',
  'are',
  'be',
  'cannot',
  'does',
  'empty',
  'for',
  'is',
  'missing',
  'must',
  'name',
  'not',
  'of',
  'or',
  'preset',
  'presets',
  'required',
  'specified',
  'the',
  'to',
  'was',
  'were',
]);

/**
 * A pool identifier; may contain dots but never ends with one, so sentence
 * punctuation ("... in pool foo.") is not highlighted.
 */
const POOL_ID_PATTERN = '[A-Za-z0-9_-](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?';
/** `pool "name"` or `pool 'name'` (optionally `pool: "name"`). */
const QUOTED_POOL_RE = /^(.*?\bpool\s*[=:]?\s*)(["'])([^"']+)\2(.*)$/i;
/** `pool=name` or `pool: name`. */
const EXPLICIT_POOL_RE = new RegExp(
  String.raw`^(.*?\bpool\s*[=:]\s*)(${POOL_ID_PATTERN})(.*)$`,
  'i'
);
/** `in pool name` or `matching pool name`. */
const IN_POOL_RE = new RegExp(
  String.raw`^(.*?\b(?:in|matching)\s+pool\s+)(${POOL_ID_PATTERN})(.*)$`,
  'i'
);
/** Any other `pool name` (still skipping English stopwords). */
const BARE_POOL_RE = new RegExp(
  String.raw`^(.*?\bpool\s+)(${POOL_ID_PATTERN})(.*)$`,
  'i'
);

export interface ISkippedPresetItem {
  readonly preset: IPresetView;
  readonly reason: string;
}

/** Presets of a checklist that a Run All launch left out, by reason. */
export interface IExcludedCounts {
  readonly toRunIndividually: number;
  readonly cantBeLaunched: number;
  readonly notSelected: number;
}

/** Count labels shared by the form's "Not included" line and the result. */
export const EXCLUDED_COUNT_LABELS: Readonly<
  Record<keyof IExcludedCounts, string>
> = {
  toRunIndividually: 'to run individually',
  cantBeLaunched: "can't be launched here",
  notSelected: 'not selected',
};

/** One failure line: a friendly summary with an optional pool highlight. */
export interface IFailureDisplayParts {
  readonly presetName: string;
  readonly beforeCode: string;
  readonly codeToken: string;
  readonly afterCode: string;
}

export interface IClassifiedPresets {
  readonly runnable: readonly IPresetView[];
  readonly individualSkipped: readonly ISkippedPresetItem[];
  readonly unsupported: readonly ISkippedPresetItem[];
}

/** Whether Run All can collect this preset's test build inline. */
export function hasTestBuildPicker(
  resolution: IPresetTestBuildResolution | undefined
): boolean {
  return Boolean(resolution?.allowOverride && resolution.input);
}

/**
 * Sorts a checklist's presets into runnable, individual and unsupported.
 *
 * When `resolutionsById` includes a preset's server-resolved `required` flag,
 * it overrides the static `preset.testBuild === 'REQUIRED'` gate (while
 * LabQual, single-DUT, and non-launchable rules remain unchanged).
 */
export function classifyAssignmentPresets(
  assignment: IAssignmentView,
  presetsById: Map<string, IPresetView>,
  resolutionsById?: ReadonlyMap<string, IPresetTestBuildResolution>
): IClassifiedPresets {
  const runnable: IPresetView[] = [];
  const individualSkipped: ISkippedPresetItem[] = [];
  const unsupported: ISkippedPresetItem[] = [];
  for (const preset of assignment.presets) {
    presetsById.set(preset.presetId, preset);
    if (!preset.launchable) {
      unsupported.push({preset, reason: getNonLaunchableReason(assignment)});
      continue;
    }
    if (preset.tab === 'LABQUAL' || preset.singleDut) {
      individualSkipped.push({
        preset,
        reason: getBulkSkipReason(preset) ?? 'Must be run individually',
      });
      continue;
    }
    const resolution = resolutionsById?.get(preset.presetId);
    const needsIndividualInput = resolution
      ? resolution.required && !hasTestBuildPicker(resolution)
      : !isBulkLaunchable(preset);
    if (needsIndividualInput) {
      individualSkipped.push({
        preset,
        reason:
          resolution?.defaultBuild.source === 'PINNED_MULTI_ARCH'
            ? 'Choose an architecture-specific test build'
            : getBulkSkipReason(preset) ?? 'Requires a test build ID',
      });
    } else {
      runnable.push(preset);
    }
  }
  return {runnable, individualSkipped, unsupported};
}

/** The form's "Not included" counts, e.g. "3 to run individually". */
export function formatExcludedSummary(
  individualCount: number,
  unsupportedCount: number
): string {
  const summaryParts: string[] = [];
  if (individualCount > 0) {
    summaryParts.push(
      `${individualCount} ${EXCLUDED_COUNT_LABELS.toRunIndividually}`
    );
  }
  if (unsupportedCount > 0) {
    summaryParts.push(
      `${unsupportedCount} ${EXCLUDED_COUNT_LABELS.cantBeLaunched}`
    );
  }
  return summaryParts.join(' \u00b7 ');
}

/**
 * Counts the presets a finished Run All launch left out. Presets the user
 * unchecked are "not selected"; presets that cannot be launched keep that
 * reason; everything else the dialog or the server set aside (LabQual,
 * single-DUT, test-build presets, and IDs the server skipped that this
 * dialog expected to run) is still to run individually.
 */
export function countExcludedPresets(
  classified: IClassifiedPresets,
  chosenIds: ReadonlySet<string>,
  serverSkippedIds: readonly string[]
): IExcludedCounts {
  const cantBeLaunched = new Set(
    classified.unsupported.map(item => item.preset.presetId)
  );
  const notSelected = new Set(
    classified.runnable
      .map(preset => preset.presetId)
      .filter(id => !chosenIds.has(id))
  );
  const toRunIndividually = new Set(
    [
      ...classified.individualSkipped.map(item => item.preset.presetId),
      ...serverSkippedIds,
    ].filter(id => !cantBeLaunched.has(id) && !notSelected.has(id))
  );
  return {
    toRunIndividually: toRunIndividually.size,
    cantBeLaunched: cantBeLaunched.size,
    notSelected: notSelected.size,
  };
}

/**
 * Turns one `<preset id>: <raw message>` entry of a Run All result into a
 * failure line: the preset's name, a friendly summary of the message (raw RPC
 * and storage details stay in Technical details) and, when the summary names
 * a pool, that pool as a highlighted token.
 */
export function formatFailureParts(
  rawError: string,
  presetsById: ReadonlyMap<string, IPresetView>
): IFailureDisplayParts {
  const colonIdx = rawError.indexOf(':');
  let presetName = '';
  let detail = rawError;
  if (colonIdx > 0) {
    const preset = presetsById.get(rawError.slice(0, colonIdx).trim());
    if (preset) {
      presetName = preset.displayName;
      detail = rawError.slice(colonIdx + 1).trim();
    }
  }
  const summary = extractFriendlyError(
    {message: detail},
    LAUNCH_FALLBACK_ERROR
  ).summary;
  const quoted = summary.match(QUOTED_POOL_RE);
  if (quoted) {
    return {
      presetName,
      beforeCode: quoted[1],
      codeToken: quoted[3],
      afterCode: quoted[4],
    };
  }
  for (const re of [EXPLICIT_POOL_RE, IN_POOL_RE, BARE_POOL_RE]) {
    const match = summary.match(re);
    if (match && !POOL_STOPWORDS.has(match[2].toLowerCase())) {
      return {
        presetName,
        beforeCode: match[1],
        codeToken: match[2],
        afterCode: match[3],
      };
    }
  }
  return {presetName, beforeCode: summary, codeToken: '', afterCode: ''};
}
