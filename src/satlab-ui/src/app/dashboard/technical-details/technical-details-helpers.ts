import {
  formatDeviceKey,
  IAssignmentView,
  IDutLaunchProgress,
  ILaunchAssignmentPresetsResult,
  ILaunchPresetResult,
  IPresetView,
  PresetTab,
  toSafeHttpsUrl,
  trimText,
} from '../../models/presets';

/** One label/value line of the collapsed Technical details section. */
export interface ITechnicalDetailRow {
  readonly label: string;
  readonly value: string;
  /** Renders the value in the monospace style (commands, links, errors). */
  readonly mono?: boolean;
}

/**
 * What one launch attempt left behind. `qualifier` names the DUT or preset it
 * belongs to (e.g. "Command (dut-1)"); the call as a whole has none.
 */
export interface ILaunchOutcome {
  readonly qualifier?: string;
  readonly resolvedTestBuild?: string;
  readonly command?: string;
  /** Raw job links as returned by the server. */
  readonly buildLinks?: readonly string[];
  /** Raw error message. */
  readonly error?: string;
}

/** Everything the three launch flows can contribute to Technical details. */
export interface ITechnicalDetailsSource {
  readonly assignment: IAssignmentView;
  /** The preset being launched, or the chosen presets in checklist order. */
  readonly presets: readonly IPresetView[];
  /** True for Run All, which launches the presets concurrently. */
  readonly bulk?: boolean;
  readonly outcomes?: readonly ILaunchOutcome[];
  /** Effective bare firmware override for a LabQual launch, if any. */
  readonly firmwareOverride?: string;
}

/** Most presets Run All launches at the same time. */
export const RUN_ALL_CONCURRENCY = 4;

const SEPARATOR = ' \u00b7 ';
const OVERRIDES_NOTE = 'Device-specific overrides applied';

const TAB_LABELS: Readonly<Record<PresetTab, string>> = {
  SUITE: 'Suite',
  TEST: 'Test',
  TESTPLAN: 'Testplan',
  AVL: 'AVL',
  LABQUAL: 'LabQual',
  UNKNOWN: 'Unknown',
};

export function formatPresetTabLabel(tab: PresetTab): string {
  return TAB_LABELS[tab] ?? TAB_LABELS.UNKNOWN;
}

/** Formats the LabQual Firmware row in Technical details. */
export function formatFirmwareTechnicalDetail(
  checklistFirmware: string | null | undefined,
  overrideFirmware: string | null | undefined
): string {
  const checklist = trimText(checklistFirmware);
  const override = trimText(overrideFirmware);
  if (override && override !== checklist) {
    return checklist
      ? `${override} (overrides checklist firmware ${checklist})`
      : `${override} (overrides Satlab stable firmware)`;
  }
  return checklist ? `${checklist} (from checklist)` : 'Satlab stable firmware';
}

/**
 * Formats a resolved test build ID and optional distinct display name (e.g.
 * `android-gts-12.zip (1aBc...)`), or `''` when neither is present.
 */
export function formatResolvedTestBuildDetail(
  buildId: string | null | undefined,
  displayName: string | null | undefined
): string {
  const id = trimText(buildId);
  const name = trimText(displayName);
  if (!id && !name) {
    return '';
  }
  if (name && id && name !== id) {
    return `${name} (${id})`;
  }
  return name || id;
}

function joinParts(parts: readonly string[]): string {
  return parts.filter(Boolean).join(SEPARATOR);
}

function checklistValue(assignment: IAssignmentView): string {
  return joinParts([
    assignment.displayName,
    formatDeviceKey(assignment.board, assignment.model),
    `Cycle ${assignment.cycle}`,
    assignment.assignmentId && `ID ${assignment.assignmentId}`,
  ]);
}

function presetValue(preset: IPresetView): string {
  return joinParts([
    preset.displayName,
    `v${preset.presetVersion}`,
    formatPresetTabLabel(preset.tab),
    preset.presetId && `ID ${preset.presetId}`,
  ]);
}

/** Names the overridden presets when there is more than one to tell apart. */
function overridesValue(presets: readonly IPresetView[]): string {
  const overridden = presets.filter(preset => preset.overridden);
  if (overridden.length === 0) {
    return '';
  }
  return presets.length === 1
    ? OVERRIDES_NOTE
    : `${OVERRIDES_NOTE} (${overridden.map(p => p.displayName).join(', ')})`;
}

/**
 * Describes one target-like field across the presets: the value itself when
 * every preset that defines it agrees, otherwise each value with the presets
 * that use it, e.g. "brya-a (CTS Core Suite), brya-b (GTS Suite)".
 */
function targetValue(
  presets: readonly IPresetView[],
  read: (preset: IPresetView) => string
): string {
  const namesByValue = new Map<string, string[]>();
  for (const preset of presets) {
    const value = read(preset).trim();
    if (value) {
      namesByValue.set(value, [
        ...(namesByValue.get(value) ?? []),
        preset.displayName,
      ]);
    }
  }
  const entries = Array.from(namesByValue.entries());
  return entries.length === 1
    ? entries[0][0]
    : entries
        .map(([value, names]) => `${value} (${names.join(', ')})`)
        .join(', ');
}

/** Rows of one kind, one per outcome value, labelled with the qualifier. */
function outcomeRows(
  label: string,
  outcomes: readonly ILaunchOutcome[],
  read: (outcome: ILaunchOutcome) => readonly string[]
): ITechnicalDetailRow[] {
  return outcomes.flatMap(outcome =>
    read(outcome).map(value => ({
      label: outcome.qualifier ? `${label} (${outcome.qualifier})` : label,
      value,
      mono: true,
    }))
  );
}

