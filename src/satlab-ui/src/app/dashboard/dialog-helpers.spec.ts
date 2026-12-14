import {IDut} from '../models/dut';
import {IAssignmentView, IPresetView} from '../models/presets';
import * as dialogHelpers from './dialog-helpers';
import {
  buildPresetLaunchParams,
  formatDutsErrorWarning,
  formatLuciBuildLabel,
  formatOsBuildHint,
  isOsBuildOverride,
  isSupplementalConfirmationError,
  LAUNCH_FALLBACK_ERROR,
  resolveInitialSelections,
  resolveLaunchError,
  resolveSingleDutPool,
  resolveTargetDut,
  SUPPLEMENTAL_NOW_REQUIRED_MESSAGE,
} from './dialog-helpers';
import * as dutHelpers from './dut-helpers';

function makeDut(
  hostname: string,
  status: string | null = 'READY',
  pools: string[] | null = ['pool-a']
): IDut {
  return {
    address: '192.168.1.2',
    name: hostname,
    hostname,
    board: 'brya',
    model: 'vell',
    pools: pools as string[],
    poolString: (pools ?? []).join(','),
    mac: 'aa:bb:cc:dd:ee:ff',
    isMauiOnly: false,
    isConnected: true,
    hasTestImage: false,
    hasAndroidDesktopImage: true,
    status: status as string,
    isAccessible: true,
    isServoWiredCorrectly: true,
    statusHintText: '',
    ccdStatus: 'OPEN',
    testlabEnabled: '',
    dimensions: {},
    hasPermission: true,
  };
}

