import {computed, Signal, signal} from '@angular/core';
import {trimText} from '../../models/presets';
import {
  resolveFirmwareOverride,
  validateFirmwareVersion,
} from './firmware-version-helpers';

/** Signal-based state holder for a LabQual firmware override in a launch dialog. */
export interface IFirmwareOverrideState {
  /** Trimmed checklist firmware version, or `''` when unset. */
  readonly checklist: string;
  /** Current raw text in the firmware input (mutate via `setValue`/`reset`). */
  readonly value: Signal<string>;
  /** Validation error message, or `null` when valid. */
  readonly error: Signal<string | null>;
  /**
   * Trimmed override to send in `LaunchPresetRequest`, or `''` when blank,
   * invalid, or unchanged from `checklist`.
   */
  readonly effectiveOverride: Signal<string>;
  /** Updates the current firmware input value. */
  setValue(next: string): void;
  /** Resets the firmware input back to `checklist` (or `''` when unset). */
  reset(): void;
}

/**
 * Creates the signal-based firmware override state owned by
 * `LaunchPresetDialogComponent` so validity and the effective override survive
 * form teardown once results are shown (for Retry and Launch remaining).
 */
export function createFirmwareOverrideState(
  checklistFirmware: string | null | undefined
): IFirmwareOverrideState {
  const checklist = trimText(checklistFirmware);
  const rawValue = signal(checklist);
  const error = computed(() => validateFirmwareVersion(rawValue()));
  const effectiveOverride = computed(() =>
    resolveFirmwareOverride(rawValue(), checklist)
  );
  return {
    checklist,
    value: rawValue.asReadonly(),
    error,
    effectiveOverride,
    setValue: (next: string) => rawValue.set(next),
    reset: () => rawValue.set(checklist),
  };
}
