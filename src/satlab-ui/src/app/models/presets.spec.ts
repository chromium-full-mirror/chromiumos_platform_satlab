import {
  extractPresetErrorMessage,
  formatDeviceKey,
  getBulkSkipReason,
  getNonLaunchableReason,
  IAssignmentView,
  IPresetView,
  isBulkLaunchable,
  isSupplementalConfirmationError,
  toSafeHttpsUrl,
} from './presets';

function makePreset(overrides: Partial<IPresetView> = {}): IPresetView {
  return {
    presetId: 'preset-cts',
    presetVersion: 1,
    displayName: 'CTS',
    description: 'Run CTS suite',
    signoffRequired: true,
    overridden: false,
    launchable: true,
    tab: 'SUITE',
    singleDut: false,
    testBuild: 'OPTIONAL',
    customizable: true,
    requiresOsBuild: true,
    osTarget: '',
    testBranch: '',
    testTarget: '',
    ...overrides,
  };
}

function makeAssignment(
  overrides: Partial<IAssignmentView> = {}
): IAssignmentView {
  return {
    assignmentId: 'assign-1',
    displayName: 'DVT Checklist',
    state: 'ACTIVE',
    board: 'brya',
    model: 'vell',
    cycle: 1,
    osBuild: '15200215',
    presets: [makePreset()],
    ...overrides,
  };
}

