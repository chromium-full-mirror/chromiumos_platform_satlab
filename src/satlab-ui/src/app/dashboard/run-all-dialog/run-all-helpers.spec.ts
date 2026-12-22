import {
  IAssignmentView,
  IPresetTestBuildResolution,
  IPresetView,
  NOT_LAUNCHABLE_REASON,
} from '../../models/presets';
import {
  classifyAssignmentPresets,
  countExcludedPresets,
  EXCLUDED_COUNT_LABELS,
  formatExcludedSummary,
  formatFailureParts,
  IClassifiedPresets,
  IFailureDisplayParts,
  RUN_ALL_ERROR_COPY,
} from './run-all-helpers';

const SANITIZED_FAILURE = "Couldn't launch this preset. See Technical details.";
const TIMEOUT_MESSAGE =
  'Request timed out. Jobs may still be starting \u2014 check View Jobs ' +
  'before relaunching.';
const UPDATE_REQUIRED_MESSAGE =
  "Satlab update required: this Satlab version doesn't support validation " +
  'checklists yet. Update Satlab and try again.';

function makePreset(overrides: Partial<IPresetView> = {}): IPresetView {
  return {
    presetId: 'preset-a',
    presetVersion: 1,
    displayName: 'Preset A',
    description: '',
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
  presets: IPresetView[],
  state = 'ACTIVE'
): IAssignmentView {
  return {
    assignmentId: 'a-1',
    displayName: 'DVT Checklist',
    state,
    board: 'brya',
    model: 'vell',
    cycle: 1,
    osBuild: '15200215',
    presets,
  };
}

/** `text` as the failure line shows it: capital first, final period. */
function asSentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** A failure line that is plain text: no pool token is highlighted. */
function plainParts(text: string, presetName = ''): IFailureDisplayParts {
  return {presetName, beforeCode: text, codeToken: '', afterCode: ''};
}

describe('run-all-helpers', () => {
  describe('RUN_ALL_ERROR_COPY', () => {
    it('words the extra-run prompt and the fallback in the plural', () => {
      expect(RUN_ALL_ERROR_COPY).toEqual({
        supplementalRequired:
          'This checklist was completed while this dialog was open. Confirm ' +
          'extra runs below to launch anyway.',
        fallback: "Couldn't launch these presets.",
      });
    });
  });

  describe('classifyAssignmentPresets', () => {
    const runnable = makePreset({presetId: 'p-run', displayName: 'Runnable'});
    const labqual = makePreset({presetId: 'p-lq', tab: 'LABQUAL'});
    const singleDut = makePreset({presetId: 'p-one', singleDut: true});
    const needsTestBuild = makePreset({
      presetId: 'p-tb',
      testBuild: 'REQUIRED',
    });
    const unsupported = makePreset({presetId: 'p-x', launchable: false});

    it('sorts presets into runnable, individual and unsupported in checklist order', () => {
      const presetsById = new Map<string, IPresetView>();
      const second = makePreset({presetId: 'p-run-2'});

      const classified = classifyAssignmentPresets(
        makeAssignment([
          labqual,
          runnable,
          unsupported,
          singleDut,
          second,
          needsTestBuild,
        ]),
        presetsById
      );

      expect(classified.runnable).toEqual([runnable, second]);
      expect(classified.individualSkipped).toEqual([
        {preset: labqual, reason: 'LabQual needs DUTs selected individually'},
        {preset: singleDut, reason: 'Runs on a single selected DUT'},
        {preset: needsTestBuild, reason: 'Requires a test build ID'},
      ]);
      expect(classified.unsupported).toEqual([
        {preset: unsupported, reason: NOT_LAUNCHABLE_REASON},
      ]);
    });

    it('indexes every preset by ID, including the excluded ones', () => {
      const presetsById = new Map<string, IPresetView>();

      classifyAssignmentPresets(
        makeAssignment([runnable, labqual, unsupported]),
        presetsById
      );

      expect(Array.from(presetsById.keys())).toEqual(['p-run', 'p-lq', 'p-x']);
      expect(presetsById.get('p-run')).toBe(runnable);
      expect(presetsById.get('p-lq')).toBe(labqual);
      expect(presetsById.get('p-x')).toBe(unsupported);
    });

    it('returns empty groups and leaves the index empty for a checklist without presets', () => {
      const presetsById = new Map<string, IPresetView>();

      expect(
        classifyAssignmentPresets(makeAssignment([]), presetsById)
      ).toEqual({runnable: [], individualSkipped: [], unsupported: []});
      expect(presetsById.size).toBe(0);
    });

    it('explains an unsupported preset by the checklist state', () => {
      const reasonFor = (state: string): string =>
        classifyAssignmentPresets(
          makeAssignment([unsupported], state),
          new Map()
        ).unsupported[0].reason;

      expect(reasonFor('ACTIVE')).toBe(
        "Can't be launched from this dashboard. Contact your Google support " +
          'team if you need to run it.'
      );
      expect(reasonFor('COMPLETED')).toBe(NOT_LAUNCHABLE_REASON);
      expect(reasonFor('PAUSED')).toBe(
        "This checklist can't be launched right now."
      );
      expect(reasonFor('UPCOMING')).toBe("This checklist isn't active yet.");
    });

    it('treats a non-launchable LabQual preset as unsupported, not individual', () => {
      const preset = makePreset({tab: 'LABQUAL', launchable: false});

      const classified = classifyAssignmentPresets(
        makeAssignment([preset]),
        new Map()
      );

      expect(classified.individualSkipped).toEqual([]);
      expect(classified.unsupported).toEqual([
        {preset, reason: NOT_LAUNCHABLE_REASON},
      ]);
    });

    it('falls back to a generic reason when no specific bulk-skip reason applies', () => {
      // Defensive branch: the tab reads as LABQUAL for the bulk-eligibility
      // check and as SUITE afterwards, so no specific skip reason is found.
      let tabReads = 0;
      const flaky = {
        ...makePreset({presetId: 'p-flaky'}),
        get tab() {
          tabReads++;
          return tabReads === 1 ? 'LABQUAL' : 'SUITE';
        },
      } as unknown as IPresetView;

      const classified = classifyAssignmentPresets(
        makeAssignment([flaky]),
        new Map()
      );

      expect(classified.runnable).toEqual([]);
      expect(classified.unsupported).toEqual([]);
      expect(classified.individualSkipped).toEqual([
        {preset: flaky, reason: 'Must be run individually'},
      ]);
    });
  });

  describe('formatExcludedSummary', () => {
    it('names only the groups that have presets', () => {
      expect(formatExcludedSummary(0, 0)).toBe('');
      expect(formatExcludedSummary(2, 0)).toBe('2 to run individually');
      expect(formatExcludedSummary(0, 3)).toBe("3 can't be launched here");
      expect(formatExcludedSummary(3, 1)).toBe(
        "3 to run individually \u00b7 1 can't be launched here"
      );
    });

    it('never uses the old "unsupported" or bare "run individually" labels', () => {
      const summary = formatExcludedSummary(2, 1);

      expect(summary).not.toMatch(/unsupported/i);
      expect(summary).not.toMatch(/(^|\u00b7 )\d+ run individually/);
    });
  });

  describe('EXCLUDED_COUNT_LABELS', () => {
    it('words each reason as it follows a count', () => {
      expect(EXCLUDED_COUNT_LABELS).toEqual({
        toRunIndividually: 'to run individually',
        cantBeLaunched: "can't be launched here",
        notSelected: 'not selected',
      });
    });
  });

  describe('countExcludedPresets', () => {
    const runA = makePreset({presetId: 'p-run-a'});
    const runB = makePreset({presetId: 'p-run-b'});
    const labqual = makePreset({presetId: 'p-lq', tab: 'LABQUAL'});
    const singleDut = makePreset({presetId: 'p-one', singleDut: true});
    const blocked = makePreset({presetId: 'p-x', launchable: false});
    const classified: IClassifiedPresets = {
      runnable: [runA, runB],
      individualSkipped: [
        {preset: labqual, reason: 'LabQual needs DUTs selected individually'},
        {preset: singleDut, reason: 'Runs on a single selected DUT'},
      ],
      unsupported: [{preset: blocked, reason: NOT_LAUNCHABLE_REASON}],
    };
    const allChosen: ReadonlySet<string> = new Set(['p-run-a', 'p-run-b']);

    it('counts the pre-flight groups when every runnable preset was chosen', () => {
      expect(countExcludedPresets(classified, allChosen, [])).toEqual({
        toRunIndividually: 2,
        cantBeLaunched: 1,
        notSelected: 0,
      });
    });

    it('returns zeros when nothing was left out', () => {
      expect(
        countExcludedPresets(
          {runnable: [runA, runB], individualSkipped: [], unsupported: []},
          allChosen,
          []
        )
      ).toEqual({toRunIndividually: 0, cantBeLaunched: 0, notSelected: 0});
      expect(
        countExcludedPresets(
          {runnable: [], individualSkipped: [], unsupported: []},
          new Set(),
          []
        )
      ).toEqual({toRunIndividually: 0, cantBeLaunched: 0, notSelected: 0});
    });

    it('counts a runnable preset the user unchecked as not selected', () => {
      expect(
        countExcludedPresets(classified, new Set(['p-run-b']), [])
      ).toEqual({toRunIndividually: 2, cantBeLaunched: 1, notSelected: 1});
      expect(countExcludedPresets(classified, new Set(), [])).toEqual({
        toRunIndividually: 2,
        cantBeLaunched: 1,
        notSelected: 2,
      });
    });

    it('keeps an unchecked preset as not selected when the server also lists it as skipped', () => {
      expect(
        countExcludedPresets(classified, new Set(['p-run-b']), ['p-run-a'])
      ).toEqual({toRunIndividually: 2, cantBeLaunched: 1, notSelected: 1});
    });

    it('counts a server-skipped preset the dialog expected to run as to run individually', () => {
      expect(countExcludedPresets(classified, allChosen, ['p-run-b'])).toEqual({
        toRunIndividually: 3,
        cantBeLaunched: 1,
        notSelected: 0,
      });
    });

    it('counts a server-skipped ID that is not on the checklist as to run individually', () => {
      expect(countExcludedPresets(classified, allChosen, ['p-ghost'])).toEqual({
        toRunIndividually: 3,
        cantBeLaunched: 1,
        notSelected: 0,
      });
    });

    it('counts every preset once when the server repeats the pre-flight exclusions', () => {
      expect(
        countExcludedPresets(classified, allChosen, [
          'p-lq',
          'p-one',
          'p-x',
          'p-x',
          'p-ghost',
          'p-ghost',
        ])
      ).toEqual({toRunIndividually: 3, cantBeLaunched: 1, notSelected: 0});
    });

    it('never moves a preset that cannot be launched into another group', () => {
      expect(
        countExcludedPresets(
          {
            runnable: [runA],
            individualSkipped: [],
            unsupported: classified.unsupported,
          },
          new Set(['p-run-a']),
          ['p-x']
        )
      ).toEqual({toRunIndividually: 0, cantBeLaunched: 1, notSelected: 0});
    });
  });

  describe('formatFailureParts', () => {
    const presetsById: ReadonlyMap<string, IPresetView> = new Map([
      ['preset-a', makePreset()],
    ]);
    const format = (rawError: string): IFailureDisplayParts =>
      formatFailureParts(rawError, presetsById);

    describe('preset prefix', () => {
      it('replaces a known preset ID prefix with the preset name', () => {
        expect(format('preset-a: launch failed')).toEqual(
          plainParts('Launch failed.', 'Preset A')
        );
      });

      it('matches the preset ID regardless of padding around it', () => {
        expect(format('  preset-a  :   launch failed  ')).toEqual(
          plainParts('Launch failed.', 'Preset A')
        );
      });

      it('keeps an unknown prefix as part of the message', () => {
        expect(format('other-preset: failed hard')).toEqual(
          plainParts('Other-preset: failed hard.')
        );
      });

      it('handles errors without a colon or with a leading colon', () => {
        expect(format('launch failed')).toEqual(plainParts('Launch failed.'));
        expect(format(':preset-a')).toEqual(plainParts(':preset-a.'));
      });

      it('uses the plain fallback when a known preset has no message', () => {
        expect(format('preset-a:')).toEqual(
          plainParts("Couldn't launch this preset.", 'Preset A')
        );
        expect(format('')).toEqual(plainParts("Couldn't launch this preset."));
      });
    });

    describe('sentence form', () => {
      it('shows a readable message as a sentence: capital first letter and a final period', () => {
        expect(format('preset-a: bad pool')).toEqual(
          plainParts('Bad pool.', 'Preset A')
        );
        expect(format('bad pool')).toEqual(plainParts('Bad pool.'));
      });

      it('adds no second stop to a message that already ends with one', () => {
        expect(format('preset-a: launch failed.')).toEqual(
          plainParts('Launch failed.', 'Preset A')
        );
        expect(format('preset-a: launch failed!')).toEqual(
          plainParts('Launch failed!', 'Preset A')
        );
        expect(format('preset-a: is the DUT offline?')).toEqual(
          plainParts('Is the DUT offline?', 'Preset A')
        );
      });

      it('keeps the pool token free of the added period', () => {
        expect(format('preset-a: pool lab-9 has no DUTs')).toEqual({
          presetName: 'Preset A',
          beforeCode: 'Pool ',
          codeToken: 'lab-9',
          afterCode: ' has no DUTs.',
        });
        expect(format('preset-a: no DUTs in pool lab-9')).toEqual({
          presetName: 'Preset A',
          beforeCode: 'No DUTs in pool ',
          codeToken: 'lab-9',
          afterCode: '.',
        });
      });
    });

    describe('status named in the rpc prefix', () => {
      it('shows the timeout message for DeadlineExceeded', () => {
        expect(
          format(
            'preset-a: rpc error: code = DeadlineExceeded desc = context ' +
              'deadline exceeded'
          )
        ).toEqual(plainParts(TIMEOUT_MESSAGE, 'Preset A'));
        expect(
          format('rpc error: code = DeadlineExceeded desc = in pool lab-7')
        ).toEqual(plainParts(TIMEOUT_MESSAGE));
      });

      it('shows the update-required message for Unimplemented', () => {
        expect(
          format(
            'preset-a: rpc error: code = Unimplemented desc = unknown method ' +
              'LaunchAssignmentPresets'
          )
        ).toEqual(plainParts(UPDATE_REQUIRED_MESSAGE, 'Preset A'));
      });

      it('hides a Canceled message behind the fallback', () => {
        expect(
          format('preset-a: rpc error: code = Canceled desc = context canceled')
        ).toEqual(plainParts(SANITIZED_FAILURE, 'Preset A'));
      });

      it("hides the server's extra-run wording behind the fallback", () => {
        expect(
          format('preset-a: supplemental confirmation required for a-1')
        ).toEqual(plainParts(SANITIZED_FAILURE, 'Preset A'));
      });
    });

    describe('sanitized summary', () => {
      it('hides a raw INTERNAL rpc error with a gs:// path behind the fallback', () => {
        const raw =
          'preset-a: rpc error: code = Internal desc = failed to stage ' +
          'gs://chromeos-image-archive/brya/R130/autotest.tar: 403';

        expect(format(raw)).toEqual(plainParts(SANITIZED_FAILURE, 'Preset A'));
      });

      it('hides a raw rpc error that has no preset prefix', () => {
        expect(
          format('rpc error: code = Unavailable desc = connection refused')
        ).toEqual(plainParts(SANITIZED_FAILURE));
        expect(
          format('rpc error: code = Unknown desc = exit status 1')
        ).toEqual(plainParts(SANITIZED_FAILURE));
      });

      it('hides an rpc error wrapped inside the message or behind an unknown preset ID', () => {
        expect(
          format('preset-a: launch preset: rpc error: code = NotFound desc = x')
        ).toEqual(plainParts(SANITIZED_FAILURE, 'Preset A'));
        expect(
          format('ghost: rpc error: code = NotFound desc = no such preset')
        ).toEqual(plainParts(SANITIZED_FAILURE));
      });

      it('hides a message with a storage or web reference even without an rpc prefix', () => {
        expect(format('preset-a: missing gs://bucket/image.zip')).toEqual(
          plainParts(SANITIZED_FAILURE, 'Preset A')
        );
        expect(
          format('preset-a: see https://example.com/logs/1 in pool lab-7')
        ).toEqual(plainParts(SANITIZED_FAILURE, 'Preset A'));
        expect(format('preset-a: got http://10.0.0.1/status')).toEqual(
          plainParts(SANITIZED_FAILURE, 'Preset A')
        );
      });

      it('hides a message longer than 160 characters and shows one of exactly 160', () => {
        const atLimit = 'x'.repeat(160);

        expect(format(`preset-a: ${atLimit}`)).toEqual(
          plainParts(`X${'x'.repeat(159)}.`, 'Preset A')
        );
        expect(format(`preset-a: ${atLimit}x`)).toEqual(
          plainParts(SANITIZED_FAILURE, 'Preset A')
        );
      });

      it('strips the rpc prefix of a readable status and still highlights its pool', () => {
        expect(
          format(
            'preset-a: rpc error: code = FailedPrecondition desc = no idle ' +
              'DUTs matching pool pool-main'
          )
        ).toEqual({
          presetName: 'Preset A',
          beforeCode: 'No idle DUTs matching pool ',
          codeToken: 'pool-main',
          afterCode: '.',
        });
      });

      it('never highlights a pool named only in the hidden raw text', () => {
        expect(
          format('preset-a: rpc error: code = Internal desc = pool lab-7 gone')
        ).toEqual(plainParts(SANITIZED_FAILURE, 'Preset A'));
      });
    });

    describe('pool highlight', () => {
      it('highlights a quoted pool for a known preset', () => {
        expect(format('preset-a: pool "my-pool" busy')).toEqual({
          presetName: 'Preset A',
          beforeCode: 'Pool ',
          codeToken: 'my-pool',
          afterCode: ' busy.',
        });
      });

      it("highlights a single-quoted pool after 'pool:'", () => {
        expect(format("bad pool: 'q-pool' here")).toEqual({
          presetName: '',
          beforeCode: 'Bad pool: ',
          codeToken: 'q-pool',
          afterCode: ' here.',
        });
      });

      it('highlights pool=foo', () => {
        expect(format('no DUTs for pool=foo now')).toEqual({
          presetName: '',
          beforeCode: 'No DUTs for pool=',
          codeToken: 'foo',
          afterCode: ' now.',
        });
      });

      it('highlights pool: bar for a known preset', () => {
        expect(format('preset-a: pool: bar')).toEqual({
          presetName: 'Preset A',
          beforeCode: 'Pool: ',
          codeToken: 'bar',
          afterCode: '.',
        });
      });

      it('highlights "in pool baz-1" without the sentence period', () => {
        expect(format('no idle DUTs in pool baz-1.')).toEqual({
          presetName: '',
          beforeCode: 'No idle DUTs in pool ',
          codeToken: 'baz-1',
          afterCode: '.',
        });
      });

      it('keeps dots inside a pool name', () => {
        expect(format('no idle DUTs in pool lab.east-2.')).toEqual({
          presetName: '',
          beforeCode: 'No idle DUTs in pool ',
          codeToken: 'lab.east-2',
          afterCode: '.',
        });
        expect(format('no idle DUTs in pool lab.east-2')).toEqual({
          presetName: '',
          beforeCode: 'No idle DUTs in pool ',
          codeToken: 'lab.east-2',
          afterCode: '.',
        });
      });

      it('highlights "matching pool partner-dvt-pool"', () => {
        expect(format('no idle DUTs matching pool partner-dvt-pool')).toEqual({
          presetName: '',
          beforeCode: 'No idle DUTs matching pool ',
          codeToken: 'partner-dvt-pool',
          afterCode: '.',
        });
      });

      it('highlights a bare "pool name"', () => {
        expect(format('pool lab-9 has no DUTs')).toEqual({
          presetName: '',
          beforeCode: 'Pool ',
          codeToken: 'lab-9',
          afterCode: ' has no DUTs.',
        });
      });

      it('accepts underscores, digits and a leading dash in a pool name', () => {
        expect(format('pool lab_east_2 has no DUTs').codeToken).toBe(
          'lab_east_2'
        );
        expect(format('pool=7 is empty').codeToken).toBe('7');
        expect(format('in pool -x- now').codeToken).toBe('-x-');
      });

      it('keeps spaces inside a quoted pool name', () => {
        expect(format('pool "my pool" busy')).toEqual({
          presetName: '',
          beforeCode: 'Pool ',
          codeToken: 'my pool',
          afterCode: ' busy.',
        });
      });

      it('does not highlight a pool with mismatched quotes', () => {
        expect(format('pool "lab-9\' busy')).toEqual(
          plainParts('Pool "lab-9\' busy.')
        );
      });

      it('prefers a quoted pool over pool=, pool= over "in pool", and "in pool" over a bare pool', () => {
        expect(format('pool=alpha, pool "beta" busy')).toEqual({
          presetName: '',
          beforeCode: 'Pool=alpha, pool ',
          codeToken: 'beta',
          afterCode: ' busy.',
        });
        expect(format('in pool alpha: pool=beta')).toEqual({
          presetName: '',
          beforeCode: 'In pool alpha: pool=',
          codeToken: 'beta',
          afterCode: '.',
        });
        expect(format('pool alpha failed in pool beta')).toEqual({
          presetName: '',
          beforeCode: 'Pool alpha failed in pool ',
          codeToken: 'beta',
          afterCode: '.',
        });
      });

      it('falls through to a later pattern when an earlier one only finds a stopword', () => {
        expect(format('pool: is unset, use pool lab-9')).toEqual({
          presetName: '',
          beforeCode: 'Pool: is unset, use pool ',
          codeToken: 'lab-9',
          afterCode: '.',
        });
      });

      it('does not highlight prose "pool is required"', () => {
        expect(format('pool is required')).toEqual(
          plainParts('Pool is required.')
        );
      });

      it('does not highlight "POOL preset does not accept ..."', () => {
        expect(format('POOL preset does not accept DUT hostnames')).toEqual(
          plainParts('POOL preset does not accept DUT hostnames.')
        );
      });

      it('never highlights English stopwords after "pool"', () => {
        const cases: ReadonlyArray<[string, string]> = [
          ['pool not specified', 'Pool not specified.'],
          ['POOL preset needs a pool', 'POOL preset needs a pool.'],
          ['the DUT in pool is offline', 'The DUT in pool is offline.'],
          ['pool: required', 'Pool: required.'],
          ['pool=EMPTY', 'Pool=EMPTY.'],
        ];
        for (const [raw, shown] of cases) {
          expect(format(raw)).withContext(raw).toEqual(plainParts(shown));
        }
      });

      it('treats every prose word that can follow "pool" as a stopword, in any case', () => {
        const stopwords = [
          'a',
          'an',
          'and',
          'are',
          'be',
          'cannot',
          'does',
          'empty',
          'for',
          'is',
          'missing',
          'must',
          'name',
          'not',
          'of',
          'or',
          'preset',
          'presets',
          'required',
          'specified',
          'the',
          'to',
          'was',
          'were',
        ];
        for (const word of stopwords) {
          for (const raw of [
            `pool ${word}`,
            `in pool ${word.toUpperCase()}`,
            `pool=${word}`,
          ]) {
            expect(format(raw))
              .withContext(raw)
              .toEqual(plainParts(asSentence(raw)));
          }
        }
      });
    });
  });

  it('overrides static testBuild requirement using server resolutions while keeping LabQual/singleDut/unsupported fixed', () => {
    const assignment: IAssignmentView = {
      assignmentId: 'a-1',
      displayName: 'DVT',
      state: 'ACTIVE',
      board: 'brya',
      model: 'vell',
      cycle: 1,
      osBuild: '15200215',
      presets: [
        makePreset({presetId: 'p-pinned', testBuild: 'REQUIRED'}),
        makePreset({presetId: 'p-inline', testBuild: 'REQUIRED'}),
        makePreset({presetId: 'p-locked', testBuild: 'REQUIRED'}),
        makePreset({presetId: 'p-unpinned-gts', testBuild: 'OPTIONAL'}),
        makePreset({presetId: 'p-sts', testBuild: 'OPTIONAL'}),
        makePreset({presetId: 'p-labqual', tab: 'LABQUAL'}),
        makePreset({presetId: 'p-single', singleDut: true}),
        makePreset({presetId: 'p-off', launchable: false}),
      ],
    };
    const res = (
      presetId: string,
      required: boolean,
      source: IPresetTestBuildResolution['defaultBuild']['source'] = 'NONE'
    ): IPresetTestBuildResolution => ({
      presetId,
      suite: 'gts',
      defaultBuild: {
        source,
        buildId: '',
        displayName: '',
        device: '',
        branch: '',
      },
      required,
      allowOverride: true,
      warnings: [],
      input: null,
    });
    const map = new Map<string, IPresetTestBuildResolution>([
      ['p-pinned', res('p-pinned', false, 'PINNED')],
      [
        'p-inline',
        {
          ...res('p-inline', true),
          input: {kind: 'drive_archive', driveType: 'gts', pinnedVariants: []},
        },
      ],
      [
        'p-locked',
        {
          ...res('p-locked', true),
          allowOverride: false,
          input: {kind: 'drive_archive', driveType: 'gts', pinnedVariants: []},
        },
      ],
      ['p-unpinned-gts', res('p-unpinned-gts', true, 'NONE')],
      ['p-sts', res('p-sts', true, 'PINNED_MULTI_ARCH')],
      ['p-labqual', res('p-labqual', false, 'PINNED')],
    ]);

    const classified = classifyAssignmentPresets(assignment, new Map(), map);
    expect(classified.runnable.map(p => p.presetId)).toEqual([
      'p-pinned',
      'p-inline',
    ]);
    expect(
      classified.individualSkipped.map(item => [
        item.preset.presetId,
        item.reason,
      ])
    ).toEqual([
      ['p-locked', 'Requires a test build ID'],
      ['p-unpinned-gts', 'Requires a test build ID'],
      ['p-sts', 'Choose an architecture-specific test build'],
      ['p-labqual', 'LabQual needs DUTs selected individually'],
      ['p-single', 'Runs on a single selected DUT'],
    ]);
    expect(classified.unsupported.map(item => item.preset.presetId)).toEqual([
      'p-off',
    ]);
  });
});
