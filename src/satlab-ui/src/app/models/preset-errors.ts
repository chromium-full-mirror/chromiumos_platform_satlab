/**
 * Error handling shared by the presets dashboard: gRPC status mapping and the
 * split of a raw RPC error into partner copy and support material.
 */

/** gRPC status code DEADLINE_EXCEEDED. */
export const GRPC_DEADLINE_EXCEEDED = 4;

/** gRPC status code UNIMPLEMENTED. */
export const GRPC_UNIMPLEMENTED = 12;

/** Shown when this Satlab predates the presets dashboard RPCs. */
export const UNIMPLEMENTED_ERROR_MESSAGE =
  "Satlab update required: this Satlab version doesn't support validation " +
  'checklists yet. Update Satlab and try again.';

/** Default timeout message for launch RPCs, which may outlive the deadline. */
export const LAUNCH_TIMEOUT_ERROR_MESSAGE =
  'Request timed out. Jobs may still be starting \u2014 check View Jobs ' +
  'before relaunching.';

/** Fallback summary for a failed LabQual launch on one DUT. */
export const DUT_LAUNCH_FALLBACK_ERROR = "Couldn't launch on this DUT.";

/** Row text for a DUT skipped until the extra run is confirmed. */
export const EXTRA_RUN_UNCONFIRMED_ERROR = 'Extra run needs confirmation.';

/** Longest raw message that is still shown as the summary. */
export const MAX_FRIENDLY_SUMMARY_LENGTH = 160;

const SUPPLEMENTAL_REQUIRED_RE = /supplemental confirmation required/i;
const RPC_ERROR_PREFIX_RE = /^rpc error: code = (\w+) desc =\s*/i;
/**
 * Text that must not reach the page body: storage and web references, RPC
 * errors wrapped inside the message, and the server's wording for an extra
 * run (the confirmation prompt is handled before the error gets here).
 */
const INTERNAL_REFERENCE_RE = new RegExp(
  `gs://|https?://|rpc error:|${SUPPLEMENTAL_REQUIRED_RE.source}`,
  'i'
);
const GRPC_CANCELLED = 1;
const GRPC_UNKNOWN = 2;
const GRPC_INTERNAL = 13;
const GRPC_UNAVAILABLE = 14;
/** Statuses whose message is never partner-readable text. */
const OPAQUE_GRPC_CODES: ReadonlySet<unknown> = new Set([
  GRPC_CANCELLED,
  GRPC_UNKNOWN,
  GRPC_INTERNAL,
  GRPC_UNAVAILABLE,
]);
/** Code names as Go prints them in `rpc error: code = <Name> desc = ...`. */
const GRPC_CODE_BY_NAME: ReadonlyMap<string, number> = new Map([
  ['canceled', GRPC_CANCELLED],
  ['unknown', GRPC_UNKNOWN],
  ['deadlineexceeded', GRPC_DEADLINE_EXCEEDED],
  ['unimplemented', GRPC_UNIMPLEMENTED],
  ['internal', GRPC_INTERNAL],
  ['unavailable', GRPC_UNAVAILABLE],
]);

/** A launch or load error split into partner copy and support material. */
export interface IFriendlyError {
  /** One partner-facing sentence, free of internal plumbing. */
  readonly summary: string;
  /** Trimmed raw error message for Technical details; empty when none. */
  readonly detail: string;
}

/**
 * Returns true when a launch RPC failed because the assignment became
 * COMPLETED and the server now requires supplemental-run confirmation.
 */
export function isSupplementalConfirmationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const message = (err as {message?: unknown}).message;
  return typeof message === 'string' && SUPPLEMENTAL_REQUIRED_RE.test(message);
}

interface IRawError {
  /** Numeric gRPC status when the transport provided one. */
  readonly code: unknown;
  /** Trimmed raw text; '' when the error carries none. */
  readonly detail: string;
  /** True for thrown primitives, which are never partner copy. */
  readonly primitive: boolean;
}

function readRawError(err: unknown): IRawError {
  if (err === null || err === undefined) {
    return {code: undefined, detail: '', primitive: false};
  }
  if (typeof err !== 'object') {
    return {code: undefined, detail: String(err).trim(), primitive: true};
  }
  const {code, message} = err as {code?: unknown; message?: unknown};
  const detail = typeof message === 'string' ? message.trim() : '';
  return {code, detail, primitive: false};
}

/** Makes a server message read as a sentence: capital first, final stop. */
function toSentence(text: string): string {
  const capitalized = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
}

/**
 * Splits an RPC error into a partner-facing summary and the raw detail.
 *
 * The status is the numeric code, or else the code named in a leading
 * `rpc error: code = X desc = ` prefix. UNIMPLEMENTED maps to an "update
 * Satlab" message and DEADLINE_EXCEEDED to `timeoutMessage`. Otherwise the
 * prefix is stripped and the rest becomes the summary, as a sentence, unless
 * it would leak internals (an opaque status, a gs:// or http(s):// reference,
 * a nested rpc error, the server's extra-run wording, an over-long message or
 * a thrown primitive); the summary is then `fallback` plus a pointer to
 * Technical details. The pointer only appears when there is detail to see.
 */
export function extractFriendlyError(
  err: unknown,
  fallback: string,
  timeoutMessage: string = LAUNCH_TIMEOUT_ERROR_MESSAGE
): IFriendlyError {
  const {code, detail, primitive} = readRawError(err);
  const prefix = RPC_ERROR_PREFIX_RE.exec(detail);
  const namedStatus = GRPC_CODE_BY_NAME.get((prefix?.[1] ?? '').toLowerCase());
  const status = typeof code === 'number' ? code : namedStatus;
  if (status === GRPC_UNIMPLEMENTED) {
    return {summary: UNIMPLEMENTED_ERROR_MESSAGE, detail};
  }
  if (status === GRPC_DEADLINE_EXCEEDED) {
    return {summary: timeoutMessage, detail};
  }
  if (!detail) {
    return {summary: fallback, detail};
  }
  const stripped = prefix ? detail.slice(prefix[0].length).trim() : detail;
  const opaque =
    primitive ||
    !stripped ||
    OPAQUE_GRPC_CODES.has(status) ||
    OPAQUE_GRPC_CODES.has(namedStatus) ||
    INTERNAL_REFERENCE_RE.test(stripped) ||
    stripped.length > MAX_FRIENDLY_SUMMARY_LENGTH;
  return opaque
    ? {summary: `${fallback} See Technical details.`, detail}
    : {summary: toSentence(stripped), detail};
}