describe('presets models & helpers', () => {
  describe('toSafeHttpsUrl', () => {
    it('returns trimmed canonical URL for valid https URLs regardless of scheme case', () => {
      expect(toSafeHttpsUrl('https://ci.chromium.org/ui/b/8723419901')).toBe(
        'https://ci.chromium.org/ui/b/8723419901'
      );
      expect(toSafeHttpsUrl('  https://ci.chromium.org/ui/b/12345  ')).toBe(
        'https://ci.chromium.org/ui/b/12345'
      );
      expect(toSafeHttpsUrl('HTTPS://CI.Chromium.org/ui/b/1')).toBe(
        'https://ci.chromium.org/ui/b/1'
      );
      expect(toSafeHttpsUrl('https://ci.chromium.org')).toBe(
        'https://ci.chromium.org/'
      );
    });

    it('returns null for null, undefined, empty, or whitespace-only inputs', () => {
      expect(toSafeHttpsUrl(undefined as unknown as string)).toBeNull();
      expect(toSafeHttpsUrl(null as unknown as string)).toBeNull();
      expect(toSafeHttpsUrl('')).toBeNull();
      expect(toSafeHttpsUrl('   ')).toBeNull();
      expect(toSafeHttpsUrl('\t\n  ')).toBeNull();
    });

    it('rejects malformed URLs that fail URL parsing', () => {
      expect(toSafeHttpsUrl('not-a-url')).toBeNull();
      expect(toSafeHttpsUrl('https://')).toBeNull();
      expect(toSafeHttpsUrl('https://[not-an-ip')).toBeNull();
      expect(toSafeHttpsUrl('://missing-scheme')).toBeNull();
    });

    it('rejects non-https, javascript, data, and ftp schemes regardless of case', () => {
      expect(toSafeHttpsUrl('http://ci.chromium.org/ui/b/123')).toBeNull();
      expect(toSafeHttpsUrl('HTTP://ci.chromium.org/ui/b/1')).toBeNull();
      expect(toSafeHttpsUrl('javascript:alert(1)')).toBeNull();
      expect(toSafeHttpsUrl('JavaScript:alert(1)')).toBeNull();
      expect(toSafeHttpsUrl('  javascript:alert(1)  ')).toBeNull();
      expect(
        toSafeHttpsUrl('data:text/html,<script>alert(1)</script>')
      ).toBeNull();
      expect(toSafeHttpsUrl('DATA:text/plain,hi')).toBeNull();
      expect(toSafeHttpsUrl('ftp://example.com/file')).toBeNull();
    });
  });

  describe('formatDeviceKey', () => {
    it('formats board and model verbatim', () => {
      expect(formatDeviceKey('brya', 'vell')).toBe('brya / vell');
      expect(formatDeviceKey('', '')).toBe(' / ');
      expect(formatDeviceKey('nissa', '')).toBe('nissa / ');
    });
  });

  describe('isBulkLaunchable & getBulkSkipReason', () => {
    it('allows non-LabQual pool presets with OPTIONAL, NONE, or UNKNOWN test builds', () => {
      for (const testBuild of ['OPTIONAL', 'NONE', 'UNKNOWN'] as const) {
        const preset = makePreset({testBuild});
        expect(isBulkLaunchable(preset)).withContext(testBuild).toBeTrue();
        expect(getBulkSkipReason(preset)).withContext(testBuild).toBeNull();
      }
      for (const tab of [
        'SUITE',
        'TEST',
        'TESTPLAN',
        'AVL',
        'UNKNOWN',
      ] as const) {
        expect(isBulkLaunchable(makePreset({tab})))
          .withContext(tab)
          .toBeTrue();
      }
    });

    it('skips non-launchable presets and reports that reason first when several apply', () => {
      const preset = makePreset({
        launchable: false,
        tab: 'LABQUAL',
        singleDut: true,
        testBuild: 'REQUIRED',
      });
      expect(isBulkLaunchable(preset)).toBeFalse();
      expect(getBulkSkipReason(preset)).toBe(
        'Not launchable on this Satlab version or assignment state'
      );
    });

    it('skips LabQual presets and reports LabQual before single-DUT and test build', () => {
      const preset = makePreset({
        tab: 'LABQUAL',
        singleDut: true,
        testBuild: 'REQUIRED',
      });
      expect(isBulkLaunchable(preset)).toBeFalse();
      expect(getBulkSkipReason(preset)).toBe(
        'LabQual requires selecting DUTs individually'
      );
    });

    it('skips single-DUT presets and reports single-DUT before test build', () => {
      const preset = makePreset({singleDut: true, testBuild: 'REQUIRED'});
      expect(isBulkLaunchable(preset)).toBeFalse();
      expect(getBulkSkipReason(preset)).toBe(
        'Single-DUT preset requires selecting a DUT individually'
      );
    });

    it('skips presets requiring a test build', () => {
      const preset = makePreset({testBuild: 'REQUIRED'});
      expect(isBulkLaunchable(preset)).toBeFalse();
      expect(getBulkSkipReason(preset)).toBe(
        'Requires a test build ID at launch'
      );
    });
  });

  describe('getNonLaunchableReason', () => {
    it('explains UPCOMING assignments regardless of preset tab', () => {
      expect(
        getNonLaunchableReason(
          makeAssignment({state: 'UPCOMING'}),
          makePreset({launchable: false, tab: 'UNKNOWN'})
        )
      ).toBe('Upcoming checklist cannot be launched until it becomes active.');
    });

    it('falls back to UNKNOWN for an empty assignment state', () => {
      expect(
        getNonLaunchableReason(makeAssignment({state: ''}), makePreset())
      ).toBe('Assignment state "UNKNOWN" is not launchable.');
    });

    it('names unrecognized assignment states verbatim (case-sensitive)', () => {
      expect(
        getNonLaunchableReason(
          makeAssignment({state: 'ARCHIVED'}),
          makePreset({launchable: false})
        )
      ).toBe('Assignment state "ARCHIVED" is not launchable.');
      expect(
        getNonLaunchableReason(makeAssignment({state: 'active'}), makePreset())
      ).toBe('Assignment state "active" is not launchable.');
    });

    it('explains unknown vs known runners on ACTIVE and COMPLETED assignments without guessing flags', () => {
      for (const state of ['ACTIVE', 'COMPLETED']) {
        expect(
          getNonLaunchableReason(
            makeAssignment({state}),
            makePreset({launchable: false, tab: 'UNKNOWN'})
          )
        )
          .withContext(state)
          .toBe(
            'Preset runner or OS type is not supported by this Satlab version. Update Satlab to run.'
          );
        const knownReason = getNonLaunchableReason(
          makeAssignment({state}),
          makePreset({launchable: false, tab: 'SUITE'})
        );
        expect(knownReason)
          .withContext(state)
          .toBe('Unsupported on this Satlab version. Update Satlab to run.');
        expect(knownReason).not.toContain('flags');
      }
    });
  });

  describe('isSupplementalConfirmationError', () => {
    it('matches supplemental confirmation error messages case-insensitively', () => {
      expect(
        isSupplementalConfirmationError({
          message:
            'Supplemental Confirmation Required for completed assignment',
        })
      ).toBeTrue();
      expect(
        isSupplementalConfirmationError(
          new Error('supplemental confirmation required')
        )
      ).toBeTrue();
    });

    it('returns false for non-matching errors and non-objects', () => {
      expect(isSupplementalConfirmationError(null)).toBeFalse();
      expect(isSupplementalConfirmationError('string')).toBeFalse();
      expect(isSupplementalConfirmationError({})).toBeFalse();
      expect(
        isSupplementalConfirmationError({message: 'pool is required'})
      ).toBeFalse();
    });
  });

  describe('extractPresetErrorMessage', () => {
    it('maps UNIMPLEMENTED and DEADLINE_EXCEEDED and falls back safely', () => {
      expect(
        extractPresetErrorMessage({code: 12, message: 'x'}, 'fallback')
      ).toContain('Satlab RPC server update required');
      expect(
        extractPresetErrorMessage({code: 4, message: 'x'}, 'fallback')
      ).toContain('View jobs');
      expect(
        extractPresetErrorMessage(
          {code: 4, message: 'x'},
          'fallback',
          'Custom timeout'
        )
      ).toBe('Custom timeout');
      expect(
        extractPresetErrorMessage(
          {code: 3, message: '  bad pool  '},
          'fallback'
        )
      ).toBe('bad pool');
      expect(
        extractPresetErrorMessage({code: 3, message: '   '}, 'fallback')
      ).toBe('fallback');
      expect(extractPresetErrorMessage({}, 'fallback')).toBe('fallback');
      expect(extractPresetErrorMessage(null, 'fallback')).toBe('fallback');
    });
  });
});
