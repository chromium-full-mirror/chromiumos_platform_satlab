import {
  IAndroidBuildInput,
  IDriveArchiveInput,
  IPresetTestBuildResolution,
} from '../../models/presets';
import {
  availableInputs,
  evaluateChoice,
  explicitTestBuild,
  initialChoice,
  reconcileChoice,
  testBuildSummary,
} from './test-build-choice';
import {ITestBuildFieldState} from './test-build-helpers';

const drive: IDriveArchiveInput = {
  kind: 'drive_archive',
  driveType: 'folder',
  pinnedVariants: [],
};
const android: IAndroidBuildInput = {
  kind: 'android_build',
  targets: ['lookup'],
  branchLookupTargets: ['device'],
  defaultBranch: 'main',
  defaultTarget: 'original',
  branchLocked: false,
  targetSelectable: true,
};
const res: IPresetTestBuildResolution = {
  presetId: 'one',
  suite: '',
  required: false,
  allowOverride: true,
  warnings: [],
  input: android,
  alternativeInputs: [drive],
  defaultBuild: {
    source: 'TEST_BRANCH',
    branch: 'main',
    device: '',
    displayName: '',
    buildId: '',
  },
};
const state: ITestBuildFieldState = {
  value: '123',
  required: false,
  loading: false,
  error: false,
  isValid: true,
  resolution: res,
};