describe('dialog-helpers', () => {
  it('re-exports the DUT helpers so dialogs have one import', () => {
    expect(dialogHelpers.isDutReady).toBe(dutHelpers.isDutReady);
    expect(dialogHelpers.sortDutsReadyFirst).toBe(
      dutHelpers.sortDutsReadyFirst
    );
    expect(dialogHelpers.formatDutOptionLabel).toBe(
      dutHelpers.formatDutOptionLabel
    );
    expect(dialogHelpers.formatDutReadinessWarning).toBe(
      dutHelpers.formatDutReadinessWarning
    );
  });

  describe('isOsBuildOverride', () => {
    it('is not an override when equal to a padded cycle build', () => {
      expect(isOsBuildOverride('123', ' 123 ')).toBeFalse();
      expect(isOsBuildOverride(' 123 ', '123')).toBeFalse();
    });

    it('is not an override when the cycle build is empty', () => {
      expect(isOsBuildOverride('123', '')).toBeFalse();
      expect(isOsBuildOverride('123', null as unknown as string)).toBeFalse();
    });

    it('is not an override when the input is empty', () => {
      expect(isOsBuildOverride('', '123')).toBeFalse();
      expect(isOsBuildOverride('   ', '123')).toBeFalse();
      expect(isOsBuildOverride(null as unknown as string, '123')).toBeFalse();
    });

    it('is an override when input differs from the cycle build', () => {
      expect(isOsBuildOverride('456', '123')).toBeTrue();
    });
  });

  describe('isSupplementalConfirmationError', () => {
    it('matches the supplemental confirmation message case-insensitively', () => {
      expect(
        isSupplementalConfirmationError({
          message:
            'rpc error: supplemental confirmation required for completed assignment',
        })
      ).toBeTrue();
      expect(
        isSupplementalConfirmationError(
          new Error('SUPPLEMENTAL CONFIRMATION REQUIRED')
        )
      ).toBeTrue();
    });

    it('rejects non-matching or non-string messages', () => {
      expect(
        isSupplementalConfirmationError({message: 'permission denied'})
      ).toBeFalse();
      expect(isSupplementalConfirmationError({message: 42})).toBeFalse();
      expect(isSupplementalConfirmationError({})).toBeFalse();
    });

    it('rejects null and primitive errors', () => {
      expect(isSupplementalConfirmationError(null)).toBeFalse();
      expect(isSupplementalConfirmationError(undefined)).toBeFalse();
      expect(
        isSupplementalConfirmationError('supplemental confirmation required')
      ).toBeFalse();
      expect(isSupplementalConfirmationError(7)).toBeFalse();
    });
  });

  describe('formatOsBuildHint', () => {
    it('names the assigned build when the checklist has one', () => {
      expect(formatOsBuildHint(' 17155559 ')).toBe(
        'Assigned build 17155559. Edit to use a different build.'
      );
      expect(formatOsBuildHint('17155559', true)).toBe(
        'Assigned build 17155559. Edit to use a different build.'
      );
    });

    it('says whether a build must be entered when none is assigned', () => {
      expect(formatOsBuildHint('')).toBe(
        'Required. Enter the Android Desktop OS build ID.'
      );
      expect(formatOsBuildHint('   ', false)).toBe(
        'Required. Enter the Android Desktop OS build ID.'
      );
      expect(formatOsBuildHint(null as unknown as string, true)).toBe(
        'Optional. Leave blank to use the Satlab stable OS version.'
      );
    });

    it('never mentions the cycle', () => {
      for (const hint of [
        formatOsBuildHint('1'),
        formatOsBuildHint(''),
        formatOsBuildHint('', true),
      ]) {
        expect(hint.toLowerCase()).not.toContain('cycle');
      }
    });
  });

  describe('formatLuciBuildLabel', () => {
    it('labels canonical /b/<digits> paths on known LUCI hosts', () => {
      expect(
        formatLuciBuildLabel('https://ci.chromium.org/ui/b/8723419901')
      ).toBe('Job b8723419901');
      expect(
        formatLuciBuildLabel('https://ci.chromium.org/b/123/steps')
      ).toBe('Job b123');
      expect(formatLuciBuildLabel('https://foo.luci.app/B/77')).toBe('Job b77');
    });

    it('does not label a non-numeric /b/ segment or a trailing /b', () => {
      expect(formatLuciBuildLabel('https://ci.chromium.org/b/abc')).toBe(
        'ci.chromium.org/b/abc'
      );
      expect(formatLuciBuildLabel('https://ci.chromium.org/b')).toBe(
        'ci.chromium.org/b'
      );
    });

    it('labels a b<digits> last segment on known LUCI hosts', () => {
      expect(
        formatLuciBuildLabel(
          'https://ci.chromium.org/p/chromeos/builders/runner/b8723'
        )
      ).toBe('Job b8723');
      expect(
        formatLuciBuildLabel('https://cr-buildbucket.appspot.com/x/B99')
      ).toBe('Job b99');
    });

    it('labels a numeric last segment on known LUCI hosts', () => {
      expect(
        formatLuciBuildLabel('https://ci.chromium.org/ui/p/x/builders/y/123')
      ).toBe('Job b123');
      expect(formatLuciBuildLabel('https://foo.luci.app/build/456')).toBe(
        'Job b456'
      );
      expect(formatLuciBuildLabel('https://luci.app/789')).toBe('Job b789');
      expect(
        formatLuciBuildLabel('https://cr-buildbucket.appspot.com/build/321')
      ).toBe('Job b321');
      expect(
        formatLuciBuildLabel('https://chromeos-swarming.appspot.com/task/654')
      ).toBe('Job b654');
      expect(
        formatLuciBuildLabel('https://chromium-swarm.appspot.com/task/987')
      ).toBe('Job b987');
    });

    it('does not mask untrusted hosts or arbitrary appspot.com subdomains as LUCI builds', () => {
      expect(formatLuciBuildLabel('https://example.com/b/123/steps')).toBe(
        'example.com/b/123/steps'
      );
      expect(
        formatLuciBuildLabel('https://example.com/builders/runner/b8723')
      ).toBe('example.com/builders/runner/b8723');
      expect(
        formatLuciBuildLabel('https://untrusted.appspot.com/build/321')
      ).toBe('untrusted.appspot.com/build/321');
      const label = formatLuciBuildLabel('https://example.com/builds/123');
      expect(label).toBe('example.com/builds/123');
      expect(label).not.toContain('Job b');
      expect(formatLuciBuildLabel('https://example.com:8443/builds/9')).toBe(
        'example.com:8443/builds/9'
      );
    });

    it('strips a trailing slash and handles an empty path', () => {
      expect(formatLuciBuildLabel('https://example.com/foo/')).toBe(
        'example.com/foo'
      );
      expect(formatLuciBuildLabel('https://example.com')).toBe('example.com');
    });

    it('truncates long host/path labels to 56 characters', () => {
      const label = formatLuciBuildLabel(
        `https://example.com/${'a'.repeat(80)}`
      );
      expect(label.length).toBe(56);
      expect(label.endsWith('...')).toBeTrue();
      expect(label.startsWith('example.com/aaa')).toBeTrue();

      const exact = `example.com/${'a'.repeat(56 - 'example.com/'.length)}`;
      expect(formatLuciBuildLabel(`https://${exact}`)).toBe(exact);
    });

    it('returns invalid URLs unchanged', () => {
      expect(formatLuciBuildLabel('not a url')).toBe('not a url');
      expect(formatLuciBuildLabel('')).toBe('');
    });
  });

  describe('launch dialog helpers', () => {
    it('formats DUT error warnings per preset type and cached state', () => {
      expect(formatDutsErrorWarning(null, false, true, false)).toBe('');
      expect(formatDutsErrorWarning('Err.', true, true, false)).toBe(
        'Err. List may be outdated.'
      );
      expect(formatDutsErrorWarning('Err.', false, true, false)).toBe(
        'Err. Enter DUT hostnames manually.'
      );
      expect(formatDutsErrorWarning('Err.', false, false, true)).toBe(
        'Err. Enter DUT and pool details manually.'
      );
      expect(formatDutsErrorWarning('Err.', false, false, false)).toBe(
        'Err. Enter the pool manually.'
      );
    });

    it('prompts for an extra run when the server newly requires confirmation', () => {
      expect(SUPPLEMENTAL_NOW_REQUIRED_MESSAGE).toBe(
        'This checklist was completed while this dialog was open. Confirm ' +
          'an extra run below to launch anyway.'
      );
      expect(
        resolveLaunchError(
          {code: 9, message: 'supplemental confirmation required'},
          false
        )
      ).toEqual({
        promptSupplemental: true,
        message: SUPPLEMENTAL_NOW_REQUIRED_MESSAGE,
        detail: '',
      });
      expect(
        resolveLaunchError(
          {message: 'supplemental confirmation required'},
          false,
          {supplementalRequired: 'Confirm runs.', fallback: 'Failed.'}
        )
      ).toEqual({
        promptSupplemental: true,
        message: 'Confirm runs.',
        detail: '',
      });
    });

    it('treats a supplemental error after confirmation as an opaque failure', () => {
      const resolved = resolveLaunchError(
        {message: 'supplemental confirmation required'},
        true
      );
      expect(resolved).toEqual({
        promptSupplemental: false,
        message: "Couldn't launch this preset. See Technical details.",
        detail: 'supplemental confirmation required',
      });
      expect(resolved.message.toLowerCase()).not.toContain('supplemental');
    });

    it('splits ordinary failures into a friendly message and the raw detail', () => {
      expect(LAUNCH_FALLBACK_ERROR).toBe("Couldn't launch this preset.");
      expect(resolveLaunchError(new Error('bad pool'), false)).toEqual({
        promptSupplemental: false,
        message: 'Bad pool.',
        detail: 'bad pool',
      });
      const raw = 'rpc error: code = Internal desc = stage: gs://bucket/fw';
      expect(resolveLaunchError({code: 13, message: raw}, false)).toEqual({
        promptSupplemental: false,
        message: "Couldn't launch this preset. See Technical details.",
        detail: raw,
      });
      expect(
        resolveLaunchError({code: 13, message: raw}, false, {
          supplementalRequired: 'Confirm runs.',
          fallback: "Couldn't launch these presets.",
        }).message
      ).toBe("Couldn't launch these presets. See Technical details.");
      expect(resolveLaunchError(null, false)).toEqual({
        promptSupplemental: false,
        message: "Couldn't launch this preset.",
        detail: '',
      });
    });

    it('derives initial selections for single-DUT, LabQual and pool presets', () => {
      expect(
        resolveInitialSelections(
          {
            preset: {
              tab: 'SINGLE_DUT',
              singleDut: true,
              requiresOsBuild: false,
            } as unknown as IPresetView,
            assignment: {osBuild: ' 123 '} as IAssignmentView,
            availablePools: ['pool-a'],
          },
          [makeDut('dut-1', 'READY', ['pool-sole'])]
        )
      ).toEqual({osBuild: '', pool: 'pool-sole', dut: 'dut-1', duts: []});
      expect(
        resolveInitialSelections(
          {
            preset: {
              tab: 'LABQUAL',
              singleDut: false,
              requiresOsBuild: true,
            } as unknown as IPresetView,
            assignment: {osBuild: null as unknown as string} as IAssignmentView,
            availablePools: [],
          },
          [makeDut('dut-1', 'READY', [])]
        )
      ).toEqual({osBuild: '', pool: '', dut: '', duts: ['dut-1']});
      expect(
        resolveInitialSelections(
          {
            preset: {
              tab: 'SUITE',
              singleDut: false,
              requiresOsBuild: true,
            } as unknown as IPresetView,
            assignment: {osBuild: ' 123 '} as IAssignmentView,
            availablePools: ['pool-only'],
          },
          []
        )
      ).toEqual({osBuild: '123', pool: 'pool-only', dut: '', duts: []});
      expect(resolveTargetDut(true, false, 'lq-1', 'sd-1')).toBe('lq-1');
      expect(resolveTargetDut(false, true, 'lq-1', 'sd-1')).toBe('sd-1');
      expect(resolveTargetDut(false, false, 'lq-1', 'sd-1')).toBe('');
    });

    it('never pre-selects a lone DUT that is not ready', () => {
      const singleDutData = {
        preset: {
          tab: 'TEST',
          singleDut: true,
          requiresOsBuild: false,
        } as unknown as IPresetView,
        assignment: {osBuild: ''} as IAssignmentView,
        availablePools: ['pool-a'],
      };
      const labqualData = {
        ...singleDutData,
        preset: {
          tab: 'LABQUAL',
          singleDut: false,
          requiresOsBuild: false,
        } as unknown as IPresetView,
      };
      for (const status of ['repair_failed', 'needs_repair', '', null]) {
        const duts = [makeDut('dut-1', status, ['pool-sole'])];
        expect(resolveInitialSelections(singleDutData, duts))
          .withContext(`single ${status}`)
          .toEqual({osBuild: '', pool: '', dut: '', duts: []});
        expect(resolveInitialSelections(labqualData, duts))
          .withContext(`labqual ${status}`)
          .toEqual({osBuild: '', pool: '', dut: '', duts: []});
      }
    });

    it('pre-selects a lone DUT that is only busy: the run will queue', () => {
      const singleDutData = {
        preset: {
          tab: 'TEST',
          singleDut: true,
          requiresOsBuild: false,
        } as unknown as IPresetView,
        assignment: {osBuild: ''} as IAssignmentView,
        availablePools: ['pool-a'],
      };
      const labqualData = {
        ...singleDutData,
        preset: {
          tab: 'LABQUAL',
          singleDut: false,
          requiresOsBuild: false,
        } as unknown as IPresetView,
      };
      for (const status of ['running', 'bb-8712-chromeos/labqual/labqual']) {
        const duts = [makeDut('dut-1', status, ['pool-sole'])];
        expect(resolveInitialSelections(singleDutData, duts))
          .withContext(`single ${status}`)
          .toEqual({osBuild: '', pool: 'pool-sole', dut: 'dut-1', duts: []});
        expect(resolveInitialSelections(labqualData, duts))
          .withContext(`labqual ${status}`)
          .toEqual({osBuild: '', pool: '', dut: '', duts: ['dut-1']});
      }
    });

    it('never pre-selects a DUT when there are several, ready or not', () => {
      const duts = [makeDut('dut-1', 'READY'), makeDut('dut-2', 'READY')];
      expect(
        resolveInitialSelections(
          {
            preset: {
              tab: 'LABQUAL',
              singleDut: false,
              requiresOsBuild: false,
            } as unknown as IPresetView,
            assignment: {osBuild: ''} as IAssignmentView,
            availablePools: [],
          },
          duts
        )
      ).toEqual({osBuild: '', pool: '', dut: '', duts: []});
    });

    it('pre-selects a lone busy DUT whose task name is letters/underscores when isBusy is true', () => {
      const busyDut = {
        ...makeDut('dut-busy', 'audit_servo', ['pool-only']),
        isBusy: true,
      };
      expect(
        resolveInitialSelections(
          {
            preset: {
              tab: 'TEST',
              singleDut: true,
              requiresOsBuild: false,
            } as unknown as IPresetView,
            assignment: {osBuild: ''} as IAssignmentView,
            availablePools: ['pool-only'],
          },
          [busyDut]
        )
      ).toEqual({osBuild: '', pool: 'pool-only', dut: 'dut-busy', duts: []});
    });

    it('still pre-selects a lone pool whose DUT is not ready', () => {
      expect(
        resolveInitialSelections(
          {
            preset: {
              tab: 'SUITE',
              singleDut: false,
              requiresOsBuild: false,
            } as unknown as IPresetView,
            assignment: {osBuild: ''} as IAssignmentView,
            availablePools: ['pool-only'],
          },
          [makeDut('dut-1', 'repair_failed', ['pool-only'])]
        )
      ).toEqual({osBuild: '', pool: 'pool-only', dut: '', duts: []});
    });

    it('resolves pool selection and launch params', () => {
      expect(resolveSingleDutPool(['pool-a'], '')).toBe('pool-a');
      expect(resolveSingleDutPool([], 'pool-a')).toBe('');
      expect(resolveSingleDutPool(['pool-a', 'pool-b'], 'pool-b')).toBe(
        'pool-b'
      );
      expect(resolveSingleDutPool(['pool-a', 'pool-b'], 'pool-c')).toBe('');

      const params = buildPresetLaunchParams({
        assignment: {
          assignmentId: 'a-1',
          displayName: 'DVT',
          state: 'ACTIVE',
          board: 'brya',
          model: 'vell',
          cycle: 1,
          osBuild: '100',
          presets: [],
        } as IAssignmentView,
        preset: {presetId: 'p-1'} as IPresetView,
        dutHostname: ' dut-1 ',
        osBuild: ' 100 ',
        testBuild: ' 200 ',
        pool: ' pool-a ',
        confirmSupplemental: true,
      });
      expect(params).toEqual({
        assignmentId: 'a-1',
        presetId: 'p-1',
        osBuild: '100',
        dutHostname: 'dut-1',
        testBuild: '200',
        pool: 'pool-a',
        confirmSupplemental: true,
      });

      const withFirmware = buildPresetLaunchParams({
        assignment: {assignmentId: 'a-1'} as IAssignmentView,
        preset: {presetId: 'p-1'} as IPresetView,
        dutHostname: 'dut-1',
        osBuild: '',
        testBuild: '',
        pool: '',
        confirmSupplemental: false,
        firmwareVersion: ' 15217.500.0 ',
      });
      expect(withFirmware.firmwareVersion).toBe('15217.500.0');

      const withBlankFirmware = buildPresetLaunchParams({
        assignment: {assignmentId: 'a-1'} as IAssignmentView,
        preset: {presetId: 'p-1'} as IPresetView,
        dutHostname: 'dut-1',
        osBuild: '',
        testBuild: '',
        pool: '',
        confirmSupplemental: false,
        firmwareVersion: '   ',
      });
      expect(withBlankFirmware.firmwareVersion).toBeUndefined();
    });
  });
});
