import {IAssignmentView} from '../../models/presets';
import {
  buildLoadErrorRows,
  COMPLETED_PREVIEW_COUNT,
  dropUpcomingChecklists,
  findLookalikeChecklistIds,
  formatDutsLoadError,
  formatRefreshFailure,
  hasVisibleCard,
  isCompletedExpanded,
  LOAD_CHECKLISTS_FALLBACK_ERROR,
  LOAD_CHECKLISTS_TIMEOUT_ERROR,
  normalizeDeviceKey,
  previewCompleted,
  splitChecklists,
} from './dashboard-page-helpers';

function makeAssignment(
  overrides: Partial<IAssignmentView> = {}
): IAssignmentView {
  return {
    assignmentId: 'a-1',
    displayName: 'DVT Checklist',
    state: 'ACTIVE',
    board: 'brya',
    model: 'vell',
    cycle: 1,
    osBuild: '15200215',
    presets: [],
    ...overrides,
  };
}

/** One checklist per given state, with IDs `a-0`, `a-1`, ... in order. */
function assignmentsInStates(states: readonly string[]): IAssignmentView[] {
  return states.map((state, index) =>
    makeAssignment({assignmentId: `a-${index}`, state})
  );
}

function idsOf(assignments: readonly IAssignmentView[]): string[] {
  return assignments.map(assignment => assignment.assignmentId);
}

