import {IDut} from '../models/dut';
import {IAssignmentView, IPresetView} from '../models/presets';
import {
  buildPresetLaunchParams,
  cliPreviewTokens,
  formatDutsErrorWarning,
  formatDutOptionLabel,
  formatLuciBuildLabel,
  formatPoolOptionLabel,
  formatPresetTabLabel,
  getDutPools,
  isDutReady,
  isOsBuildOverride,
  isSupplementalConfirmationError,
  resolveInitialSelections,
  resolveSingleDutPool,
  resolveSingleLaunchError,
  resolveTargetDut,
  sortDutsReadyFirst,
} from './dialog-helpers';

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
  describe('isDutReady', () => {
    it('matches ready status ignoring case and whitespace', () => {
      expect(isDutReady(makeDut('d', 'READY'))).toBeTrue();
      expect(isDutReady(makeDut('d', '  ready '))).toBeTrue();
      expect(isDutReady(makeDut('d', 'Ready'))).toBeTrue();
    });

    it('returns false for other or missing statuses', () => {
      expect(isDutReady(makeDut('d', 'NEEDS_REPAIR'))).toBeFalse();
      expect(isDutReady(makeDut('d', ''))).toBeFalse();
      expect(isDutReady(makeDut('d', null))).toBeFalse();
    });
  });

  describe('sortDutsReadyFirst', () => {
    it('puts ready DUTs first, then sorts by hostname', () => {
      const input = [
        makeDut('dut-c', 'NEEDS_REPAIR'),
        makeDut('dut-z', 'READY'),
        makeDut('dut-a', null),
        makeDut('dut-b', 'ready'),
      ];
      const sorted = sortDutsReadyFirst(input);
      expect(sorted.map(d => d.hostname)).toEqual([
        'dut-b',
        'dut-z',
        'dut-a',
        'dut-c',
      ]);
    });

    it('does not mutate the input array', () => {
      const input = [makeDut('dut-b', 'FAILED'), makeDut('dut-a', 'READY')];
      const sorted = sortDutsReadyFirst(input);
      expect(input.map(d => d.hostname)).toEqual(['dut-b', 'dut-a']);
      expect(sorted).not.toBe(input);
      expect(sortDutsReadyFirst([])).toEqual([]);
    });
  });

  describe('formatDutOptionLabel', () => {
    it('appends the trimmed status when present', () => {
      expect(formatDutOptionLabel(makeDut('dut-1', ' ready '))).toBe(
        'dut-1 (ready)'
      );
    });

    it('omits the status suffix when empty, whitespace, or null', () => {
      expect(formatDutOptionLabel(makeDut('dut-1', ''))).toBe('dut-1');
      expect(formatDutOptionLabel(makeDut('dut-1', '   '))).toBe('dut-1');
      expect(formatDutOptionLabel(makeDut('dut-1', null))).toBe('dut-1');
    });
  });

  describe('getDutPools', () => {
    it('returns an empty list for null/undefined DUTs or pools', () => {
      expect(getDutPools(null)).toEqual([]);
      expect(getDutPools(undefined)).toEqual([]);
      expect(getDutPools(makeDut('d', 'READY', null))).toEqual([]);
      expect(getDutPools(makeDut('d', 'READY', []))).toEqual([]);
    });

    it('trims, dedupes, drops empty strings, and sorts pools', () => {
      expect(
        getDutPools(
          makeDut('d', 'READY', [' pool-b ', 'pool-a', '', '   ', 'pool-b'])
        )
      ).toEqual(['pool-a', 'pool-b']);
    });
  });

  describe('formatPoolOptionLabel', () => {
    it('returns the bare pool when no DUTs match', () => {
      expect(formatPoolOptionLabel('pool-x', [])).toBe('pool-x');
      expect(
        formatPoolOptionLabel('pool-x', [
          makeDut('d1', 'READY', ['pool-a']),
          makeDut('d2', 'READY', null),
        ])
      ).toBe('pool-x');
    });

    it('counts ready and total DUTs in the pool, skipping others', () => {
      expect(
        formatPoolOptionLabel('pool-a', [
          makeDut('d1', 'READY', [' pool-a ']),
          makeDut('d2', 'NEEDS_REPAIR', ['pool-a', 'pool-b']),
          makeDut('d3', 'READY', ['pool-b']),
          makeDut('d4', 'READY', null),
          makeDut('d5', 'ready', ['pool-a']),
        ])
      ).toBe('pool-a (2/3 ready)');
    });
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

  describe('formatLuciBuildLabel', () => {
    it('labels canonical /b/<digits> paths on known LUCI hosts', () => {
      expect(
        formatLuciBuildLabel('https://ci.chromium.org/ui/b/8723419901')
      ).toBe('LUCI build b8723419901');
      expect(
        formatLuciBuildLabel('https://ci.chromium.org/b/123/steps')
      ).toBe('LUCI build b123');
      expect(formatLuciBuildLabel('https://foo.luci.app/B/77')).toBe(
        'LUCI build b77'
      );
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
      ).toBe('LUCI build b8723');
      expect(
        formatLuciBuildLabel('https://cr-buildbucket.appspot.com/x/B99')
      ).toBe('LUCI build b99');
    });

    it('labels a numeric last segment on known LUCI hosts', () => {
      expect(
        formatLuciBuildLabel('https://ci.chromium.org/ui/p/x/builders/y/123')
      ).toBe('LUCI build b123');
      expect(formatLuciBuildLabel('https://foo.luci.app/build/456')).toBe(
        'LUCI build b456'
      );
      expect(formatLuciBuildLabel('https://luci.app/789')).toBe(
        'LUCI build b789'
      );
      expect(
        formatLuciBuildLabel('https://cr-buildbucket.appspot.com/build/321')
      ).toBe('LUCI build b321');
      expect(
        formatLuciBuildLabel('https://chromeos-swarming.appspot.com/task/654')
      ).toBe('LUCI build b654');
      expect(
        formatLuciBuildLabel('https://chromium-swarm.appspot.com/task/987')
      ).toBe('LUCI build b987');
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
      expect(label).not.toContain('LUCI build');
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
    it('formats tab labels and CLI tokens', () => {
      expect(formatPresetTabLabel('LABQUAL')).toBe('LabQual');
      expect(formatPresetTabLabel('BOGUS' as IPresetView['tab'])).toBe(
        'Unsupported'
      );
      expect(cliPreviewTokens('  a  b\tc  ')).toEqual(['a', 'b', 'c']);
      expect(cliPreviewTokens('   ')).toEqual([]);
    });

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

    it('classifies single launch errors and initial selections', () => {
      expect(
        resolveSingleLaunchError(
          {message: 'supplemental confirmation required'},
          false
        ).promptSupplemental
      ).toBeTrue();
      expect(
        resolveSingleLaunchError(
          {message: 'supplemental confirmation required'},
          true
        )
      ).toEqual({
        promptSupplemental: false,
        message: 'supplemental confirmation required',
      });
      expect(resolveSingleLaunchError(new Error('bad pool'), false)).toEqual({
        promptSupplemental: false,
        message: 'bad pool',
      });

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
    });
  });
});
