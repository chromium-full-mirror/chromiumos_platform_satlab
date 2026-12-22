import {
  IPresetTestBuildInput,
  IPresetTestBuildResolution,
  ITestBuildOverride,
  trimText,
} from '../../models/presets';
import {
  formatResolvedTestBuildBadge,
  ITestBuildFieldState,
} from './test-build-helpers';

/** Picker context, not a launch request. Only explicit build IDs are sent. */
export interface ITestBuildChoice {
  readonly kind: IPresetTestBuildInput['kind'];
  readonly branch: string;
  readonly target: string;
  /**
   * Set until `target` is confirmed on a newly picked `branch`. Kept with the
   * choice so that hiding the editor or an OS refresh cannot skip the check.
   */
  readonly targetCheck?: 'loading' | 'failed';
}

export function initialChoice(input: IPresetTestBuildInput): ITestBuildChoice {
  return input.kind === 'android_build'
    ? {
        kind: input.kind,
        branch: input.defaultBranch,
        target: trimText(input.defaultTarget),
      }
    : {kind: input.kind, branch: '', target: ''};
}

export function availableInputs(
  res: IPresetTestBuildResolution | null
): readonly IPresetTestBuildInput[] {
  return res?.allowOverride && res.input
    ? [res.input, ...(res.alternativeInputs ?? [])]
    : [];
}

export function selectedInput(
  res: IPresetTestBuildResolution | null,
  choice?: ITestBuildChoice
): IPresetTestBuildInput | undefined {
  const inputs = availableInputs(res);
  return choice ? inputs.find(input => input.kind === choice.kind) : inputs[0];
}

/** A branch is only a suggestion filter. Changing it never means “launch latest”. */
export function evaluateChoice(
  res: IPresetTestBuildResolution | null,
  choice: ITestBuildChoice | undefined,
  value: string,
  fallbackRequired = false
) {
  const input = selectedInput(res, choice);
  const active = choice ?? (input && initialChoice(input));
  const required = !!choice || (res?.required ?? fallbackRequired);
  const explicit = required || !!value;
  const android = input?.kind === 'android_build' ? input : undefined;
  const targetRequired = !!android?.targetSelectable && explicit;
  const testTarget =
    value && targetRequired && active?.target !== android?.defaultTarget
      ? active?.target
      : undefined;
  const targetCheck = android?.targetSelectable
    ? choice?.targetCheck
    : undefined;
  const targets = android?.targetSelectable
    ? active?.target && !targetCheck
      ? [active.target]
      : []
    : android?.targets ?? [];
  let issue = '';
  if (choice && !input) {
    issue = 'Source unavailable';
  } else if (targetCheck) {
    issue =
      targetCheck === 'failed' ? 'Targets unavailable' : 'Loading targets';
  } else if (targetRequired && !active?.target) {
    issue = 'Target required';
  } else if (required && !value) {
    issue =
      input?.kind === 'drive_archive' ? 'Archive required' : 'Build required';
  }
  return {input, active, required, targetRequired, testTarget, targets, issue};
}

/** A refresh may change the default or remove a previously offered source. */
export function reconcileChoice(
  state: ITestBuildFieldState,
  next: IPresetTestBuildResolution | undefined
): ITestBuildFieldState | undefined {
  if (!next || (!state.value && !state.choice)) return undefined;
  const old = selectedInput(state.resolution, state.choice);
  if (!old) return undefined;
  const candidate = availableInputs(next).find(
    input => input.kind === old.kind
  );
  if (!candidate) return undefined;
  let choice = state.choice;
  if (!choice) {
    choice =
      next.input?.kind !== old.kind ? initialChoice(candidate) : undefined;
  } else if (
    old.kind === 'android_build' &&
    candidate.kind === 'android_build' &&
    choice.branch === old.defaultBranch &&
    choice.target === trimText(old.defaultTarget)
  ) {
    // Carry the new defaults unless the partner explicitly picked others. Keep
    // the reference when nothing changed, so that callers see no new choice.
    const defaults = initialChoice(candidate);
    if (
      defaults.branch !== choice.branch ||
      defaults.target !== choice.target
    ) {
      choice = defaults;
    }
  }
  const result = evaluateChoice(next, choice, state.value);
  const input = result.input;
  if (!input || old.kind !== input.kind) return undefined;
  if (
    input.kind === 'drive_archive' &&
    old.kind === 'drive_archive' &&
    input.driveType !== old.driveType
  )
    return undefined;
  if (input.kind === 'android_build' && old.kind === 'android_build') {
    // Compare the branch the build was picked from, not the carried default.
    const branch = state.choice?.branch ?? old.defaultBranch;
    if (input.branchLocked && branch !== input.defaultBranch) return undefined;
    if (
      choice &&
      !input.targetSelectable &&
      choice.target !== trimText(input.defaultTarget)
    )
      return undefined;
  }
  return {
    ...state,
    choice,
    resolution: next,
    required: result.required,
    isValid: !result.issue,
    issue: result.issue,
    testTarget: result.testTarget,
  };
}

/** The server infers the source only for legacy manual entries. */
export function explicitTestBuild(
  state?: ITestBuildFieldState | null
): ITestBuildOverride | undefined {
  if (!state?.isValid || !state.value) {
    return undefined;
  }
  const testSource = selectedInput(state.resolution, state.choice)?.kind;
  if (!testSource) {
    return undefined;
  }
  const testTarget = testSource === 'android_build' ? state.testTarget : '';
  return {
    testBuild: state.value,
    testSource,
    ...(testTarget ? {testTarget} : {}),
  };
}

/** Only effective overrides, never stale defaults, remain visible on a failed refresh. */
export function testBuildSummary(
  resolution: IPresetTestBuildResolution | undefined,
  state?: ITestBuildFieldState,
  refreshing = false
): string {
  if (state?.issue) return state.issue;
  if (state?.value) {
    const name = trimText(state.displayName) || state.value;
    const input = selectedInput(resolution ?? null, state.choice);
    if (input?.kind === 'drive_archive') return `Drive: ${name}`;
    if (input?.kind === 'android_build')
      return `Android: ${name}${
        state.testTarget ? ' · ' + state.testTarget : ''
      }`;
    return `Override: ${name}`;
  }
  return refreshing ? '' : formatResolvedTestBuildBadge(resolution);
}
