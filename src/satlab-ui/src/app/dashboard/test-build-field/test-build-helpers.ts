import {
  IDriveFile,
  IPresetTestBuildResolution,
  IResolvedTestBuild,
  IXtsPinVariant,
  trimText,
} from '../../models/presets';
import type {ITestBuildChoice} from './test-build-choice';

/** Debounce delay applied to `osBuild` edits before re-resolving test builds. */
export const TEST_BUILD_DEBOUNCE_MS = 300;

/** Maximum Drive archive suggestions rendered in the autocomplete panel. */
export const MAX_RENDERED_DRIVE_OPTIONS = 50;

/** Snapshot emitted by `TestBuildFieldComponent` whenever its state changes. */
export interface ITestBuildFieldState {
  /**
   * Trimmed override value to send in `LaunchPresetRequest`, or `''` when the
   * server-resolved default should be used.
   */
  readonly value: string;
  /** Partner changes to the source, branch, or target, retained while hidden. */
  readonly choice?: ITestBuildChoice;
  readonly testTarget?: string;
  readonly issue?: string;
  /** Friendly Drive filename when known; `value` remains the submitted ID. */
  readonly displayName?: string;
  /** Effective requirement state (`resolution.required` once loaded, else fallback). */
  readonly required: boolean;
  /** True when all active source, target and build requirements are met. */
  readonly isValid: boolean;
  /** True while waiting for the debounce or the resolution RPC. */
  readonly loading: boolean;
  /** Latest server resolution for this preset, or `null` before load / on error. */
  readonly resolution: IPresetTestBuildResolution | null;
  /** True when the latest `ResolvePresetTestBuilds` RPC failed. */
  readonly error: boolean;
}

export interface IFilterDriveFilesOptions {
  readonly files: readonly IDriveFile[];
  readonly inputValue: string;
  readonly showAll?: boolean;
  readonly limit?: number;
}

export interface IResolveDriveDisplayOptions {
  readonly value: string | null | undefined;
  readonly selectedFile: IDriveFile | null;
  readonly files: readonly IDriveFile[];
  readonly variants: readonly IXtsPinVariant[];
}

/** Returns true when two `ITestBuildFieldState` snapshots are identical. */
export function areTestBuildFieldStatesEqual(
  a: ITestBuildFieldState | null,
  b: ITestBuildFieldState
): boolean {
  return (
    a !== null &&
    a.value === b.value &&
    a.choice === b.choice &&
    a.testTarget === b.testTarget &&
    a.issue === b.issue &&
    a.displayName === b.displayName &&
    a.required === b.required &&
    a.isValid === b.isValid &&
    a.loading === b.loading &&
    a.error === b.error &&
    a.resolution === b.resolution
  );
}

/** Returns the preferred display label for a resolved default build. */
export function getResolvedBuildLabel(
  defaultBuild: IResolvedTestBuild
): string {
  return trimText(defaultBuild.displayName) || trimText(defaultBuild.buildId);
}

/**
 * Formats a compact badge label summarizing a preset's resolved default test
 * build for bulk-launch rows (empty when no default test build applies).
 */
export function formatResolvedTestBuildBadge(
  resolution: IPresetTestBuildResolution | null | undefined
): string {
  if (!resolution) {
    return '';
  }
  const db = resolution.defaultBuild;
  const label = getResolvedBuildLabel(db);
  switch (db.source) {
    case 'PINNED':
      return label ? `Pinned: ${label}` : 'Pinned';
    case 'PINNED_MULTI_ARCH':
      return label ? `Pinned: ${label}` : 'Multi-arch pin';
    case 'TEST_BRANCH': {
      const branch = trimText(db.branch);
      return branch ? `Branch: ${branch}` : 'Test branch';
    }
    case 'OS_BUILD':
      return 'Matches OS build';
    default:
      return '';
  }
}

