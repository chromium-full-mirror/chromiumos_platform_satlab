import {IDut} from '../models/dut';
import {
  classifyDutStatus,
  countPoolReadiness,
  formatDutOptionLabel,
  formatDutReadinessWarning,
  formatDutStatus,
  formatPoolOptionLabel,
  getDutPools,
  isDutReady,
  sortDutsReadyFirst,
} from './dut-helpers';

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

describe('dut-helpers', () => {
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
    it('appends the partner-facing status when present', () => {
      expect(formatDutOptionLabel(makeDut('dut-1', ' ready '))).toBe(
        'dut-1 (Ready)'
      );
      expect(formatDutOptionLabel(makeDut('dut-2', 'repair_failed'))).toBe(
        'dut-2 (Repair failed)'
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

  describe('formatDutStatus', () => {
    it('maps the known fleet states to partner copy', () => {
      const expected: Array<[string, string]> = [
        ['ready', 'Ready'],
        ['running', 'Busy'],
        ['repairing', 'Repairing'],
        ['deploying', 'Deploying'],
        ['repair_failed', 'Repair failed'],
        ['needs_repair', 'Needs repair'],
        ['needs_reset', 'Needs reset'],
        ['needs_manual_repair', 'Needs manual repair'],
        ['needs_replacement', 'Needs replacement'],
        ['needs_deploy', 'Needs deploy'],
        ['reserved', 'Reserved'],
        ['missing', 'Missing'],
      ];
      for (const [raw, label] of expected) {
        expect(formatDutStatus(raw)).withContext(raw).toBe(label);
      }
    });

    it('ignores case and surrounding whitespace for known states', () => {
      expect(formatDutStatus(' READY ')).toBe('Ready');
      expect(formatDutStatus('Repair_Failed')).toBe('Repair failed');
    });

    it('sentence-cases unknown state words: spaces for underscores, one capital', () => {
      expect(formatDutStatus('needs_recabling')).toBe('Needs recabling');
      expect(formatDutStatus('DECOMMISSIONED')).toBe('Decommissioned');
      expect(formatDutStatus('SOME_STATE')).toBe('Some state');
      expect(formatDutStatus('under__review_')).toBe('Under review');
      expect(formatDutStatus('x')).toBe('X');
    });

    it('never shows a task name: a DUT running a task reads "Busy"', () => {
      for (const task of [
        'bb-8712345-chromeos/labqual/labqual',
        'audit usbkey',
        'repair-1',
        'cts 15.r2',
      ]) {
        expect(formatDutStatus(task)).withContext(task).toBe('Busy');
      }
    });

    it('prefers authoritative isBusy over status-word heuristics when formatting', () => {
      for (const task of [
        'test',
        'repair',
        'deploy',
        'audit_servo',
        'provision',
        'labqual',
        'ready',
        'needs_repair',
        '',
      ]) {
        expect(formatDutStatus(task, true)).withContext(task).toBe('Busy');
      }
      expect(formatDutStatus('repairing', true)).toBe('Repairing');
      expect(formatDutStatus('deploying', true)).toBe('Deploying');
      expect(formatDutStatus('running', true)).toBe('Busy');
      expect(formatDutStatus('needs-repair-2', false)).toBe('Needs-repair-2');
      expect(formatDutStatus('ready', false)).toBe('Ready');
    });

    it('returns an empty string for a missing status', () => {
      expect(formatDutStatus('')).toBe('');
      expect(formatDutStatus('   ')).toBe('');
      expect(formatDutStatus(null)).toBe('');
      expect(formatDutStatus(undefined)).toBe('');
      expect(formatDutStatus('_')).toBe('');
    });
  });

  describe('classifyDutStatus', () => {
    it('is ready only for the ready state', () => {
      expect(classifyDutStatus('ready')).toBe('ready');
      expect(classifyDutStatus(' READY ')).toBe('ready');
    });

    it('is busy for the busy fleet states and for task names', () => {
      for (const status of [
        'running',
        'Repairing',
        ' deploying ',
        'bb-8712345-chromeos/labqual/labqual',
        'audit usbkey',
        'task1',
      ]) {
        expect(classifyDutStatus(status)).withContext(status).toBe('busy');
      }
    });

    it('is not ready for any other state word and for a missing status', () => {
      for (const status of [
        'repair_failed',
        'needs_repair',
        'reserved',
        'some_future_state',
        '',
        '   ',
        null,
        undefined,
      ]) {
        expect(classifyDutStatus(status))
          .withContext(String(status))
          .toBe('not-ready');
      }
    });

    it('prefers authoritative isBusy flag over regex fallback', () => {
      for (const task of [
        'test',
        'repair',
        'deploy',
        'audit_servo',
        'provision',
        'labqual',
        'ready',
        '',
      ]) {
        expect(classifyDutStatus(task, true)).withContext(task).toBe('busy');
      }
      expect(classifyDutStatus('ready', false)).toBe('ready');
      expect(classifyDutStatus('running', false)).toBe('busy');
      expect(classifyDutStatus('repairing', false)).toBe('busy');
      expect(classifyDutStatus('needs-repair-2', false)).toBe('not-ready');
      expect(classifyDutStatus('state with space', false)).toBe('not-ready');
    });
  });

  describe('countPoolReadiness', () => {
    it('counts only the DUTs of the pool', () => {
      expect(
        countPoolReadiness('pool-a', [
          makeDut('d1', 'READY', [' pool-a ']),
          makeDut('d2', 'repair_failed', ['pool-a', 'pool-b']),
          makeDut('d3', 'READY', ['pool-b']),
          makeDut('d4', 'READY', null),
        ])
      ).toEqual({ready: 1, total: 2});
      expect(countPoolReadiness('pool-x', [])).toEqual({ready: 0, total: 0});
    });
  });

  describe('formatDutReadinessWarning', () => {
    const ready = makeDut('dut-ok', 'ready', ['pool-a']);
    const broken = makeDut('dut-bad', 'repair_failed', ['pool-b']);
    const needsRepair = makeDut('dut-nr', 'needs_repair', ['pool-b']);
    const unknown = makeDut('dut-unk', '', ['pool-c']);
    const duts = [ready, broken, needsRepair, unknown];

    it('names a single selected DUT that is not ready with its status', () => {
      expect(formatDutReadinessWarning(duts, ['dut-bad'], '')).toBe(
        'dut-bad is not ready (Repair failed). The run may fail \u2014 ' +
          'check Manage DUTs.'
      );
      expect(formatDutReadinessWarning(duts, ['dut-ok', ' dut-nr '], '')).toBe(
        'dut-nr is not ready (Needs repair). The run may fail \u2014 ' +
          'check Manage DUTs.'
      );
    });

    it('says "Status unknown" for a DUT without a status', () => {
      expect(formatDutReadinessWarning(duts, ['dut-unk'], '')).toBe(
        'dut-unk is not ready (Status unknown). The run may fail \u2014 ' +
          'check Manage DUTs.'
      );
    });

    it('counts several selected DUTs that are not ready', () => {
      expect(
        formatDutReadinessWarning(duts, ['dut-bad', 'dut-ok', 'dut-nr'], '')
      ).toBe(
        '2 selected DUTs are not ready. Runs may fail \u2014 check Manage DUTs.'
      );
    });

    it('says a single busy DUT will take the run once it is free', () => {
      const busy = makeDut('dut-busy', 'bb-8712-chromeos/labqual', ['pool-a']);
      const text = formatDutReadinessWarning([...duts, busy], ['dut-busy'], '');
      expect(text).toBe(
        'dut-busy is busy with another job. The run will wait until it is free.'
      );
      expect(text).not.toContain('8712');
      expect(
        formatDutReadinessWarning(
          [makeDut('dut-run', 'running', ['pool-a'])],
          ['dut-run', 'typed-by-hand'],
          'pool-a'
        )
      ).toBe(
        'dut-run is busy with another job. The run will wait until it is free.'
      );
      const letterTaskBusy: IDut = {
        ...makeDut('dut-task', 'audit_servo', ['pool-a']),
        isBusy: true,
      };
      expect(isDutReady(letterTaskBusy)).toBeFalse();
      expect(
        isDutReady({...makeDut('dut-busy-ready', 'ready'), isBusy: true})
      ).toBeFalse();
      expect(formatDutOptionLabel(letterTaskBusy)).toBe('dut-task (Busy)');
      expect(
        formatDutReadinessWarning([letterTaskBusy], ['dut-task'], '')
      ).toBe(
        'dut-task is busy with another job. The run will wait until it is free.'
      );
      const nonBusyHyphen: IDut = {
        ...makeDut('dut-hyphen', 'needs-repair-2', ['pool-a']),
        isBusy: false,
      };
      expect(
        formatDutReadinessWarning([nonBusyHyphen], ['dut-hyphen'], '')
      ).toBe(
        'dut-hyphen is not ready (Needs-repair-2). The run may fail \u2014 ' +
          'check Manage DUTs.'
      );
    });

    it('counts several busy DUTs', () => {
      const all = [
        makeDut('b1', 'running'),
        makeDut('b2', 'deploying'),
        makeDut('b3', 'some task'),
        makeDut('ok', 'ready'),
      ];
      expect(formatDutReadinessWarning(all, ['b1', 'b2', 'b3', 'ok'], '')).toBe(
        '3 selected DUTs are busy. Runs will wait until they are free.'
      );
    });

    it('lets not-ready DUTs win over busy ones and counts only them', () => {
      const all = [
        makeDut('b1', 'running'),
        makeDut('b2', 'repairing'),
        makeDut('bad1', 'repair_failed'),
        makeDut('bad2', ''),
      ];
      expect(formatDutReadinessWarning(all, ['b1', 'b2', 'bad1'], '')).toBe(
        'bad1 is not ready (Repair failed). The run may fail \u2014 ' +
          'check Manage DUTs.'
      );
      expect(
        formatDutReadinessWarning(all, ['b1', 'b2', 'bad1', 'bad2'], '')
      ).toBe(
        '2 selected DUTs are not ready. Runs may fail \u2014 check Manage DUTs.'
      );
    });

    it('does not warn for ready DUTs, unknown hostnames or no selection', () => {
      expect(formatDutReadinessWarning(duts, ['dut-ok'], '')).toBe('');
      expect(formatDutReadinessWarning(duts, ['typed-by-hand'], '')).toBe('');
      expect(formatDutReadinessWarning(duts, [''], '')).toBe('');
      expect(formatDutReadinessWarning(duts, [], '')).toBe('');
      expect(formatDutReadinessWarning([], ['dut-bad'], 'pool-b')).toBe('');
    });

    it('warns when the selected pool has known DUTs and none is ready', () => {
      const text =
        'No DUTs in this pool are ready. The run may wait or fail \u2014 ' +
        'check Manage DUTs.';
      expect(formatDutReadinessWarning(duts, [], 'pool-b')).toBe(text);
      expect(formatDutReadinessWarning(duts, [''], ' pool-c ')).toBe(text);
    });

    it('does not warn for a pool with a ready DUT, no known DUTs or no pool', () => {
      expect(formatDutReadinessWarning(duts, [], 'pool-a')).toBe('');
      expect(formatDutReadinessWarning(duts, [], 'pool-typed')).toBe('');
      expect(formatDutReadinessWarning(duts, [], '   ')).toBe('');
      const blankPool = makeDut('dut-blank', 'repair_failed', ['  ']);
      expect(formatDutReadinessWarning([blankPool], [], '')).toBe('');
    });

    it('lets a not-ready DUT win over its pool', () => {
      expect(formatDutReadinessWarning(duts, ['dut-bad'], 'pool-b')).toContain(
        'dut-bad is not ready (Repair failed).'
      );
    });

    it('still warns about the pool when the selected DUT is ready', () => {
      expect(formatDutReadinessWarning(duts, ['dut-ok'], 'pool-b')).toContain(
        'No DUTs in this pool are ready.'
      );
    });
  });
});
