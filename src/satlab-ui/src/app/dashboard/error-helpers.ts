import {
  extractPresetErrorMessage,
  LAUNCH_TIMEOUT_ERROR_MESSAGE,
} from '../models/presets';

export {
  GRPC_DEADLINE_EXCEEDED,
  GRPC_UNIMPLEMENTED,
  LAUNCH_TIMEOUT_ERROR_MESSAGE,
  UNIMPLEMENTED_ERROR_MESSAGE,
} from '../models/presets';

/**
 * Converts an RPC error into a user-facing message.
 *
 * Maps gRPC UNIMPLEMENTED to an "update Satlab" message and DEADLINE_EXCEEDED
 * to `timeoutMessage`; otherwise returns the trimmed error message, or
 * `fallback` when none is available.
 */
export function extractErrorMessage(
  err: unknown,
  fallback: string,
  timeoutMessage: string = LAUNCH_TIMEOUT_ERROR_MESSAGE
): string {
  return extractPresetErrorMessage(err, fallback, timeoutMessage);
}
