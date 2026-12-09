import {
  extractErrorMessage,
  GRPC_DEADLINE_EXCEEDED,
  GRPC_UNIMPLEMENTED,
  LAUNCH_TIMEOUT_ERROR_MESSAGE,
  UNIMPLEMENTED_ERROR_MESSAGE,
} from './error-helpers';

describe('extractErrorMessage', () => {
  const FALLBACK = 'Something went wrong.';

  it('exposes the expected gRPC status codes', () => {
    expect(GRPC_DEADLINE_EXCEEDED).toBe(4);
    expect(GRPC_UNIMPLEMENTED).toBe(12);
  });

  it('maps UNIMPLEMENTED (12) to the Satlab update message', () => {
    expect(extractErrorMessage({code: 12, message: 'ignored'}, FALLBACK)).toBe(
      UNIMPLEMENTED_ERROR_MESSAGE
    );
    expect(UNIMPLEMENTED_ERROR_MESSAGE).toContain(
      'Satlab RPC server update required'
    );
  });

  it('maps DEADLINE_EXCEEDED (4) to the default launch timeout message', () => {
    expect(extractErrorMessage({code: 4, message: 'deadline'}, FALLBACK)).toBe(
      LAUNCH_TIMEOUT_ERROR_MESSAGE
    );
    expect(LAUNCH_TIMEOUT_ERROR_MESSAGE).toContain('View jobs');
  });

  it('maps DEADLINE_EXCEEDED (4) to a custom timeout message', () => {
    expect(extractErrorMessage({code: 4}, FALLBACK, 'Custom timeout.')).toBe(
      'Custom timeout.'
    );
  });

  it('returns the trimmed error message for other codes', () => {
    expect(
      extractErrorMessage({code: 2, message: '  rpc failed  '}, FALLBACK)
    ).toBe('rpc failed');
    expect(extractErrorMessage(new Error(' boom '), FALLBACK)).toBe('boom');
  });

  it('falls back for whitespace, empty, missing, or non-string messages', () => {
    expect(extractErrorMessage({message: '   '}, FALLBACK)).toBe(FALLBACK);
    expect(extractErrorMessage({message: ''}, FALLBACK)).toBe(FALLBACK);
    expect(extractErrorMessage({}, FALLBACK)).toBe(FALLBACK);
    expect(extractErrorMessage({message: 42}, FALLBACK)).toBe(FALLBACK);
    expect(extractErrorMessage({message: {text: 'x'}}, FALLBACK)).toBe(
      FALLBACK
    );
  });

  it('falls back for null, undefined, and primitive errors', () => {
    expect(extractErrorMessage(null, FALLBACK)).toBe(FALLBACK);
    expect(extractErrorMessage(undefined, FALLBACK)).toBe(FALLBACK);
    expect(extractErrorMessage('string error', FALLBACK)).toBe(FALLBACK);
    expect(extractErrorMessage(12, FALLBACK)).toBe(FALLBACK);
    expect(extractErrorMessage(0, FALLBACK)).toBe(FALLBACK);
  });
});
