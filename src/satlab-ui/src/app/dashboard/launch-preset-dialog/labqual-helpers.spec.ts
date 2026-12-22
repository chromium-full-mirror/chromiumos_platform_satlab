import {IDutLaunchProgress} from '../../models/presets';
import {
  computeLaunchDialogTitle,
  dutRowTone,
  formatDutCount,
  hasPendingLabqualRow,
  isLabqualRetryDisabled,
  markDutLaunched,
  mergeDutProgress,
  parseHostnames,
  patchDutRow,
  resolveLabqualBatchUpdate,
  resolveLabqualRetryFailure,
  selectLabqualTargets,
} from './labqual-helpers';

describe('labqual-helpers', () => {
  it('formats singular and plural DUT counts', () => {
    expect(formatDutCount(1)).toBe('1 DUT');
    expect(formatDutCount(0)).toBe('0 DUTs');
    expect(formatDutCount(3)).toBe('3 DUTs');
  });

  describe('dutRowTone', () => {
    it('is the launch state for every ordinary row', () => {
      expect(dutRowTone({dutHostname: 'd', state: 'pending'})).toBe('pending');
      expect(dutRowTone({dutHostname: 'd', state: 'launching'})).toBe(
        'launching'
      );
      expect(dutRowTone({dutHostname: 'd', state: 'launched'})).toBe(
        'launched'
      );
      expect(dutRowTone({dutHostname: 'd', state: 'failed', error: 'e'})).toBe(
        'failed'
      );
      expect(
        dutRowTone({
          dutHostname: 'd',
          state: 'failed',
          error: 'e',
          supplementalRequired: false,
        })
      ).toBe('failed');
    });

    it('is unconfirmed only for a failed row waiting for the extra-run confirmation', () => {
      expect(
        dutRowTone({
          dutHostname: 'd',
          state: 'failed',
          error: 'Extra run needs confirmation.',
          supplementalRequired: true,
        })
      ).toBe('unconfirmed');
      // The flag alone never turns a row that is not failed into a prompt.
      expect(
        dutRowTone({
          dutHostname: 'd',
          state: 'launched',
          supplementalRequired: true,
        })
      ).toBe('launched');
      expect(
        dutRowTone({
          dutHostname: 'd',
          state: 'pending',
          supplementalRequired: true,
        })
      ).toBe('pending');
    });
  });

  it('parses, deduplicates, and trims manual hostnames', () => {
    expect(parseHostnames(' dut-a, dut-b\ndut-a,, dut-c ')).toEqual([
      'dut-a',
      'dut-b',
      'dut-c',
    ]);
    expect(parseHostnames(null as unknown as string)).toEqual([]);
  });

  it('merges and patches per-DUT progress rows', () => {
    const batch: IDutLaunchProgress[] = [
      {dutHostname: 'dut-2', state: 'launched'},
    ];
    expect(mergeDutProgress([], batch)).toBe(batch);
    const prior: IDutLaunchProgress[] = [
      {dutHostname: 'dut-1', state: 'launched'},
      {dutHostname: 'dut-2', state: 'failed', error: 'err'},
    ];
    expect(mergeDutProgress(prior, batch)).toEqual([
      {dutHostname: 'dut-1', state: 'launched'},
      {dutHostname: 'dut-2', state: 'launched'},
    ]);
    expect(
      patchDutRow(prior, {dutHostname: 'dut-2', state: 'launching'})
    ).toEqual([
      {dutHostname: 'dut-1', state: 'launched'},
      {dutHostname: 'dut-2', state: 'launching'},
    ]);
  });

  it('computes launch dialog titles for idle, submitting, full, failed, and partial outcomes', () => {
    expect(computeLaunchDialogTitle('LQ', null, [], false)).toBe('Run LQ');
    expect(
      computeLaunchDialogTitle(
        'LQ',
        {
          presetId: 'p',
          buildLinks: [],
          cliPreview: '',
          resolvedTestBuild: '',
          resolvedTestBuildName: '',
        },
        [],
        false
      )
    ).toBe('LQ launched');
    expect(
      computeLaunchDialogTitle(
        'LQ',
        null,
        [{dutHostname: 'd1', state: 'launching'}],
        true
      )
    ).toBe('Launching LQ');
    expect(
      computeLaunchDialogTitle(
        'LQ',
        null,
        [{dutHostname: 'd1', state: 'launched'}],
        false
      )
    ).toBe('LQ launched');
    expect(
      computeLaunchDialogTitle(
        'LQ',
        null,
        [{dutHostname: 'd1', state: 'failed', error: 'err'}],
        false
      )
    ).toBe('LQ launch failed');
    expect(
      computeLaunchDialogTitle(
        'LQ',
        null,
        [
          {dutHostname: 'd1', state: 'launched'},
          {dutHostname: 'd2', state: 'failed', error: 'err'},
          {dutHostname: 'd3', state: 'pending'},
        ],
        false
      )
    ).toBe('Launched LQ on 1 of 3 DUTs');
  });

  it('never titles a row waiting for the extra-run confirmation as a failed launch', () => {
    expect(
      computeLaunchDialogTitle(
        'LQ',
        null,
        [
          {dutHostname: 'd1', state: 'launched'},
          {
            dutHostname: 'd2',
            state: 'failed',
            error: 'Extra run needs confirmation.',
            supplementalRequired: true,
          },
        ],
        false
      )
    ).toBe('Launched LQ on 1 of 2 DUTs');
  });

  it('resolves batch supplemental transitions', () => {
    const batchWithSup: IDutLaunchProgress[] = [
      {dutHostname: 'dut-1', state: 'launched'},
      {
        dutHostname: 'dut-2',
        state: 'failed',
        error: 'sup',
        supplementalRequired: true,
      },
      {dutHostname: 'dut-3', state: 'pending'},
    ];
    expect(resolveLabqualBatchUpdate([], batchWithSup, false)).toEqual({
      rows: batchWithSup,
      promptSupplemental: true,
    });
    expect(
      resolveLabqualBatchUpdate(
        [],
        [
          {
            dutHostname: 'dut-1',
            state: 'failed',
            error: 'sup',
            supplementalRequired: true,
          },
        ],
        false
      )
    ).toEqual({
      rows: [],
      promptSupplemental: true,
    });
    expect(
      resolveLabqualBatchUpdate(
        [],
        [
          {
            dutHostname: 'dut-1',
            state: 'failed',
            error: 'timeout',
          },
          {
            dutHostname: 'dut-2',
            state: 'failed',
            error: 'sup',
            supplementalRequired: true,
          },
          {dutHostname: 'dut-3', state: 'pending'},
        ],
        false
      )
    ).toEqual({
      rows: [
        {
          dutHostname: 'dut-1',
          state: 'failed',
          error: 'timeout',
        },
        {
          dutHostname: 'dut-2',
          state: 'failed',
          error: 'sup',
          supplementalRequired: true,
        },
        {dutHostname: 'dut-3', state: 'pending'},
      ],
      promptSupplemental: true,
    });
    expect(resolveLabqualBatchUpdate([], batchWithSup, true)).toEqual({
      rows: batchWithSup,
      promptSupplemental: false,
    });
  });

  describe('resolveLabqualRetryFailure', () => {
    const supErr = {message: 'supplemental confirmation required'};
    const rawErr = {
      message:
        '  rpc error: code = Internal desc = stage firmware: gs://bucket/path  ',
    };
    const rawDetail =
      'rpc error: code = Internal desc = stage firmware: gs://bucket/path';

    it('returns to the form when a first supplemental error leaves nothing launched', () => {
      expect(
        resolveLabqualRetryFailure(
          [{dutHostname: 'dut-1', state: 'launching'}],
          'dut-1',
          supErr,
          false
        )
      ).toEqual({rows: [], promptSupplemental: true});
    });

    it('keeps the rows and marks the row as waiting for confirmation when a DUT already launched', () => {
      const transition = resolveLabqualRetryFailure(
        [
          {dutHostname: 'dut-1', state: 'launched'},
          {dutHostname: 'dut-2', state: 'launching'},
        ],
        'dut-2',
        supErr,
        false
      );
      expect(transition).toEqual({
        rows: [
          {dutHostname: 'dut-1', state: 'launched'},
          {
            dutHostname: 'dut-2',
            state: 'failed',
            error: 'Extra run needs confirmation.',
            supplementalRequired: true,
          },
        ],
        promptSupplemental: true,
      });
      // Not a failure: the row carries no raw error for Technical details.
      expect('errorDetail' in transition.rows[1]).toBeFalse();
      expect(dutRowTone(transition.rows[1])).toBe('unconfirmed');
    });

    it('keeps the rows when another DUT has a non-supplemental failure', () => {
      const transition = resolveLabqualRetryFailure(
        [
          {dutHostname: 'dut-1', state: 'failed', error: 'timeout'},
          {dutHostname: 'dut-2', state: 'launching'},
        ],
        'dut-2',
        supErr,
        false
      );
      expect(transition).toEqual({
        rows: [
          {dutHostname: 'dut-1', state: 'failed', error: 'timeout'},
          {
            dutHostname: 'dut-2',
            state: 'failed',
            error: 'Extra run needs confirmation.',
            supplementalRequired: true,
          },
        ],
        promptSupplemental: true,
      });
    });

    it('reports a supplemental error after confirmation as an ordinary opaque failure without prompting', () => {
      const transition = resolveLabqualRetryFailure(
        [{dutHostname: 'dut-1', state: 'launching'}],
        'dut-1',
        supErr,
        true
      );
      expect(transition).toEqual({
        rows: [
          {
            dutHostname: 'dut-1',
            state: 'failed',
            error: "Couldn't launch on this DUT. See Technical details.",
            errorDetail: 'supplemental confirmation required',
          },
        ],
        promptSupplemental: false,
      });
      expect('supplementalRequired' in transition.rows[0]).toBeFalse();
      expect(dutRowTone(transition.rows[0])).toBe('failed');
    });

    it('puts the friendly summary on the row and keeps the raw gs:// error as errorDetail', () => {
      for (const alreadyConfirmed of [false, true]) {
        expect(
          resolveLabqualRetryFailure(
            [
              {dutHostname: 'dut-1', state: 'launching'},
              {dutHostname: 'dut-2', state: 'failed', error: 'earlier'},
            ],
            'dut-1',
            rawErr,
            alreadyConfirmed
          )
        )
          .withContext(`alreadyConfirmed=${alreadyConfirmed}`)
          .toEqual({
            rows: [
              {
                dutHostname: 'dut-1',
                state: 'failed',
                error: "Couldn't launch on this DUT. See Technical details.",
                errorDetail: rawDetail,
              },
              {dutHostname: 'dut-2', state: 'failed', error: 'earlier'},
            ],
            promptSupplemental: false,
          });
      }
    });

    it('shows a short plain message as a sentence and omits errorDetail when there is no message', () => {
      const rows: IDutLaunchProgress[] = [
        {dutHostname: 'dut-1', state: 'launching'},
      ];
      expect(
        resolveLabqualRetryFailure(
          rows,
          'dut-1',
          {code: 3, message: 'DUT offline'},
          false
        )
      ).toEqual({
        rows: [
          {
            dutHostname: 'dut-1',
            state: 'failed',
            error: 'DUT offline.',
            errorDetail: 'DUT offline',
          },
        ],
        promptSupplemental: false,
      });
      const noMessage = resolveLabqualRetryFailure(rows, 'dut-1', null, false);
      expect(noMessage).toEqual({
        rows: [
          {
            dutHostname: 'dut-1',
            state: 'failed',
            error: "Couldn't launch on this DUT.",
          },
        ],
        promptSupplemental: false,
      });
      expect('errorDetail' in noMessage.rows[0]).toBeFalse();
    });
  });

  it('tracks pending rows, retry disabling, and launched retry results', () => {
    const withPending: IDutLaunchProgress[] = [
      {dutHostname: 'd1', state: 'launched'},
      {dutHostname: 'd2', state: 'failed', error: 'sup'},
      {dutHostname: 'd3', state: 'pending'},
    ];
    const withoutPending: IDutLaunchProgress[] = [
      {dutHostname: 'd1', state: 'launched'},
      {dutHostname: 'd2', state: 'failed', error: 'err'},
    ];
    expect(hasPendingLabqualRow(withPending)).toBeTrue();
    expect(hasPendingLabqualRow(withoutPending)).toBeFalse();
    expect(
      isLabqualRetryDisabled(true, withoutPending, false, false)
    ).toBeTrue();
    expect(isLabqualRetryDisabled(false, withPending, true, true)).toBeTrue();
    expect(
      isLabqualRetryDisabled(false, withoutPending, true, false)
    ).toBeTrue();
    expect(
      isLabqualRetryDisabled(false, withoutPending, true, true)
    ).toBeFalse();
    expect(
      isLabqualRetryDisabled(false, withoutPending, false, false)
    ).toBeFalse();

    const res = {
      presetId: 'p',
      buildLinks: [],
      cliPreview: 'shivas',
      resolvedTestBuild: '',
      resolvedTestBuildName: '',
    };
    expect(markDutLaunched(withoutPending, 'd2', res)).toEqual([
      {dutHostname: 'd1', state: 'launched'},
      {dutHostname: 'd2', state: 'launched', result: res},
    ]);
  });

  it('selects initial or paused-suffix LabQual targets without re-launching prior failures', () => {
    expect(selectLabqualTargets([], ['d1', 'd2'])).toEqual(['d1', 'd2']);
    expect(
      selectLabqualTargets(
        [
          {dutHostname: 'd1', state: 'launched'},
          {dutHostname: 'd2', state: 'failed', error: 'timeout'},
          {
            dutHostname: 'd3',
            state: 'failed',
            error: 'sup',
            supplementalRequired: true,
          },
          {dutHostname: 'd4', state: 'pending'},
        ],
        ['d1', 'd2', 'd3', 'd4']
      )
    ).toEqual(['d3', 'd4']);
  });
});