describe('test build choices', () => {
  it('uses server ordering and never invents a source on read-only inputs', () => {
    expect(availableInputs(res)).toEqual([android, drive]);
    expect(availableInputs({...res, allowOverride: false})).toEqual([]);
    expect(availableInputs({...res, input: null})).toEqual([]);
    expect(availableInputs({...res, alternativeInputs: undefined})).toEqual([
      android,
    ]);
  });
  it('does not require a target for a server-selected default', () => {
    const noTarget = {...res, input: {...android, defaultTarget: ''}};
    expect(evaluateChoice(noTarget, undefined, '').issue).toBe('');
    const explicit = evaluateChoice(noTarget, undefined, '123');
    expect(explicit.issue).toBe('Target required');
    expect(explicit.targets).toEqual([]);
    expect(evaluateChoice(res, undefined, '123').testTarget).toBeUndefined();
    expect(
      evaluateChoice(
        {...res, input: {...android, targetSelectable: false}},
        undefined,
        '123'
      ).targets
    ).toEqual(['lookup']);
  });
  it('demands an explicit build after a change and never sends an orphan target', () => {
    const branch = {...initialChoice(android), branch: 'other'};
    const target = {...branch, target: 'other-target'};
    expect(evaluateChoice(res, branch, '').issue).toBe('Build required');
    expect(evaluateChoice(res, target, '').testTarget).toBeUndefined();
    const result = evaluateChoice(res, target, '123');
    expect(result.issue).toBe('');
    expect(result.testTarget).toBe('other-target');
    expect(result.targets).toEqual(['other-target']);
    expect(evaluateChoice(res, initialChoice(drive), '').issue).toBe(
      'Archive required'
    );
    expect(
      evaluateChoice(res, initialChoice(drive), 'file').testTarget
    ).toBeUndefined();
  });
  it('blocks an unconfirmed target across refreshes until the target is not selectable', () => {
    const choice = {
      ...initialChoice(android),
      branch: 'other',
      targetCheck: 'loading' as const,
    };
    const loading = evaluateChoice(res, choice, '123');
    expect(loading.issue).toBe('Loading targets');
    expect(loading.targets).toEqual([]);
    const failed = {...choice, targetCheck: 'failed' as const};
    expect(evaluateChoice(res, failed, '123').issue).toBe(
      'Targets unavailable'
    );

    const refreshed = reconcileChoice({...state, choice}, {...res});
    expect(refreshed?.issue).toBe('Loading targets');
    expect(refreshed?.isValid).toBeFalse();
    const fixedTarget = reconcileChoice(refreshed!, {
      ...res,
      input: {...android, targetSelectable: false},
    });
    expect(fixedTarget?.issue).toBe('');
    expect(fixedTarget?.isValid).toBeTrue();
  });
  it('keeps compatible choices and incomplete edits across refreshes', () => {
    const changed = {
      ...state,
      choice: {...initialChoice(android), target: 'other'},
    };
    expect(reconcileChoice(changed, res)?.testTarget).toBe('other');
    expect(reconcileChoice({...changed, value: ''}, res)?.isValid).toBeFalse();
    const swapped = {...res, input: drive, alternativeInputs: [android]};
    expect(reconcileChoice(state, swapped)?.choice).toEqual(
      initialChoice(android)
    );
    expect(
      reconcileChoice(changed, {...swapped, alternativeInputs: []})
    ).toBeUndefined();
    expect(
      reconcileChoice(changed, {
        ...res,
        input: {...android, targetSelectable: false},
      })
    ).toBeUndefined();
    const file = {...state, value: 'file', choice: initialChoice(drive)};
    expect(
      reconcileChoice(file, {
        ...res,
        alternativeInputs: [{...drive, driveType: 'other'}],
      })
    ).toBeUndefined();
  });
  it('follows changed defaults on every OS refresh and keeps an unchanged choice reference', () => {
    const offer = (
      defaultBranch: string,
      defaultTarget: string
    ): IPresetTestBuildResolution => ({
      ...res,
      input: drive,
      alternativeInputs: [{...android, defaultBranch, defaultTarget}],
    });
    const choice = initialChoice(android);
    const initial = {...state, choice, resolution: offer('main', 'original')};
    const same = reconcileChoice(initial, offer('main', 'original'));
    expect(same?.choice).toBe(choice);

    const first = reconcileChoice(same!, offer('next', 'updated'));
    expect(first?.choice).toEqual({
      kind: 'android_build',
      branch: 'next',
      target: 'updated',
    });
    const second = reconcileChoice(first!, offer('later', 'latest'));
    expect(second?.choice).toEqual({
      kind: 'android_build',
      branch: 'later',
      target: 'latest',
    });
    expect(second?.testTarget).toBeUndefined();
    const third = reconcileChoice(second!, offer('later', ''));
    expect(third?.testTarget).toBeUndefined();
    expect(third?.issue).toBe('Target required');
  });
  it('clears an explicit build when its branch is no longer the locked branch', () => {
    const locked = (defaultBranch: string): IPresetTestBuildResolution => ({
      ...res,
      input: {...android, defaultBranch, branchLocked: true},
    });
    const withDefaultChoice = {...state, choice: initialChoice(android)};
    for (const previous of [state, withDefaultChoice]) {
      expect(reconcileChoice(previous, locked('main'))?.value).toBe('123');
      expect(reconcileChoice(previous, locked('other'))).toBeUndefined();
    }
  });
  it('never carries an unchosen default target across an OS refresh (SRC-9)', () => {
    const flippedNoTarget = {
      ...res,
      input: drive,
      alternativeInputs: [{...android, defaultTarget: ''}],
    };
    const blocked = reconcileChoice(state, flippedNoTarget);
    expect(blocked?.testTarget).toBeUndefined();
    expect(blocked?.isValid).toBeFalse();
    expect(blocked?.issue).toBe('Target required');

    const flippedNewTarget = {
      ...res,
      input: drive,
      alternativeInputs: [{...android, defaultTarget: 'updated'}],
    };
    const updated = reconcileChoice(state, flippedNewTarget);
    expect(updated?.testTarget).toBeUndefined();
    expect(updated?.isValid).toBeTrue();

    const switchedBack = reconcileChoice(
      {
        ...state,
        resolution: {...res, input: drive, alternativeInputs: [android]},
        choice: initialChoice(android),
      },
      {...res, input: {...android, defaultTarget: ''}}
    );
    expect(switchedBack?.testTarget).toBeUndefined();
    expect(switchedBack?.isValid).toBeFalse();
    expect(switchedBack?.issue).toBe('Target required');
  });
  it('sends the active source and target only for explicit valid choices', () => {
    expect(explicitTestBuild({...state, value: ''})).toBeUndefined();
    expect(explicitTestBuild({...state, isValid: false})).toBeUndefined();
    expect(explicitTestBuild({...state, testTarget: 'arm'})).toEqual({
      testBuild: '123',
      testSource: 'android_build',
      testTarget: 'arm',
    });
    expect(
      explicitTestBuild({
        ...state,
        value: 'file',
        choice: initialChoice(drive),
        testTarget: 'arm',
      })
    ).toEqual({testBuild: 'file', testSource: 'drive_archive'});
  });

  it('summarizes the actual source even when refreshing', () => {
    expect(testBuildSummary(res)).toBe('Branch: main');
    expect(testBuildSummary(res, undefined, true)).toBe('');
    expect(testBuildSummary(res, {...state, testTarget: 'target'}, true)).toBe(
      'Android: 123 · target'
    );
    expect(
      testBuildSummary(res, {
        ...state,
        choice: initialChoice(drive),
        displayName: 'a.zip',
      })
    ).toBe('Drive: a.zip');
    expect(testBuildSummary(res, {...state, issue: 'Target required'})).toBe(
      'Target required'
    );
  });
});
