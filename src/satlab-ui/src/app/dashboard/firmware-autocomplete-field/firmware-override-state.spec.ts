import {createFirmwareOverrideState} from './firmware-override-state';
import {FIRMWARE_PREFIX_ERROR} from './firmware-version-helpers';

describe('createFirmwareOverrideState', () => {
  it('prefills trimmed checklist firmware with no error and empty effectiveOverride', () => {
    const state = createFirmwareOverrideState(' 15217.400.0 ');
    expect(state.checklist).toBe('15217.400.0');
    expect(state.value()).toBe('15217.400.0');
    expect(state.error()).toBeNull();
    expect(state.effectiveOverride()).toBe('');
  });

  it('computes trimmed effectiveOverride for valid edits and clears it on invalid input', () => {
    const state = createFirmwareOverrideState('15217.400.0');

    state.setValue(' 15217.500.0 ');
    expect(state.value()).toBe(' 15217.500.0 ');
    expect(state.error()).toBeNull();
    expect(state.effectiveOverride()).toBe('15217.500.0');

    state.setValue('Google_Brya.15217.500.0');
    expect(state.error()).toBe(FIRMWARE_PREFIX_ERROR);
    expect(state.effectiveOverride()).toBe('');
  });

  it('resets back to the checklist firmware (or empty when checklist is unset)', () => {
    const withChecklist = createFirmwareOverrideState('15217.400.0');
    withChecklist.setValue('15217.500.0');
    withChecklist.reset();
    expect(withChecklist.value()).toBe('15217.400.0');
    expect(withChecklist.error()).toBeNull();
    expect(withChecklist.effectiveOverride()).toBe('');

    const withoutChecklist = createFirmwareOverrideState('');
    withoutChecklist.setValue('15217.500.0');
    expect(withoutChecklist.effectiveOverride()).toBe('15217.500.0');
    withoutChecklist.reset();
    expect(withoutChecklist.value()).toBe('');
    expect(withoutChecklist.effectiveOverride()).toBe('');
  });
});
