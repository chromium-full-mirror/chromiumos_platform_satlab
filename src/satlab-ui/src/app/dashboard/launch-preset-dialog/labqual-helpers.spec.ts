import {IDutLaunchProgress} from '../../models/presets';
import {
  computeLaunchDialogTitle,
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
        {presetId: 'p', buildLinks: [], cliPreview: ''},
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

  it('resolves batch supplemental transitions and retry failures', () => {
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

    const supErr = {message: 'supplemental confirmation required'};
    expect(
      resolveLabqualRetryFailure(
        [{dutHostname: 'dut-1', state: 'launching'}],
        'dut-1',
        supErr,
        false,
        'fallback'
      )
    ).toEqual({rows: [], promptSupplemental: true});

    expect(
      resolveLabqualRetryFailure(
        [
          {dutHostname: 'dut-1', state: 'launched'},
          {dutHostname: 'dut-2', state: 'launching'},
        ],
        'dut-2',
        supErr,
        false
      )
    ).toEqual({
      rows: [
        {dutHostname: 'dut-1', state: 'launched'},
        {
          dutHostname: 'dut-2',
          state: 'failed',
          error: 'supplemental confirmation required',
        },
      ],
      promptSupplemental: true,
    });

    expect(
      resolveLabqualRetryFailure(
        [{dutHostname: 'dut-1', state: 'launching'}],
        'dut-1',
        supErr,
        true
      )
    ).toEqual({
      rows: [
        {
          dutHostname: 'dut-1',
          state: 'failed',
          error: 'supplemental confirmation required',
        },
      ],
      promptSupplemental: false,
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

    const res = {presetId: 'p', buildLinks: [], cliPreview: 'shivas'};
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
