import {
  DutLaunchState,
  IDutLaunchProgress,
  ILaunchPresetResult,
  isSupplementalConfirmationError,
  toFailedDutProgress,
} from '../../models/presets';

/**
 * How a row is presented: its launch state, except that a row waiting for the
 * extra-run confirmation is `unconfirmed` rather than a failure.
 */
export type DutRowTone = DutLaunchState | 'unconfirmed';

export function dutRowTone(row: IDutLaunchProgress): DutRowTone {
  return row.state === 'failed' && row.supplementalRequired
    ? 'unconfirmed'
    : row.state;
}

/**
 * Formats a DUT count with singular or plural unit (e.g. "1 DUT", "3 DUTs").
 */
export function formatDutCount(count: number): string {
  return `${count} ${count === 1 ? 'DUT' : 'DUTs'}`;
}

/**
 * Splits free-form hostname input on commas and whitespace, deduplicating entries.
 */
export function parseHostnames(value: string): string[] {
  return Array.from(
    new Set(
      (value ?? '')
        .split(/[\s,]+/)
        .map(h => h.trim())
        .filter(Boolean)
    )
  );
}

/**
 * Merges a batch of sequential DUT progress updates into an existing progress list.
 */
export function mergeDutProgress(
  prior: readonly IDutLaunchProgress[],
  batch: readonly IDutLaunchProgress[]
): readonly IDutLaunchProgress[] {
  if (prior.length === 0) {
    return batch;
  }
  const byHost = new Map(batch.map(row => [row.dutHostname, row]));
  return prior.map(row => byHost.get(row.dutHostname) ?? row);
}

/**
 * Replaces the matching DUT entry in a progress list.
 */
export function patchDutRow(
  rows: readonly IDutLaunchProgress[],
  updated: IDutLaunchProgress
): readonly IDutLaunchProgress[] {
  return rows.map(row =>
    row.dutHostname === updated.dutHostname ? updated : row
  );
}

/**
 * Computes the launch dialog title from single-result or LabQual row state.
 */
export function computeLaunchDialogTitle(
  displayName: string,
  result: ILaunchPresetResult | null,
  labqualRows: readonly IDutLaunchProgress[],
  isSubmitting: boolean
): string {
  if (result) {
    return `${displayName} launched`;
  }
  if (labqualRows.length === 0) {
    return `Run ${displayName}`;
  }
  if (isSubmitting) {
    return `Launching ${displayName}`;
  }
  const launched = labqualRows.filter(r => r.state === 'launched').length;
  if (launched === labqualRows.length) {
    return `${displayName} launched`;
  }
  if (launched === 0) {
    return `${displayName} launch failed`;
  }
  return `Launched ${displayName} on ${launched} of ${formatDutCount(
    labqualRows.length
  )}`;
}

export interface ILabqualTransition {
  readonly rows: readonly IDutLaunchProgress[];
  readonly promptSupplemental: boolean;
}

function hasPreservedLabqualOutcome(
  rows: readonly IDutLaunchProgress[]
): boolean {
  return rows.some(
    row =>
      row.state === 'launched' ||
      (row.state === 'failed' && !row.supplementalRequired)
  );
}

/**
 * Resolves a sequential LabQual batch snapshot against prior progress rows.
 */
export function resolveLabqualBatchUpdate(
  prior: readonly IDutLaunchProgress[],
  batch: readonly IDutLaunchProgress[],
  alreadyConfirmed: boolean
): ILabqualTransition {
  const merged = mergeDutProgress(prior, batch);
  const hitSupplemental = merged.some(row => row.supplementalRequired);
  if (hitSupplemental && !alreadyConfirmed) {
    return {
      rows: hasPreservedLabqualOutcome(merged) ? merged : [],
      promptSupplemental: true,
    };
  }
  return {rows: merged, promptSupplemental: false};
}

/**
 * Picks target DUT hostnames for initial or resumed sequential LabQual launches.
 * On resume, only pending rows and rows halted on supplemental confirmation are
 * launched; earlier non-supplemental failures stay untouched for explicit per-row
 * Retry so timed-out DUTs are never silently re-launched.
 */
export function selectLabqualTargets(
  prior: readonly IDutLaunchProgress[],
  selectedDuts: readonly string[]
): readonly string[] {
  return prior.length > 0
    ? prior
        .filter(r => r.state === 'pending' || Boolean(r.supplementalRequired))
        .map(r => r.dutHostname)
    : selectedDuts;
}

/** Returns updated rows after a single-row LabQual retry succeeds. */
export function markDutLaunched(
  rows: readonly IDutLaunchProgress[],
  dutHostname: string,
  result: ILaunchPresetResult
): readonly IDutLaunchProgress[] {
  return patchDutRow(rows, {dutHostname, state: 'launched', result});
}

/** Returns true when at least one LabQual row is still pending launch. */
export function hasPendingLabqualRow(
  rows: readonly IDutLaunchProgress[]
): boolean {
  return rows.some(r => r.state === 'pending');
}

/** Computes whether per-row LabQual Retry buttons should be disabled. */
export function isLabqualRetryDisabled(
  isSubmitting: boolean,
  rows: readonly IDutLaunchProgress[],
  requiresSupplemental: boolean,
  confirmSupplemental: boolean
): boolean {
  return (
    isSubmitting ||
    hasPendingLabqualRow(rows) ||
    (requiresSupplemental && !confirmSupplemental)
  );
}

/**
 * Resolves a single-row LabQual retry failure, returning to the form only if
 * supplemental confirmation is newly required and no row has launched yet.
 */
export function resolveLabqualRetryFailure(
  rows: readonly IDutLaunchProgress[],
  dutHostname: string,
  err: unknown,
  alreadyConfirmed: boolean
): ILabqualTransition {
  const promptSupplemental =
    !alreadyConfirmed && isSupplementalConfirmationError(err);
  const updated = patchDutRow(
    rows,
    toFailedDutProgress(dutHostname, err, alreadyConfirmed)
  );
  return {
    rows:
      promptSupplemental && !hasPreservedLabqualOutcome(updated) ? [] : updated,
    promptSupplemental,
  };
}
