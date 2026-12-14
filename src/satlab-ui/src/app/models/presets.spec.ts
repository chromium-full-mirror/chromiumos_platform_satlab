import {
  extractFriendlyError,
  formatDeviceKey,
  getBulkSkipReason,
  getNonLaunchableReason,
  IAssignmentView,
  IPresetView,
  isBulkLaunchable,
  NOT_LAUNCHABLE_REASON,
  toFailedDutProgress,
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
    firmwareVersion: '',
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
        "Can't be launched from this dashboard"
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
        'LabQual needs DUTs selected individually'
      );
    });

    it('skips single-DUT presets and reports single-DUT before test build', () => {
      const preset = makePreset({singleDut: true, testBuild: 'REQUIRED'});
      expect(isBulkLaunchable(preset)).toBeFalse();
      expect(getBulkSkipReason(preset)).toBe('Runs on a single selected DUT');
    });

    it('skips presets requiring a test build', () => {
      const preset = makePreset({testBuild: 'REQUIRED'});
      expect(isBulkLaunchable(preset)).toBeFalse();
      expect(getBulkSkipReason(preset)).toBe('Requires a test build ID');
    });
  });

  describe('getNonLaunchableReason', () => {
    it('keeps the defensive UPCOMING guard with partner copy', () => {
      expect(getNonLaunchableReason(makeAssignment({state: 'UPCOMING'}))).toBe(
        "This checklist isn't active yet."
      );
    });

    it('never puts the raw state of an unknown checklist state in the sentence', () => {
      for (const state of ['', 'ARCHIVED', 'active', 'upcoming']) {
        const reason = getNonLaunchableReason(makeAssignment({state}));
        expect(reason)
          .withContext(state)
          .toBe("This checklist can't be launched right now.");
      }
    });

    it('gives one generic reason on ACTIVE and COMPLETED checklists without telling partners to update Satlab', () => {
      expect(NOT_LAUNCHABLE_REASON).toBe(
        "Can't be launched from this dashboard. Contact your Google " +
          'support team if you need to run it.'
      );
      for (const state of ['ACTIVE', 'COMPLETED']) {
        expect(getNonLaunchableReason(makeAssignment({state})))
          .withContext(state)
          .toBe(NOT_LAUNCHABLE_REASON);
      }
      expect(NOT_LAUNCHABLE_REASON).not.toContain('Update Satlab');
    });
  });

  describe('toFailedDutProgress', () => {
    const supplemental = {
      code: 9,
      message: 'supplemental confirmation required for completed assignment',
    };

    it('keeps the raw message as errorDetail and shows a friendly summary', () => {
      const raw =
        'rpc error: code = Internal desc = stage firmware: gs://bucket/fw.bin';
      expect(toFailedDutProgress('dut-1', {code: 13, message: raw})).toEqual({
        dutHostname: 'dut-1',
        state: 'failed',
        error: "Couldn't launch on this DUT. See Technical details.",
        errorDetail: raw,
      });
    });

    it('shows a short, plain server message as a sentence', () => {
      expect(
        toFailedDutProgress('dut-2', {code: 3, message: ' bad hostname '})
      ).toEqual({
        dutHostname: 'dut-2',
        state: 'failed',
        error: 'Bad hostname.',
        errorDetail: 'bad hostname',
      });
    });

    it('omits errorDetail when the error carries no message', () => {
      const row = toFailedDutProgress('dut-3', null);
      expect(row).toEqual({
        dutHostname: 'dut-3',
        state: 'failed',
        error: "Couldn't launch on this DUT.",
      });
      expect('errorDetail' in row).toBeFalse();
    });

    it('flags an unconfirmed extra run instead of reporting a failure, without a raw error', () => {
      for (const row of [
        toFailedDutProgress('dut-4', supplemental),
        toFailedDutProgress('dut-4', supplemental, false),
      ]) {
        expect(row).toEqual({
          dutHostname: 'dut-4',
          state: 'failed',
          error: 'Extra run needs confirmation.',
          supplementalRequired: true,
        });
        expect('errorDetail' in row).toBeFalse();
      }
    });

    it('treats the same answer after confirmation as an ordinary opaque failure', () => {
      const row = toFailedDutProgress('dut-5', supplemental, true);
      expect(row).toEqual({
        dutHostname: 'dut-5',
        state: 'failed',
        error: "Couldn't launch on this DUT. See Technical details.",
        errorDetail: supplemental.message,
      });
      expect('supplementalRequired' in row).toBeFalse();
      expect(row.error?.toLowerCase()).not.toContain('supplemental');
    });
  });

  it('re-exports the error helpers of preset-errors', () => {
    expect(extractFriendlyError(null, 'fallback')).toEqual({
      summary: 'fallback',
      detail: '',
    });
  });
});