/** Trimmed links of an outcome that do, or do not, pass the HTTPS check. */
function linksOf(outcome: ILaunchOutcome, safe: boolean): string[] {
  return (outcome.buildLinks ?? [])
    .map(link => link.trim())
    .filter(link => (toSafeHttpsUrl(link) !== null) === safe);
}

/**
 * Builds the Technical details rows in their fixed order (checklist, presets,
 * config, targets, firmware, concurrency, then per launch: commands, job
 * links, errors, blocked links), omitting every row that has no value.
 */
export function buildTechnicalDetailRows(
  source: ITechnicalDetailsSource
): ITechnicalDetailRow[] {
  const {assignment, presets} = source;
  const outcomes = source.outcomes ?? [];
  const labqualPreset = presets.find(preset => preset.tab === 'LABQUAL');
  const throttled =
    Boolean(source.bulk) && presets.length > RUN_ALL_CONCURRENCY;
  const rows: ITechnicalDetailRow[] = [
    {label: 'Checklist', value: checklistValue(assignment)},
    ...presets.map(preset => ({label: 'Preset', value: presetValue(preset)})),
    {label: 'Config', value: overridesValue(presets)},
    {label: 'OS target', value: targetValue(presets, p => p.osTarget)},
    {label: 'Test target', value: targetValue(presets, p => p.testTarget)},
    {label: 'Test branch', value: targetValue(presets, p => p.testBranch)},
    {
      label: 'Firmware',
      value: labqualPreset
        ? formatFirmwareTechnicalDetail(
            labqualPreset.firmwareVersion,
            source.firmwareOverride
          )
        : '',
    },
    {
      label: 'Concurrency',
      value: throttled ? `Up to ${RUN_ALL_CONCURRENCY} presets at a time` : '',
    },
    ...outcomeRows('Test build', outcomes, o => [o.resolvedTestBuild ?? '']),
    ...outcomeRows('Command', outcomes, o => [o.command ?? '']),
    ...outcomeRows('Job link', outcomes, o => linksOf(o, true)),
    ...outcomeRows('Error', outcomes, o => [o.error ?? '']),
    ...outcomeRows('Blocked link', outcomes, o => linksOf(o, false)),
  ];
  return rows.filter(row => row.value.trim() !== '');
}

/** State of a single-preset launch (Standard or LabQual) to describe. */
export interface IPresetLaunchState {
  readonly result: ILaunchPresetResult | null;
  readonly labqualRows: readonly IDutLaunchProgress[];
  /** Raw message of the error shown in the dialog's error box, if any. */
  readonly errorDetail: string;
  /** Effective bare firmware override for a LabQual launch, if any. */
  readonly firmwareOverride?: string;
}

/** Technical details of the launch dialog: one preset, one or many DUTs. */
export function buildPresetLaunchDetails(
  assignment: IAssignmentView,
  preset: IPresetView,
  state: IPresetLaunchState
): ITechnicalDetailRow[] {
  return buildTechnicalDetailRows({
    assignment,
    presets: [preset],
    firmwareOverride: state.firmwareOverride,
    outcomes: [
      {
        resolvedTestBuild: formatResolvedTestBuildDetail(
          state.result?.resolvedTestBuild,
          state.result?.resolvedTestBuildName
        ),
        command: state.result?.cliPreview,
        buildLinks: state.result?.buildLinks,
        error: state.errorDetail,
      },
      ...state.labqualRows.map(row => ({
        qualifier: row.dutHostname,
        command: row.result?.cliPreview,
        buildLinks: row.result?.buildLinks,
        error: row.errorDetail,
      })),
    ],
  });
}

/** State of a Run All launch to describe. */
export interface IRunAllLaunchState {
  readonly result: ILaunchAssignmentPresetsResult | null;
  /** Raw message of the error shown in the dialog's error box, if any. */
  readonly errorDetail: string;
}

/**
 * Returns the name of the checklist preset whose ID starts a Run All failure
 * entry (`<preset id>: <reason>`), or undefined when it names none.
 */
function failedPresetName(
  assignment: IAssignmentView,
  entry: string
): string | undefined {
  const colon = entry.indexOf(':');
  const presetId = colon > 0 ? entry.slice(0, colon).trim() : '';
  if (!presetId) {
    return undefined;
  }
  return assignment.presets.find(preset => preset.presetId === presetId)
    ?.displayName;
}

/** Technical details of the Run All dialog: the chosen presets, one pool. */
export function buildRunAllDetails(
  assignment: IAssignmentView,
  chosenPresets: readonly IPresetView[],
  state: IRunAllLaunchState
): ITechnicalDetailRow[] {
  const nameOf = (presetId: string): string =>
    assignment.presets.find(preset => preset.presetId === presetId)
      ?.displayName ?? presetId;
  return buildTechnicalDetailRows({
    assignment,
    presets: chosenPresets,
    bulk: true,
    outcomes: [
      {error: state.errorDetail},
      ...(state.result?.results ?? []).map(item => ({
        qualifier: nameOf(item.presetId),
        resolvedTestBuild: formatResolvedTestBuildDetail(
          item.resolvedTestBuild,
          item.resolvedTestBuildName
        ),
        command: item.cliPreview,
        buildLinks: item.buildLinks,
      })),
      ...(state.result?.errors ?? []).map(entry => ({
        qualifier: failedPresetName(assignment, entry),
        error: entry,
      })),
    ],
  });
}

/**
 * Plain-text form of the rows for the clipboard: one `Label: value` entry per
 * row. Continuation lines of a multi-line value are indented so that every
 * line starting at column 0 begins a row.
 */
export function formatTechnicalDetailsText(
  rows: readonly ITechnicalDetailRow[]
): string {
  return rows
    .map(row => `${row.label}: ${row.value.replace(/\r?\n/g, '\n  ')}`)
    .join('\n');
}
