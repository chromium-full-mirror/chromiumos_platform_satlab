import {
  DUT_LAUNCH_FALLBACK_ERROR,
  extractFriendlyError,
  EXTRA_RUN_UNCONFIRMED_ERROR,
  GRPC_DEADLINE_EXCEEDED,
  GRPC_UNIMPLEMENTED,
  isSupplementalConfirmationError,
  LAUNCH_TIMEOUT_ERROR_MESSAGE,
  MAX_FRIENDLY_SUMMARY_LENGTH,
  UNIMPLEMENTED_ERROR_MESSAGE,
} from './preset-errors';

const FALLBACK = "Couldn't launch this preset.";
const POINTER = `${FALLBACK} See Technical details.`;

describe('preset error helpers', () => {
  describe('partner copy', () => {
    it('pins the exact messages and status codes', () => {
      expect(GRPC_DEADLINE_EXCEEDED).toBe(4);
      expect(GRPC_UNIMPLEMENTED).toBe(12);
      expect(MAX_FRIENDLY_SUMMARY_LENGTH).toBe(160);
      expect(UNIMPLEMENTED_ERROR_MESSAGE).toBe(
        "Satlab update required: this Satlab version doesn't support " +
          'validation checklists yet. Update Satlab and try again.'
      );
      expect(LAUNCH_TIMEOUT_ERROR_MESSAGE).toBe(
        'Request timed out. Jobs may still be starting \u2014 check View ' +
          'Jobs before relaunching.'
      );
      expect(DUT_LAUNCH_FALLBACK_ERROR).toBe("Couldn't launch on this DUT.");
      expect(EXTRA_RUN_UNCONFIRMED_ERROR).toBe('Extra run needs confirmation.');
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

    it('still matches on the raw message when it carries an rpc prefix', () => {
      expect(
        isSupplementalConfirmationError({
          code: 9,
          message:
            'rpc error: code = FailedPrecondition desc = supplemental ' +
            'confirmation required',
        })
      ).toBeTrue();
    });

    it('returns false for non-matching errors and non-objects', () => {
      expect(isSupplementalConfirmationError(null)).toBeFalse();
      expect(
        isSupplementalConfirmationError('supplemental confirmation required')
      ).toBeFalse();
      expect(isSupplementalConfirmationError({})).toBeFalse();
      expect(isSupplementalConfirmationError({message: 42})).toBeFalse();
      expect(
        isSupplementalConfirmationError({message: 'pool is required'})
      ).toBeFalse();
    });
  });

  describe('extractFriendlyError', () => {
    it('maps UNIMPLEMENTED to the update message and keeps the raw detail', () => {
      expect(
        extractFriendlyError({code: 12, message: ' unknown method '}, FALLBACK)
      ).toEqual({
        summary: UNIMPLEMENTED_ERROR_MESSAGE,
        detail: 'unknown method',
      });
    });

    it('maps DEADLINE_EXCEEDED to the default or the given timeout message', () => {
      expect(
        extractFriendlyError({code: 4, message: 'deadline'}, FALLBACK)
      ).toEqual({summary: LAUNCH_TIMEOUT_ERROR_MESSAGE, detail: 'deadline'});
      expect(extractFriendlyError({code: 4}, FALLBACK, 'Custom.')).toEqual({
        summary: 'Custom.',
        detail: '',
      });
    });

    it('maps the status named in the prefix when there is no numeric code', () => {
      const deadline =
        'rpc error: code = DeadlineExceeded desc = context deadline exceeded';
      expect(extractFriendlyError({message: deadline}, FALLBACK, 'T.')).toEqual(
        {summary: 'T.', detail: deadline}
      );
      const unimplemented =
        'RPC ERROR: code = UNIMPLEMENTED desc = unknown method LaunchPreset';
      expect(extractFriendlyError({message: unimplemented}, FALLBACK)).toEqual({
        summary: UNIMPLEMENTED_ERROR_MESSAGE,
        detail: unimplemented,
      });
    });

    it('lets the numeric code win over the status named in the prefix', () => {
      const raw = 'rpc error: code = DeadlineExceeded desc = slow backend';
      expect(extractFriendlyError({code: 3, message: raw}, FALLBACK)).toEqual({
        summary: 'Slow backend.',
        detail: raw,
      });
    });

    it('shows a short, plain message as a sentence', () => {
      expect(
        extractFriendlyError({code: 3, message: '  bad pool  '}, FALLBACK)
      ).toEqual({summary: 'Bad pool.', detail: 'bad pool'});
      expect(extractFriendlyError(new Error(' boom '), FALLBACK)).toEqual({
        summary: 'Boom.',
        detail: 'boom',
      });
    });

    it('adds a final stop only when the message has none', () => {
      for (const [raw, summary] of [
        ['Pool is busy.', 'Pool is busy.'],
        ['is the pool busy?', 'Is the pool busy?'],
        ['pool is busy!', 'Pool is busy!'],
        ['pool is busy', 'Pool is busy.'],
        ['os_build must be a build ID', 'Os_build must be a build ID.'],
        ['3 DUTs are busy', '3 DUTs are busy.'],
      ]) {
        expect(extractFriendlyError({message: raw}, FALLBACK).summary)
          .withContext(raw)
          .toBe(summary);
      }
    });

    it('strips a leading rpc error prefix but keeps it in the detail', () => {
      const raw =
        'rpc error: code = InvalidArgument desc = os_build must be a build ID';
      expect(extractFriendlyError({code: 3, message: raw}, FALLBACK)).toEqual({
        summary: 'Os_build must be a build ID.',
        detail: raw,
      });
      expect(
        extractFriendlyError(
          {message: 'RPC ERROR: code = NotFound desc = no such preset'},
          FALLBACK
        ).summary
      ).toBe('No such preset.');
    });

    it('hides an rpc error wrapped inside the message instead of showing it', () => {
      for (const raw of [
        'launch: rpc error: code = NotFound desc = no such preset',
        'ghost-preset: RPC ERROR: code = Unknown desc = boom',
        'rpc error: code = NotFound desc = stage: rpc error: code = NotFound desc = x',
      ]) {
        expect(extractFriendlyError({code: 5, message: raw}, FALLBACK))
          .withContext(raw)
          .toEqual({summary: POINTER, detail: raw});
      }
    });

    it('hides storage and web references behind the fallback', () => {
      for (const raw of [
        'stage firmware: gs://chromeos-image-archive/firmware-brya/x.bin',
        'see http://internal.example/trace/1',
        'see HTTPS://internal.example/trace/1',
        'rpc error: code = NotFound desc = missing GS://bucket/obj',
      ]) {
        expect(extractFriendlyError({code: 5, message: raw}, FALLBACK))
          .withContext(raw)
          .toEqual({summary: POINTER, detail: raw});
      }
    });

    it("hides the server's extra-run wording when it is not handled as a prompt", () => {
      const raw = 'Supplemental Confirmation Required for completed assignment';
      expect(extractFriendlyError({code: 9, message: raw}, FALLBACK)).toEqual({
        summary: POINTER,
        detail: raw,
      });
    });

    it('hides messages longer than 160 characters and keeps exactly 160', () => {
      const atLimit = 'X'.repeat(159) + '.';
      const overLimit = 'X'.repeat(161);
      expect(extractFriendlyError({message: atLimit}, FALLBACK).summary).toBe(
        atLimit
      );
      expect(extractFriendlyError({message: overLimit}, FALLBACK)).toEqual({
        summary: POINTER,
        detail: overLimit,
      });
      const prefixed = `rpc error: code = NotFound desc = ${atLimit}`;
      expect(extractFriendlyError({message: prefixed}, FALLBACK).summary).toBe(
        atLimit
      );
    });

    it('hides CANCELLED, UNKNOWN, INTERNAL and UNAVAILABLE given as numeric codes', () => {
      for (const code of [1, 2, 13, 14]) {
        expect(extractFriendlyError({code, message: 'short text'}, FALLBACK))
          .withContext(String(code))
          .toEqual({summary: POINTER, detail: 'short text'});
      }
      for (const code of [3, 5, 9, 10, '13']) {
        expect(
          extractFriendlyError({code, message: 'short text'}, FALLBACK).summary
        )
          .withContext(String(code))
          .toBe('Short text.');
      }
    });

    it('hides opaque statuses named in the stripped prefix, with or without a numeric code', () => {
      for (const name of ['Internal', 'Unknown', 'UNAVAILABLE', 'Canceled']) {
        const raw = `rpc error: code = ${name} desc = short text`;
        expect(extractFriendlyError({message: raw}, FALLBACK))
          .withContext(name)
          .toEqual({summary: POINTER, detail: raw});
        expect(extractFriendlyError({code: 9, message: raw}, FALLBACK))
          .withContext(`${name} with code 9`)
          .toEqual({summary: POINTER, detail: raw});
      }
    });

    it('never points to Technical details when there is no raw message', () => {
      for (const err of [
        {code: 13},
        {code: 13, message: '   '},
        {code: 2, message: ''},
        {message: 42},
        {},
        null,
        undefined,
      ]) {
        expect(extractFriendlyError(err, FALLBACK))
          .withContext(JSON.stringify(err))
          .toEqual({summary: FALLBACK, detail: ''});
      }
    });

    it('falls back when nothing is left after the rpc prefix', () => {
      const raw = 'rpc error: code = NotFound desc =';
      expect(extractFriendlyError({message: `${raw} `}, FALLBACK)).toEqual({
        summary: POINTER,
        detail: raw,
      });
    });

    it('keeps a thrown primitive as detail and never shows it as the summary', () => {
      expect(extractFriendlyError(' string error ', FALLBACK)).toEqual({
        summary: POINTER,
        detail: 'string error',
      });
      expect(extractFriendlyError(12, FALLBACK)).toEqual({
        summary: POINTER,
        detail: '12',
      });
      expect(extractFriendlyError(0, FALLBACK)).toEqual({
        summary: POINTER,
        detail: '0',
      });
      expect(extractFriendlyError('   ', FALLBACK)).toEqual({
        summary: FALLBACK,
        detail: '',
      });
    });
  });
});
