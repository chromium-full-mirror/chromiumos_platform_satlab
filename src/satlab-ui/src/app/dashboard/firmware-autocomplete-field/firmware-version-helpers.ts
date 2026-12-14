import {BARE_FIRMWARE_VERSION_RE, trimText} from '../../models/presets';

/** Maximum firmware suggestions rendered in the autocomplete panel. */
export const MAX_RENDERED_FIRMWARE_OPTIONS = 50;

export const FIRMWARE_PREFIX_ERROR =
  'Enter only the version number, e.g. 12345.67.0 (without "Google_<Board>.")';

export const FIRMWARE_FORMAT_ERROR = 'Use the format 12345.67.0';

export interface IFilterFirmwareSuggestionsOptions {
  readonly versions: readonly string[];
  readonly inputValue: string;
  readonly checklistFirmware: string;
  readonly showAll?: boolean;
  readonly limit?: number;
}

/**
 * Validates a LabQual firmware version input. Empty/whitespace is valid
 * (falls back to checklist firmware or Satlab stable firmware). Non-empty
 * values must be in bare `major.minor.patch` form without `Google_<Board>.`.
 */
export function validateFirmwareVersion(
  raw: string | null | undefined
): string | null {
  const trimmed = trimText(raw);
  if (!trimmed) {
    return null;
  }
  if (/^Google_/i.test(trimmed)) {
    return FIRMWARE_PREFIX_ERROR;
  }
  if (!BARE_FIRMWARE_VERSION_RE.test(trimmed)) {
    return FIRMWARE_FORMAT_ERROR;
  }
  return null;
}

/**
 * Returns true when trimmed `input` is non-empty and differs from trimmed
 * `checklistFirmware` (including when the checklist has no firmware set).
 */
export function isFirmwareOverride(
  input: string | null | undefined,
  checklistFirmware: string | null | undefined
): boolean {
  const current = trimText(input);
  const checklist = trimText(checklistFirmware);
  return current !== '' && current !== checklist;
}

/**
 * Returns the trimmed firmware override to send in `LaunchPresetRequest`, or
 * `''` when the input is blank, invalid, or unchanged from the checklist
 * firmware (D1: an untouched prefill follows the checklist at launch time).
 */
export function resolveFirmwareOverride(
  input: string | null | undefined,
  checklistFirmware: string | null | undefined
): string {
  const current = trimText(input);
  const checklist = trimText(checklistFirmware);
  if (
    !current ||
    current === checklist ||
    validateFirmwareVersion(current) !== null
  ) {
    return '';
  }
  return current;
}

/**
 * Formats the non-override helper hint for the firmware field (D3).
 *
 * When overridden, the field template renders the amber override cue + Reset
 * button instead.
 */
export function formatFirmwareDefaultHint(
  input: string | null | undefined,
  checklistFirmware: string | null | undefined
): string {
  const checklist = trimText(checklistFirmware);
  if (!checklist) {
    return 'Optional. Leave blank to use Satlab stable firmware.';
  }
  return trimText(input)
    ? `Checklist firmware ${checklist}. Edit to use a different version.`
    : `Blank uses the checklist firmware ${checklist}.`;
}

/**
 * Filters firmware suggestions by case-insensitive substring and caps the
 * rendered list to `limit` items. Shows all (up to `limit`) when `showAll` is
 * true, the input is blank, or it matches `checklistFirmware`.
 */
export function filterFirmwareSuggestions(
  opts: IFilterFirmwareSuggestionsOptions
): readonly string[] {
  const {
    versions,
    inputValue,
    checklistFirmware,
    showAll = false,
    limit = MAX_RENDERED_FIRMWARE_OPTIONS,
  } = opts;
  if (limit <= 0) {
    return [];
  }
  const trimmedInput = trimText(inputValue);
  const trimmedChecklist = trimText(checklistFirmware);
  if (
    showAll ||
    !trimmedInput ||
    (trimmedChecklist !== '' && trimmedInput === trimmedChecklist)
  ) {
    return versions.slice(0, limit);
  }
  const query = trimmedInput.toLowerCase();
  const filtered: string[] = [];
  for (const version of versions) {
    if (version.toLowerCase().includes(query)) {
      filtered.push(version);
      if (filtered.length >= limit) {
        break;
      }
    }
  }
  return filtered;
}

/**
 * Selects the newest (highest numeric) milestone from a list of numeric
 * milestone strings, returning `''` when empty.
 */
export function selectNewestMilestone(milestones: readonly string[]): string {
  let best = '';
  let bestNum = -1;
  for (const milestone of milestones) {
    const num = Number(milestone);
    if (Number.isFinite(num) && num > bestNum) {
      bestNum = num;
      best = milestone;
    }
  }
  return best || milestones[0] || '';
}
