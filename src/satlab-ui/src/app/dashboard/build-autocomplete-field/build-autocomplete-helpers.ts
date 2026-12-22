import {IPresetView, trimText} from '../../models/presets';
import {normalizeUniqueSorted} from '../../services/preset-build-suggestions.service';

export {trimText};

export interface IBuildLoadContext {
  readonly key: string;
  readonly deviceKey: string;
  readonly board: string;
  readonly model: string;
  readonly targets: readonly string[];
  readonly branchLookupTargets: readonly string[];
  readonly fixedBranch: string;
  readonly defaultBranch: string;
  readonly cycleBuild: string;
  readonly userBranch: string;
  readonly allowBranchSwitch: boolean;
  readonly autoOpenBranchPicker: boolean;
}

export interface IPresetBuildTargets {
  readonly osTargets: readonly string[];
  readonly testBranch: string;
  readonly testTargets: readonly string[];
  readonly testBranchProducts: readonly string[];
}

export interface ISuggestionLoadState {
  readonly enabled: boolean;
  readonly canSwitchBranch: boolean;
  readonly activeBranch: string;
  readonly builds: readonly string[];
  readonly resolvingBranch: boolean;
  readonly branchResolveFailed: boolean;
  readonly loadingBuilds: boolean;
  readonly buildsError: boolean;
  readonly branchPickerOpen: boolean;
  readonly branches: readonly string[];
  readonly loadingBranches: boolean;
  readonly branchesError: boolean;
}

export const INITIAL_SUGGESTION_STATE: ISuggestionLoadState = {
  enabled: false,
  canSwitchBranch: false,
  activeBranch: '',
  builds: [],
  resolvingBranch: false,
  branchResolveFailed: false,
  loadingBuilds: false,
  buildsError: false,
  branchPickerOpen: false,
  branches: [],
  loadingBranches: false,
  branchesError: false,
};

const TEST_TARGET_PRODUCTS: ReadonlyMap<string, readonly string[]> = new Map([
  ['desktop_test_suites_x86_64', ['aosp_x86_64_desktop']],
  ['desktop_test_suites_arm64', ['aosp_arm64_desktop']],
  ['test_suites_x86_64', ['aosp_x86_64', 'test_suites_x86_64']],
  [
    'test_suites_arm64',
    ['aosp_arm64_plus_armv7', 'aosp_arm64', 'test_suites_arm64'],
  ],
]);

/**
 * Extracts the Android product prefix before the first `-` (or the trimmed
 * target itself when no `-` is present or it leads the string).
 */
export function extractTargetProduct(target: string): string {
  const trimmed = trimText(target);
  const dashIdx = trimmed.indexOf('-');
  return dashIdx > 0 ? trimmed.slice(0, dashIdx) : trimmed;
}

/**
 * Maps an Android test-suite target name to the `TargetProducts` expected by
 * Android Build `ListBranchesRequest` (with raw prefix fallback for custom
 * targets).
 */
export function resolveTestBranchProducts(target: string): readonly string[] {
  const prefix = extractTargetProduct(target);
  return prefix ? TEST_TARGET_PRODUCTS.get(prefix) ?? [prefix] : [];
}

/**
 * Filters loaded build suggestions while keeping the full list visible when
 * `showAll` is true, the input is empty, or it exactly equals `cycleBuild`.
 * Substring matching remains case-insensitive.
 */
export function filterBuildSuggestions(
  builds: readonly string[],
  inputValue: string,
  cycleBuild: string,
  showAll = false
): readonly string[] {
  if (showAll) {
    return builds;
  }
  const trimmedInput = trimText(inputValue);
  const trimmedCycle = trimText(cycleBuild);
  if (!trimmedInput || (trimmedCycle !== '' && trimmedInput === trimmedCycle)) {
    return builds;
  }
  const query = trimmedInput.toLowerCase();
  return builds.filter(build => build.toLowerCase().includes(query));
}

/**
 * Collects unique, sorted OS build targets across presets that provision an OS.
 */
export function collectUniqueOsTargets(
  presets: readonly IPresetView[]
): readonly string[] {
  return normalizeUniqueSorted(
    presets
      .filter(preset => preset.requiresOsBuild)
      .map(preset => trimText(preset.osTarget))
  );
}

/**
 * Derives OS and test build suggestion targets for a single preset.
 *
 * `testTargets` is populated whenever `testTarget` is non-empty so presets
 * without a `test-branch` (the Phase 1 `REQUIRED`/`OPTIONAL` case) can browse
 * branches using `testBranchProducts`, while presets setting both `testBranch`
 * and `testTarget` automatically use fixed-branch mode.
 */