describe('dashboard-page-helpers', () => {
  describe('constants', () => {
    it('previews 5 completed checklists', () => {
      expect(COMPLETED_PREVIEW_COUNT).toBe(5);
    });

    it('words the checklist load errors for partners', () => {
      expect(LOAD_CHECKLISTS_FALLBACK_ERROR).toBe(
        "Couldn't load checklists. Please try again."
      );
      expect(LOAD_CHECKLISTS_TIMEOUT_ERROR).toBe(
        'Loading checklists timed out. Please try again.'
      );
    });
  });

  describe('normalizeDeviceKey', () => {
    it('trims and lowercases board and model', () => {
      expect(normalizeDeviceKey('brya', 'vell')).toBe('brya / vell');
      expect(normalizeDeviceKey('  BRYA ', '\tVell\n')).toBe('brya / vell');
    });

    it('keeps inner whitespace and distinguishes different devices', () => {
      expect(normalizeDeviceKey('Brya X', 'vell')).toBe('brya x / vell');
      expect(normalizeDeviceKey('brya', 'vell')).not.toBe(
        normalizeDeviceKey('brya', 'kano')
      );
    });

    it('treats missing board or model as empty', () => {
      const missing = null as unknown as string;
      const absent = undefined as unknown as string;

      expect(normalizeDeviceKey(missing, absent)).toBe(' / ');
      expect(normalizeDeviceKey('Brya', missing)).toBe('brya / ');
      expect(normalizeDeviceKey(absent, 'Vell')).toBe(' / vell');
      expect(normalizeDeviceKey('', '')).toBe(' / ');
    });
  });

  describe('dropUpcomingChecklists', () => {
    it('drops only UPCOMING checklists and keeps server order', () => {
      const assignments = assignmentsInStates([
        'UPCOMING',
        'COMPLETED',
        'ACTIVE',
        'UPCOMING',
        'PAUSED',
        '',
      ]);

      const kept = dropUpcomingChecklists(assignments);

      expect(idsOf(kept)).toEqual(['a-1', 'a-2', 'a-4', 'a-5']);
      expect(kept[0]).toBe(assignments[1]);
    });

    it('matches the state exactly', () => {
      const assignments = assignmentsInStates([
        'upcoming',
        'UPCOMING ',
        'UPCOMING',
      ]);

      expect(idsOf(dropUpcomingChecklists(assignments))).toEqual([
        'a-0',
        'a-1',
      ]);
    });

    it('returns an empty list when everything is UPCOMING or nothing is given', () => {
      expect(
        dropUpcomingChecklists(assignmentsInStates(['UPCOMING', 'UPCOMING']))
      ).toEqual([]);
      expect(dropUpcomingChecklists([])).toEqual([]);
    });

    it('does not modify its input', () => {
      const assignments = assignmentsInStates(['UPCOMING', 'ACTIVE']);

      dropUpcomingChecklists(assignments);

      expect(idsOf(assignments)).toEqual(['a-0', 'a-1']);
    });
  });

  describe('splitChecklists', () => {
    it('puts COMPLETED checklists in the Completed list and everything else in the Active list, in server order', () => {
      const assignments = assignmentsInStates([
        'COMPLETED',
        'ACTIVE',
        'PAUSED',
        'COMPLETED',
        '',
        'ACTIVE',
      ]);

      const lists = splitChecklists(assignments);

      expect(idsOf(lists.active)).toEqual(['a-1', 'a-2', 'a-4', 'a-5']);
      expect(idsOf(lists.completed)).toEqual(['a-0', 'a-3']);
      expect(lists.completed[1]).toBe(assignments[3]);
    });

    it('keeps unknown states, including Object.prototype keys, in the Active list', () => {
      const lists = splitChecklists(
        assignmentsInStates(['toString', 'completed', 'constructor'])
      );

      expect(idsOf(lists.active)).toEqual(['a-0', 'a-1', 'a-2']);
      expect(lists.completed).toEqual([]);
    });

    it('returns two empty lists for no checklists', () => {
      expect(splitChecklists([])).toEqual({active: [], completed: []});
    });

    it('returns an empty Active list when every checklist is completed', () => {
      const lists = splitChecklists(
        assignmentsInStates(['COMPLETED', 'COMPLETED'])
      );

      expect(lists.active).toEqual([]);
      expect(idsOf(lists.completed)).toEqual(['a-0', 'a-1']);
    });
  });

  describe('findLookalikeChecklistIds', () => {
    function lookalikes(assignments: IAssignmentView[]): string[] {
      return Array.from(findLookalikeChecklistIds(assignments)).sort();
    }

    it('returns nothing for no checklists or a single checklist', () => {
      expect(lookalikes([])).toEqual([]);
      expect(lookalikes([makeAssignment()])).toEqual([]);
    });

    it('returns every checklist that shares its name, board and model with another', () => {
      expect(
        lookalikes([
          makeAssignment({assignmentId: 'a-1', cycle: 1}),
          makeAssignment({assignmentId: 'a-2', cycle: 2}),
          makeAssignment({assignmentId: 'a-3', cycle: 3}),
          makeAssignment({assignmentId: 'a-other', displayName: 'EVT'}),
        ])
      ).toEqual(['a-1', 'a-2', 'a-3']);
    });

    it('matches the device ignoring case and surrounding whitespace', () => {
      expect(
        lookalikes([
          makeAssignment({assignmentId: 'a-1', board: 'brya', model: 'vell'}),
          makeAssignment({
            assignmentId: 'a-2',
            board: ' BRYA ',
            model: 'Vell ',
          }),
        ])
      ).toEqual(['a-1', 'a-2']);
    });

    it('does not match a different board, model or name', () => {
      expect(
        lookalikes([
          makeAssignment({assignmentId: 'a-1'}),
          makeAssignment({assignmentId: 'a-board', board: 'octopus'}),
          makeAssignment({assignmentId: 'a-model', model: 'kano'}),
          makeAssignment({assignmentId: 'a-name', displayName: 'EVT'}),
        ])
      ).toEqual([]);
    });

    it('compares the name exactly', () => {
      expect(
        lookalikes([
          makeAssignment({assignmentId: 'a-1', displayName: 'DVT Checklist'}),
          makeAssignment({assignmentId: 'a-2', displayName: 'dvt checklist'}),
          makeAssignment({assignmentId: 'a-3', displayName: 'DVT Checklist '}),
        ])
      ).toEqual([]);
    });

    it('does not confuse a name that embeds a device with a name plus device', () => {
      expect(
        lookalikes([
          makeAssignment({
            assignmentId: 'a-1',
            displayName: 'DVT',
            board: 'x","brya',
            model: 'vell',
          }),
          makeAssignment({
            assignmentId: 'a-2',
            displayName: 'DVT","x',
            board: 'brya',
            model: 'vell',
          }),
        ])
      ).toEqual([]);
    });

    it('reports separate groups of lookalikes together', () => {
      expect(
        lookalikes([
          makeAssignment({assignmentId: 'a-1'}),
          makeAssignment({assignmentId: 'b-1', displayName: 'EVT'}),
          makeAssignment({assignmentId: 'a-2'}),
          makeAssignment({assignmentId: 'c-1', displayName: 'PVT'}),
          makeAssignment({assignmentId: 'b-2', displayName: 'EVT'}),
        ])
      ).toEqual(['a-1', 'a-2', 'b-1', 'b-2']);
    });

    it('treats missing board and model as the same device', () => {
      const missing = null as unknown as string;

      expect(
        lookalikes([
          makeAssignment({assignmentId: 'a-1', board: missing, model: missing}),
          makeAssignment({assignmentId: 'a-2', board: '', model: ' '}),
        ])
      ).toEqual(['a-1', 'a-2']);
    });
  });

  describe('previewCompleted', () => {
    const completed = assignmentsInStates(Array(7).fill('COMPLETED'));

    it('returns the first 5 in order unless all are requested', () => {
      expect(idsOf(previewCompleted(completed, false))).toEqual([
        'a-0',
        'a-1',
        'a-2',
        'a-3',
        'a-4',
      ]);
    });

    it('returns every checklist when all are requested', () => {
      expect(idsOf(previewCompleted(completed, true))).toEqual(
        idsOf(completed)
      );
      expect(previewCompleted(completed, true).length).toBe(7);
    });

    it('returns short lists whole in both modes', () => {
      const five = completed.slice(0, 5);

      expect(idsOf(previewCompleted(five, false))).toEqual(idsOf(five));
      expect(idsOf(previewCompleted(five, true))).toEqual(idsOf(five));
      expect(previewCompleted([], false)).toEqual([]);
      expect(previewCompleted([], true)).toEqual([]);
    });

    it('cuts a list of 6 down to 5', () => {
      expect(previewCompleted(completed.slice(0, 6), false).length).toBe(5);
    });
  });

  describe('isCompletedExpanded', () => {
    it('defaults to expanded only when there is no active checklist', () => {
      expect(isCompletedExpanded(null, 0)).toBeTrue();
      expect(isCompletedExpanded(null, 1)).toBeFalse();
      expect(isCompletedExpanded(null, 12)).toBeFalse();
    });

    it("follows the user's explicit choice regardless of the active count", () => {
      expect(isCompletedExpanded(true, 0)).toBeTrue();
      expect(isCompletedExpanded(true, 3)).toBeTrue();
      expect(isCompletedExpanded(false, 0)).toBeFalse();
      expect(isCompletedExpanded(false, 3)).toBeFalse();
    });
  });

  describe('hasVisibleCard', () => {
    const active = assignmentsInStates(['ACTIVE']);
    const completed = assignmentsInStates(['COMPLETED', 'COMPLETED']);

    it('is false when there are no checklists, whatever the Completed state', () => {
      expect(hasVisibleCard({active: [], completed: []}, false)).toBeFalse();
      expect(hasVisibleCard({active: [], completed: []}, true)).toBeFalse();
    });

    it('is true with an active checklist, whatever the Completed state', () => {
      expect(hasVisibleCard({active, completed: []}, false)).toBeTrue();
      expect(hasVisibleCard({active, completed: []}, true)).toBeTrue();
      expect(hasVisibleCard({active, completed}, false)).toBeTrue();
      expect(hasVisibleCard({active, completed}, true)).toBeTrue();
    });

    it('counts completed checklists only while their section is open', () => {
      expect(hasVisibleCard({active: [], completed}, true)).toBeTrue();
      expect(hasVisibleCard({active: [], completed}, false)).toBeFalse();
    });
  });

  describe('formatRefreshFailure', () => {
    it('says the last loaded data stays on screen when there is no raw error', () => {
      expect(formatRefreshFailure('')).toBe(
        "Couldn't refresh checklists. Showing the last loaded data."
      );
    });

    it('points to Technical details when there is a raw error, without printing it', () => {
      const raw = 'rpc error: code = Internal desc = open gs://bucket/x';

      expect(formatRefreshFailure(raw)).toBe(
        "Couldn't refresh checklists. Showing the last loaded data. " +
          'See Technical details.'
      );
      expect(formatRefreshFailure('Bad pool')).toBe(
        "Couldn't refresh checklists. Showing the last loaded data. " +
          'See Technical details.'
      );
    });
  });

  describe('formatDutsLoadError', () => {
    it('names a timeout as the reason', () => {
      expect(formatDutsLoadError({code: 4})).toBe(
        "Couldn't load DUTs right now (request timed out)."
      );
      expect(formatDutsLoadError({code: 4, message: 'deadline exceeded'})).toBe(
        "Couldn't load DUTs right now (request timed out)."
      );
    });

    it('never shows a raw message, a code or "unknown error" for other failures', () => {
      const errors: unknown[] = [
        new Error('rpc error: code = Internal desc = boom gs://bucket/x'),
        {code: 13, message: 'internal'},
        {code: 12, message: 'unimplemented'},
        {code: '4'},
        {message: 'Lost connection...'},
        {},
        'not an object',
        4,
        null,
        undefined,
      ];

      for (const err of errors) {
        expect(formatDutsLoadError(err))
          .withContext(String(err))
          .toBe("Couldn't load DUTs right now.");
      }
    });
  });

  describe('buildLoadErrorRows', () => {
    it('returns a single monospace Error row holding the raw message', () => {
      const raw = 'rpc error: code = Internal desc = open gs://bucket/x';

      expect(buildLoadErrorRows(raw)).toEqual([
        {label: 'Error', value: raw, mono: true},
      ]);
    });

    it('returns no rows without a raw message', () => {
      expect(buildLoadErrorRows('')).toEqual([]);
    });
  });
});
