import {
  IAssignmentView,
  IDutLaunchProgress,
  ILaunchPresetResult,
  IPresetView,
} from '../../models/presets';
import {
  buildPresetLaunchDetails,
  buildRunAllDetails,
  buildTechnicalDetailRows,
  formatFirmwareTechnicalDetail,
  formatPresetTabLabel,
  formatResolvedTestBuildDetail,
  formatTechnicalDetailsText,
  ITechnicalDetailRow,
  RUN_ALL_CONCURRENCY,
} from './technical-details-helpers';

const STABLE_FIRMWARE = 'Satlab stable firmware';
const RAW_ERROR =
  'rpc error: code = Internal desc = stage firmware: gs://bucket/fw.bin';
const CHECKLIST =
  'DVT Checklist \u00b7 brya / vell \u00b7 Cycle 2 \u00b7 ID assign-7';
const JOB = 'https://ci.chromium.org/b/1';
const SCHEDUKE =
  'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:1';

function makePreset(overrides: Partial<IPresetView> = {}): IPresetView {
  return {
    presetId: 'p-cts',
    presetVersion: 3,
    displayName: 'CTS Core',
    description: '',
    signoffRequired: true,
    overridden: false,
    launchable: true,
    tab: 'SUITE',
    singleDut: false,
    testBuild: 'NONE',
    customizable: false,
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
    assignmentId: 'assign-7',
    displayName: 'DVT Checklist',
    state: 'ACTIVE',
    board: 'brya',
    model: 'vell',
    cycle: 2,
    osBuild: '17155559',
    presets: [],
    ...overrides,
  };
}

function makeResult(
  overrides: Partial<ILaunchPresetResult> = {}
): ILaunchPresetResult {
  return {
    presetId: 'p-cts',
    buildLinks: [JOB],
    cliPreview: 'satlab run -suite cts',
    resolvedTestBuild: '',
    resolvedTestBuildName: '',
    ...overrides,
  };
}

function labels(rows: readonly ITechnicalDetailRow[]): string[] {
  return rows.map(row => row.label);
}

function valuesOf(
  rows: readonly ITechnicalDetailRow[],
  label: string
): string[] {
  return rows.filter(row => row.label === label).map(row => row.value);
}

function valueOf(rows: readonly ITechnicalDetailRow[], label: string): string {
  return valuesOf(rows, label)[0] ?? '';
}