export function resolvePresetBuildTargets(
  preset: IPresetView
): IPresetBuildTargets {
  const osTarget = trimText(preset.osTarget);
  const testBranch = trimText(preset.testBranch);
  const testTarget = trimText(preset.testTarget);
  return {
    osTargets: osTarget ? [osTarget] : [],
    testBranch,
    testTargets: testTarget ? [testTarget] : [],
    testBranchProducts:
      !testBranch && testTarget ? resolveTestBranchProducts(testTarget) : [],
  };
}

/**
 * Resolves the targets passed to `ListAndroidBranches`: uses explicit
 * `branchLookupTargets` when non-empty, otherwise falls back to `[model, board]`.
 */
export function resolveBranchLookupTargets(
  branchLookupTargets: readonly string[],
  model: string,
  board: string
): readonly string[] {
  const explicit = normalizeUniqueSorted(branchLookupTargets);
  return explicit.length > 0 ? explicit : normalizeUniqueSorted([model, board]);
}

/** Computes an injective device-scope key for resetting branch state. */
export function computeDeviceKey(
  board: string,
  model: string,
  branchLookupTargets: readonly string[]
): string {
  const normalizedBoard = trimText(board);
  const normalizedModel = trimText(model);
  return JSON.stringify([
    normalizedBoard,
    normalizedModel,
    resolveBranchLookupTargets(
      branchLookupTargets,
      normalizedModel,
      normalizedBoard
    ),
  ]);
}

export interface IBuildContextInputs {
  readonly board: string;
  readonly model: string;
  readonly targets: readonly string[];
  readonly branchLookupTargets: readonly string[];
  readonly fixedBranch: string;
  /** Optional preselected branch when branch switching remains allowed. */
  readonly defaultBranch?: string;
  readonly cycleBuild: string;
  readonly allowBranchSwitch: boolean;
  readonly autoOpenBranchPicker: boolean;
}

/**
 * Builds a normalized suggestion load context and injective deduplication key.
 * When `board` or `targets` is empty, `key` is `''` (suggestions disabled).
 */
export function createBuildLoadContext(
  params: IBuildContextInputs,
  userBranch: string,
  retryNonce = 0
): IBuildLoadContext {
  const board = trimText(params.board);
  const model = trimText(params.model);
  const targets = normalizeUniqueSorted(params.targets);
  const branchLookupTargets = resolveBranchLookupTargets(
    params.branchLookupTargets,
    model,
    board
  );
  const fixedBranch = trimText(params.fixedBranch);
  const defaultBranch = trimText(params.defaultBranch);
  const cycleBuild = trimText(params.cycleBuild);
  const resolvedUserBranch = fixedBranch ? '' : trimText(userBranch);
  const allowBranchSwitch = params.allowBranchSwitch && !fixedBranch;
  const autoOpenBranchPicker = params.autoOpenBranchPicker && allowBranchSwitch;
  const deviceKey = JSON.stringify([board, model, branchLookupTargets]);
  const key =
    board && targets.length > 0
      ? JSON.stringify([
          board,
          model,
          targets,
          branchLookupTargets,
          fixedBranch,
          defaultBranch,
          cycleBuild,
          resolvedUserBranch,
          allowBranchSwitch,
          autoOpenBranchPicker,
          retryNonce,
        ])
      : '';
  return {
    key,
    deviceKey,
    board,
    model,
    targets,
    branchLookupTargets,
    fixedBranch,
    defaultBranch,
    cycleBuild,
    userBranch: resolvedUserBranch,
    allowBranchSwitch,
    autoOpenBranchPicker,
  };
}

/** Ensures the active branch appears in the branch dropdown options. */
export function computeBranchOptions(
  state: ISuggestionLoadState
): readonly string[] {
  const {activeBranch, branches} = state;
  return activeBranch && !branches.includes(activeBranch)
    ? [activeBranch, ...branches]
    : branches;
}

/** Computes the label for the branch switcher toggle button. */
export function computeBranchToggleLabel(state: ISuggestionLoadState): string {
  if (state.branchPickerOpen) {
    return 'Hide branch';
  }
  return state.activeBranch ? 'Change branch' : 'Browse builds by branch';
}

/** Computes the fallback caption when no active branch is selected. */
export function computeNoBranchCaption(state: ISuggestionLoadState): string {
  if (state.branchResolveFailed) {
    return state.canSwitchBranch
      ? "Couldn't load build suggestions. Browse by branch or enter a build ID."
      : "Couldn't load build suggestions. Enter a build ID above.";
  }
  return state.canSwitchBranch
    ? 'Browse builds by branch or enter a build ID.'
    : 'Enter a build ID above.';
}