function formatProvenanceSuffix(defaultBuild: IResolvedTestBuild): string {
  const parts: string[] = [];
  const branch = trimText(defaultBuild.branch);
  const device = trimText(defaultBuild.device);
  if (branch) {
    parts.push(`on ${branch}`);
  }
  if (device) {
    parts.push(`for ${device}`);
  }
  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

function formatFallbackHint(required: boolean, isDrive: boolean): string {
  if (!required) {
    return 'Optional. Leave blank to use the default test build.';
  }
  return isDrive
    ? 'Required. Select a Drive archive or enter a file ID.'
    : 'Required. Select or enter a test build ID.';
}

/**
 * Formats the default helper hint from structured server resolution fields
 * (`source`, `buildId`, `displayName`, `device`, `branch`).
 */
export function formatResolvedTestBuildHint(
  resolution: IPresetTestBuildResolution | null,
  fallbackRequired: boolean
): string {
  if (!resolution) {
    return formatFallbackHint(fallbackRequired, false);
  }
  const db = resolution.defaultBuild;
  const label = getResolvedBuildLabel(db);
  const suffix = formatProvenanceSuffix(db);
  const isDrive = resolution.input?.kind === 'drive_archive';
  if (resolution.required && !resolution.allowOverride) {
    return 'A test build is required, but this preset does not allow overrides.';
  }
  if (resolution.required && db.source !== 'PINNED_MULTI_ARCH') {
    return formatFallbackHint(true, isDrive);
  }
  switch (db.source) {
    case 'PINNED':
      return label
        ? `Default: pinned ${label}${suffix}. Leave blank to use it.`
        : `Default: pinned test build${suffix}. Leave blank to use it.`;
    case 'PINNED_MULTI_ARCH':
      if (resolution.required) {
        return label
          ? `Required. Choose an architecture variant below (${label}).`
          : 'Required. Choose a matching architecture variant below.';
      }
      return label
        ? `Default: multi-arch pin (${label})${suffix}. Leave blank to use it.`
        : `Default: multi-arch pin${suffix}. Leave blank to use it.`;
    case 'TEST_BRANCH': {
      const branch = trimText(db.branch);
      return branch
        ? `Default: latest build on ${branch}. Leave blank to use it.`
        : 'Default: latest build from test branch. Leave blank to use it.';
    }
    case 'OS_BUILD':
      return label
        ? `Default: OS build ${label}. Leave blank to use it.`
        : 'Default: matches the selected OS build. Leave blank to use it.';
    default:
      return formatFallbackHint(resolution.required, isDrive);
  }
}

/** Distinguishes an override from selecting a recommended or required build. */
export function isTestBuildOverridden(
  value: string,
  resolution: IPresetTestBuildResolution | null,
  fallbackRequired: boolean
): boolean {
  const build = trimText(value);
  if (!build) {
    return false;
  }
  if (!resolution) {
    return !fallbackRequired;
  }
  const {defaultBuild, input, required} = resolution;
  switch (defaultBuild.source) {
    case 'PINNED_MULTI_ARCH': {
      const variants =
        input?.kind === 'drive_archive' ? input.pinnedVariants : [];
      return !variants.some(
        variant =>
          build === getPinnedVariantValue(variant) ||
          build === getPinnedVariantLabel(variant)
      );
    }
    case 'PINNED':
    case 'OS_BUILD':
      return (
        build !== trimText(defaultBuild.buildId) &&
        build !== trimText(defaultBuild.displayName) &&
        (!required || !!getResolvedBuildLabel(defaultBuild))
      );
    case 'TEST_BRANCH':
      return true;
    default:
      return !required;
  }
}

/** Formats the concise label shown next to `Reset` for a true override. */
export function formatTestBuildOverrideLabel(
  resolution: IPresetTestBuildResolution | null
): string {
  if (!resolution) {
    return 'Overrides default test build';
  }
  const db = resolution.defaultBuild;
  const label = getResolvedBuildLabel(db);
  switch (db.source) {
    case 'PINNED':
      return label
        ? `Overrides pinned ${label}`
        : 'Overrides pinned test build';
    case 'PINNED_MULTI_ARCH':
      return label ? `Overrides pinned ${label}` : 'Overrides multi-arch pin';
    case 'TEST_BRANCH': {
      const branch = trimText(db.branch);
      return branch ? `Overrides branch ${branch}` : 'Overrides test branch';
    }
    case 'OS_BUILD':
      return label ? `Overrides OS build ${label}` : 'Overrides OS build';
    default:
      return resolution.required
        ? 'Custom test build'
        : 'Overrides default test build';
  }
}

/** Formats the placeholder text for the Google Drive archive input. */
export function formatDrivePlaceholder(driveType: string): string {
  const suite = trimText(driveType).toUpperCase();
  return suite
    ? `Search ${suite} archive or paste Drive file ID`
    : 'Search archive or paste Drive file ID';
}

/** Returns the canonical value to submit when selecting a pinned variant. */
export function getPinnedVariantValue(variant: IXtsPinVariant): string {
  return trimText(variant.testBuild) || trimText(variant.testBuildName);
}

/** Returns the human-readable label for a pinned variant quick-pick button. */
export function getPinnedVariantLabel(variant: IXtsPinVariant): string {
  return trimText(variant.testBuildName) || trimText(variant.testBuild);
}

/**
 * Resolves the human-readable filename to display inside the Drive input for a
 * canonical Drive file ID (falling back to the raw value when unknown).
 */
export function resolveDriveDisplayText(
  opts: IResolveDriveDisplayOptions
): string {
  const raw = opts.value ?? '';
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  if (opts.selectedFile && opts.selectedFile.id === trimmed) {
    return opts.selectedFile.name;
  }
  const fileMatch = opts.files.find(file => file.id === trimmed);
  if (fileMatch) {
    return fileMatch.name;
  }
  const variantMatch = opts.variants.find(
    variant => trimText(variant.testBuild) === trimmed
  );
  if (variantMatch) {
    return getPinnedVariantLabel(variantMatch);
  }
  return raw;
}

/**
 * Filters Drive archive suggestions by case-insensitive substring against both
 * `name` and `id`, capped to `limit` items.
 */
export function filterDriveFiles(
  opts: IFilterDriveFilesOptions
): readonly IDriveFile[] {
  const {
    files,
    inputValue,
    showAll = false,
    limit = MAX_RENDERED_DRIVE_OPTIONS,
  } = opts;
  if (limit <= 0) {
    return [];
  }
  const trimmed = trimText(inputValue);
  if (showAll || !trimmed) {
    return files.slice(0, limit);
  }
  const query = trimmed.toLowerCase();
  const filtered: IDriveFile[] = [];
  for (const file of files) {
    if (
      file.name.toLowerCase().includes(query) ||
      file.id.toLowerCase().includes(query)
    ) {
      filtered.push(file);
      if (filtered.length >= limit) {
        break;
      }
    }
  }
  return filtered;
}