describe('technical-details-helpers', () => {
  describe('formatPresetTabLabel', () => {
    it('labels every known tab and says "Unknown" for the rest', () => {
      expect(formatPresetTabLabel('SUITE')).toBe('Suite');
      expect(formatPresetTabLabel('TEST')).toBe('Test');
      expect(formatPresetTabLabel('TESTPLAN')).toBe('Testplan');
      expect(formatPresetTabLabel('AVL')).toBe('AVL');
      expect(formatPresetTabLabel('LABQUAL')).toBe('LabQual');
      expect(formatPresetTabLabel('UNKNOWN')).toBe('Unknown');
      expect(formatPresetTabLabel('BOGUS' as IPresetView['tab'])).toBe(
        'Unknown'
      );
    });
  });

  describe('formatFirmwareTechnicalDetail', () => {
    it('formats checklist, override, and stable states cleanly', () => {
      expect(formatFirmwareTechnicalDetail('15217.400.0', '15217.500.0')).toBe(
        '15217.500.0 (overrides checklist firmware 15217.400.0)'
      );
      expect(formatFirmwareTechnicalDetail('', '15217.500.0')).toBe(
        '15217.500.0 (overrides Satlab stable firmware)'
      );
      expect(formatFirmwareTechnicalDetail('15217.400.0', '')).toBe(
        '15217.400.0 (from checklist)'
      );
      expect(formatFirmwareTechnicalDetail('15217.400.0', '15217.400.0')).toBe(
        '15217.400.0 (from checklist)'
      );
      expect(formatFirmwareTechnicalDetail('', '')).toBe(
        'Satlab stable firmware'
      );
    });
  });

  describe('buildTechnicalDetailRows', () => {
    it('describes the checklist with its device and the preset with ID and version', () => {
      const rows = buildTechnicalDetailRows({
        assignment: makeAssignment(),
        presets: [makePreset()],
      });
      expect(rows).toEqual([
        {label: 'Checklist', value: CHECKLIST},
        {
          label: 'Preset',
          value: 'CTS Core \u00b7 v3 \u00b7 Suite \u00b7 ID p-cts',
        },
      ]);
    });

    it('leaves out missing name and ID parts instead of printing blanks', () => {
      const rows = buildTechnicalDetailRows({
        assignment: makeAssignment({displayName: '', assignmentId: ''}),
        presets: [makePreset({displayName: '', presetId: '', tab: 'UNKNOWN'})],
      });
      expect(rows).toEqual([
        {label: 'Checklist', value: 'brya / vell \u00b7 Cycle 2'},
        {label: 'Preset', value: 'v3 \u00b7 Unknown'},
      ]);
    });

    it('emits every row kind in the fixed order', () => {
      const rows = buildTechnicalDetailRows({
        assignment: makeAssignment(),
        presets: [
          makePreset({
            tab: 'LABQUAL',
            overridden: true,
            osTarget: 'brya-userdebug',
            testTarget: 'test_suites_x86_64',
            testBranch: 'git_main',
          }),
          makePreset({presetId: 'p-2', displayName: 'Two'}),
          makePreset({presetId: 'p-3', displayName: 'Three'}),
          makePreset({presetId: 'p-4', displayName: 'Four'}),
          makePreset({presetId: 'p-5', displayName: 'Five'}),
        ],
        bulk: true,
        outcomes: [
          {error: RAW_ERROR},
          {
            qualifier: 'dut-1',
            command: 'cmd one',
            buildLinks: [JOB, ' http://insecure/b/2 '],
          },
          {qualifier: 'dut-2', error: 'boom'},
        ],
      });
      expect(labels(rows)).toEqual([
        'Checklist',
        'Preset',
        'Preset',
        'Preset',
        'Preset',
        'Preset',
        'Config',
        'OS target',
        'Test target',
        'Test branch',
        'Firmware',
        'Concurrency',
        'Command (dut-1)',
        'Job link (dut-1)',
        'Error',
        'Error (dut-2)',
        'Blocked link (dut-1)',
      ]);
      expect(valueOf(rows, 'Firmware')).toBe(STABLE_FIRMWARE);
      expect(valueOf(rows, 'Concurrency')).toBe('Up to 4 presets at a time');
      expect(valueOf(rows, 'Job link (dut-1)')).toBe(JOB);
      expect(valueOf(rows, 'Blocked link (dut-1)')).toBe('http://insecure/b/2');
    });

    it('marks commands, job links, errors and blocked links as monospace', () => {
      const rows = buildTechnicalDetailRows({
        assignment: makeAssignment(),
        presets: [makePreset({overridden: true})],
        outcomes: [
          {
            command: 'cmd',
            error: 'err',
            buildLinks: [JOB, 'javascript:alert(1)'],
          },
        ],
      });
      expect(rows.filter(row => row.mono).map(row => row.label)).toEqual([
        'Command',
        'Job link',
        'Error',
        'Blocked link',
      ]);
      expect(rows.find(row => row.label === 'Config')?.mono).toBeUndefined();
    });

    it('omits rows without a value: no outcomes, blank command, blank error, blank links', () => {
      const assignment = makeAssignment();
      const presets = [makePreset(), makePreset({presetId: 'p-2'})];
      expect(labels(buildTechnicalDetailRows({assignment, presets}))).toEqual([
        'Checklist',
        'Preset',
        'Preset',
      ]);
      const rows = buildTechnicalDetailRows({
        assignment,
        presets,
        bulk: true,
        outcomes: [
          {command: '  ', error: '', buildLinks: ['', '   ']},
          {qualifier: 'dut-1'},
        ],
      });
      expect(labels(rows)).toEqual(['Checklist', 'Preset', 'Preset']);
    });

    it('describes overrides plainly for one preset and by name for several', () => {
      expect(
        valueOf(
          buildTechnicalDetailRows({
            assignment: makeAssignment(),
            presets: [makePreset({overridden: true})],
          }),
          'Config'
        )
      ).toBe('Device-specific overrides applied');
      expect(
        valueOf(
          buildTechnicalDetailRows({
            assignment: makeAssignment(),
            presets: [
              makePreset({displayName: 'A', overridden: true}),
              makePreset({displayName: 'B'}),
              makePreset({displayName: 'C', overridden: true}),
            ],
          }),
          'Config'
        )
      ).toBe('Device-specific overrides applied (A, C)');
    });

    it('shows a target once when every preset that defines it agrees', () => {
      const rows = buildTechnicalDetailRows({
        assignment: makeAssignment(),
        presets: [
          makePreset({displayName: 'A', osTarget: ' b-userdebug '}),
          makePreset({displayName: 'B', osTarget: ''}),
          makePreset({displayName: 'C', osTarget: 'b-userdebug'}),
        ],
      });
      expect(valueOf(rows, 'OS target')).toBe('b-userdebug');
      expect(labels(rows)).not.toContain('Test target');
      expect(labels(rows)).not.toContain('Test branch');
    });

    it('attributes each value to its presets when targets differ', () => {
      const rows = buildTechnicalDetailRows({
        assignment: makeAssignment(),
        presets: [
          makePreset({
            displayName: 'CTS Core Suite',
            osTarget: 'brya-a',
            testTarget: 'tt-1',
            testBranch: 'main',
          }),
          makePreset({
            displayName: 'GTS Suite',
            osTarget: 'brya-b',
            testTarget: 'tt-2',
            testBranch: 'main',
          }),
          makePreset({
            displayName: 'VTS',
            osTarget: 'brya-a',
            testBranch: 'release',
          }),
        ],
      });
      expect(valueOf(rows, 'OS target')).toBe(
        'brya-a (CTS Core Suite, VTS), brya-b (GTS Suite)'
      );
      expect(valueOf(rows, 'Test target')).toBe(
        'tt-1 (CTS Core Suite), tt-2 (GTS Suite)'
      );
      expect(valueOf(rows, 'Test branch')).toBe(
        'main (CTS Core Suite, GTS Suite), release (VTS)'
      );
    });

    it('adds Concurrency only for a bulk launch of more than 4 presets', () => {
      expect(RUN_ALL_CONCURRENCY).toBe(4);
      const five = [1, 2, 3, 4, 5].map(i => makePreset({presetId: `p-${i}`}));
      const assignment = makeAssignment();
      expect(
        labels(
          buildTechnicalDetailRows({assignment, presets: five, bulk: true})
        )
      ).toContain('Concurrency');
      expect(
        labels(
          buildTechnicalDetailRows({
            assignment,
            presets: five.slice(0, 4),
            bulk: true,
          })
        )
      ).not.toContain('Concurrency');
      expect(
        labels(buildTechnicalDetailRows({assignment, presets: five}))
      ).not.toContain('Concurrency');
    });

    it('splits links into Job link (HTTPS, trimmed, verbatim) and Blocked link', () => {
      const rows = buildTechnicalDetailRows({
        assignment: makeAssignment(),
        presets: [makePreset()],
        outcomes: [
          {
            buildLinks: [
              'http://a.test/1',
              ` ${SCHEDUKE} `,
              'javascript:alert(1)',
              JOB,
              'not a url',
            ],
          },
        ],
      });
      expect(valuesOf(rows, 'Job link')).toEqual([SCHEDUKE, JOB]);
      expect(valuesOf(rows, 'Blocked link')).toEqual([
        'http://a.test/1',
        'javascript:alert(1)',
        'not a url',
      ]);
    });

    it('groups rows by kind across outcomes, keeping the outcome order', () => {
      const rows = buildTechnicalDetailRows({
        assignment: makeAssignment(),
        presets: [makePreset()],
        outcomes: [
          {qualifier: 'a', command: 'cmd a', buildLinks: [JOB]},
          {qualifier: 'b', command: 'cmd b', error: 'err b'},
        ],
      });
      expect(labels(rows).slice(2)).toEqual([
        'Command (a)',
        'Command (b)',
        'Job link (a)',
        'Error (b)',
      ]);
    });
  });

  describe('buildPresetLaunchDetails', () => {
    const assignment = makeAssignment();

    it('has no Command, Job link, Error or Blocked link row before a launch', () => {
      const rows = buildPresetLaunchDetails(assignment, makePreset(), {
        result: null,
        labqualRows: [],
        errorDetail: '',
      });
      expect(labels(rows)).toEqual(['Checklist', 'Preset']);
    });

    it('adds the raw error of a failed standard launch', () => {
      const rows = buildPresetLaunchDetails(assignment, makePreset(), {
        result: null,
        labqualRows: [],
        errorDetail: RAW_ERROR,
      });
      expect(labels(rows)).toEqual(['Checklist', 'Preset', 'Error']);
      expect(valueOf(rows, 'Error')).toBe(RAW_ERROR);
    });

    it('adds the command, job link and blocked link of a standard result', () => {
      const rows = buildPresetLaunchDetails(assignment, makePreset(), {
        result: makeResult({buildLinks: [JOB, 'http://insecure/b/2']}),
        labqualRows: [],
        errorDetail: '',
      });
      expect(labels(rows)).toEqual([
        'Checklist',
        'Preset',
        'Command',
        'Job link',
        'Blocked link',
      ]);
      expect(valueOf(rows, 'Command')).toBe('satlab run -suite cts');
      expect(valueOf(rows, 'Job link')).toBe(JOB);
      expect(valueOf(rows, 'Blocked link')).toBe('http://insecure/b/2');
    });

    it('adds the Firmware row and per-DUT commands, job links, errors and blocked links for LabQual', () => {
      const labqualRows: IDutLaunchProgress[] = [
        {
          dutHostname: 'dut-1',
          state: 'launched',
          result: makeResult({
            cliPreview: 'shivas labqual dut-1',
            buildLinks: [SCHEDUKE, 'http://insecure/lq'],
          }),
        },
        {
          dutHostname: 'dut-2',
          state: 'failed',
          error: "Couldn't launch on this DUT. See Technical details.",
          errorDetail: RAW_ERROR,
        },
        {dutHostname: 'dut-3', state: 'failed', error: 'No detail.'},
        {
          dutHostname: 'dut-4',
          state: 'failed',
          error: 'Extra run needs confirmation.',
          supplementalRequired: true,
        },
        {dutHostname: 'dut-5', state: 'pending'},
        {dutHostname: 'dut-6', state: 'launching'},
      ];
      const rows = buildPresetLaunchDetails(
        assignment,
        makePreset({tab: 'LABQUAL'}),
        {result: null, labqualRows, errorDetail: ''}
      );
      expect(labels(rows)).toEqual([
        'Checklist',
        'Preset',
        'Firmware',
        'Command (dut-1)',
        'Job link (dut-1)',
        'Error (dut-2)',
        'Blocked link (dut-1)',
      ]);
      expect(valueOf(rows, 'Command (dut-1)')).toBe('shivas labqual dut-1');
      expect(valueOf(rows, 'Job link (dut-1)')).toBe(SCHEDUKE);
      expect(valueOf(rows, 'Error (dut-2)')).toBe(RAW_ERROR);
      expect(valueOf(rows, 'Blocked link (dut-1)')).toBe('http://insecure/lq');
    });

    it('renders dynamic LabQual Firmware detail for checklist, override, and stable states', () => {
      const baseState = {result: null, labqualRows: [], errorDetail: ''};
      expect(
        valueOf(
          buildPresetLaunchDetails(
            assignment,
            makePreset({tab: 'LABQUAL', firmwareVersion: ''}),
            baseState
          ),
          'Firmware'
        )
      ).toBe('Satlab stable firmware');

      expect(
        valueOf(
          buildPresetLaunchDetails(
            assignment,
            makePreset({tab: 'LABQUAL', firmwareVersion: '15217.400.0'}),
            baseState
          ),
          'Firmware'
        )
      ).toBe('15217.400.0 (from checklist)');

      expect(
        valueOf(
          buildPresetLaunchDetails(
            assignment,
            makePreset({tab: 'LABQUAL', firmwareVersion: '15217.400.0'}),
            {...baseState, firmwareOverride: '15217.500.0'}
          ),
          'Firmware'
        )
      ).toBe('15217.500.0 (overrides checklist firmware 15217.400.0)');

      expect(
        valueOf(
          buildPresetLaunchDetails(
            assignment,
            makePreset({tab: 'LABQUAL', firmwareVersion: ''}),
            {...baseState, firmwareOverride: '15217.500.0'}
          ),
          'Firmware'
        )
      ).toBe('15217.500.0 (overrides Satlab stable firmware)');
    });
  });

  describe('buildRunAllDetails', () => {
    const presets = [
      makePreset({presetId: 'p-1', displayName: 'One'}),
      makePreset({presetId: 'p-2', displayName: 'Two', overridden: true}),
    ];
    const assignment = makeAssignment({presets});

    it('lists one Preset row per chosen preset in the given order', () => {
      const rows = buildRunAllDetails(assignment, presets, {
        result: null,
        errorDetail: '',
      });
      expect(rows).toEqual([
        {label: 'Checklist', value: CHECKLIST},
        {label: 'Preset', value: 'One \u00b7 v3 \u00b7 Suite \u00b7 ID p-1'},
        {label: 'Preset', value: 'Two \u00b7 v3 \u00b7 Suite \u00b7 ID p-2'},
        {label: 'Config', value: 'Device-specific overrides applied (Two)'},
      ]);
    });

    it('adds the raw error of a failed call without a qualifier', () => {
      const rows = buildRunAllDetails(assignment, [presets[0]], {
        result: null,
        errorDetail: RAW_ERROR,
      });
      expect(labels(rows)).toEqual(['Checklist', 'Preset', 'Error']);
    });

    it('qualifies commands, job links, errors and blocked links by preset name', () => {
      const rows = buildRunAllDetails(assignment, presets, {
        result: {
          results: [
            makeResult({presetId: 'p-1', cliPreview: 'run one'}),
            makeResult({
              presetId: 'p-gone',
              cliPreview: 'run gone',
              buildLinks: ['http://insecure/b/9'],
            }),
          ],
          errors: [
            ` p-2 : ${RAW_ERROR}`,
            'p-3: pool is required',
            'no preset prefix at all',
            ': leading colon',
          ],
          skippedPresetIds: [],
        },
        errorDetail: 'call-level detail',
      });
      expect(labels(rows)).toEqual([
        'Checklist',
        'Preset',
        'Preset',
        'Config',
        'Command (One)',
        'Command (p-gone)',
        'Job link (One)',
        'Error',
        'Error (Two)',
        'Error',
        'Error',
        'Error',
        'Blocked link (p-gone)',
      ]);
      expect(valuesOf(rows, 'Error')).toEqual([
        'call-level detail',
        'p-3: pool is required',
        'no preset prefix at all',
        ': leading colon',
      ]);
      expect(valueOf(rows, 'Error (Two)')).toBe(` p-2 : ${RAW_ERROR}`);
      expect(valueOf(rows, 'Command (One)')).toBe('run one');
      expect(valueOf(rows, 'Job link (One)')).toBe(JOB);
      expect(valueOf(rows, 'Blocked link (p-gone)')).toBe(
        'http://insecure/b/9'
      );
    });

    it('does not falsely qualify colon-less or empty-prefix errors against a preset with an empty presetId', () => {
      const assignmentWithBlankId = makeAssignment({
        presets: [
          makePreset({presetId: '', displayName: 'Unnamed Preset'}),
          makePreset({presetId: 'p-1', displayName: 'One'}),
        ],
      });
      const rows = buildRunAllDetails(
        assignmentWithBlankId,
        [assignmentWithBlankId.presets[1]],
        {
          result: {
            results: [],
            errors: [
              'no colon at all',
              ': leading colon',
              '   : whitespace prefix',
              'p-1: pool empty',
            ],
            skippedPresetIds: [],
          },
          errorDetail: '',
        }
      );

      expect(labels(rows).filter(l => l.startsWith('Error'))).toEqual([
        'Error',
        'Error',
        'Error',
        'Error (One)',
      ]);
      expect(valuesOf(rows, 'Error')).toEqual([
        'no colon at all',
        ': leading colon',
        '   : whitespace prefix',
      ]);
      expect(valueOf(rows, 'Error (One)')).toBe('p-1: pool empty');
    });

    it('adds Concurrency once more than 4 presets are chosen', () => {
      const many = [1, 2, 3, 4, 5].map(i => makePreset({presetId: `p-${i}`}));
      const state = {result: null, errorDetail: ''};
      expect(labels(buildRunAllDetails(assignment, many, state))).toContain(
        'Concurrency'
      );
      expect(
        labels(buildRunAllDetails(assignment, many.slice(1), state))
      ).not.toContain('Concurrency');
    });
    it('formats resolved test build details and includes Test build rows when present', () => {
      expect(formatResolvedTestBuildDetail('', '')).toBe('');
      expect(formatResolvedTestBuildDetail('15300001', '')).toBe('15300001');
      expect(formatResolvedTestBuildDetail('15300001', '15300001')).toBe(
        '15300001'
      );
      expect(formatResolvedTestBuildDetail('id-1', 'android-gts-12.zip')).toBe(
        'android-gts-12.zip (id-1)'
      );
      expect(formatResolvedTestBuildDetail('', 'android-gts-12.zip')).toBe(
        'android-gts-12.zip'
      );

      const preset = makePreset();
      const assignment = makeAssignment({presets: [preset]});
      const singleRows = buildPresetLaunchDetails(assignment, preset, {
        result: makeResult({
          resolvedTestBuild: 'id-1',
          resolvedTestBuildName: 'android-gts-12.zip',
        }),
        labqualRows: [],
        errorDetail: '',
      });
      expect(singleRows).toContain({
        label: 'Test build',
        value: 'android-gts-12.zip (id-1)',
        mono: true,
      });

      const bulkRows = buildRunAllDetails(assignment, [preset], {
        result: {
          results: [
            makeResult({
              presetId: preset.presetId,
              resolvedTestBuild: '15300001',
              resolvedTestBuildName: '',
            }),
          ],
          errors: [],
          skippedPresetIds: [],
        },
        errorDetail: '',
      });
      expect(bulkRows).toContain({
        label: `Test build (${preset.displayName})`,
        value: '15300001',
        mono: true,
      });
    });
  });

  describe('formatTechnicalDetailsText', () => {
    it('writes one "Label: value" line per row', () => {
      expect(
        formatTechnicalDetailsText([
          {label: 'Checklist', value: 'DVT \u00b7 Cycle 2'},
          {label: 'Command (dut-1)', value: 'shivas labqual', mono: true},
        ])
      ).toBe('Checklist: DVT \u00b7 Cycle 2\nCommand (dut-1): shivas labqual');
      expect(formatTechnicalDetailsText([])).toBe('');
    });

    it('indents the continuation lines of a multi-line value by two spaces', () => {
      expect(
        formatTechnicalDetailsText([
          {label: 'Error', value: 'first\nsecond\r\nthird', mono: true},
          {label: 'Job link', value: JOB, mono: true},
        ])
      ).toBe(`Error: first\n  second\n  third\nJob link: ${JOB}`);
    });
  });
});
