import {
  formatDeviceKey,
  GRPC_DEADLINE_EXCEEDED,
  IAssignmentView,
} from '../../models/presets';
import {ITechnicalDetailRow} from '../technical-details/technical-details-helpers';

/** Completed checklists shown before "Show all" is used. */
export const COMPLETED_PREVIEW_COUNT = 5;

export const LOAD_CHECKLISTS_FALLBACK_ERROR =
  "Couldn't load checklists. Please try again.";
export const LOAD_CHECKLISTS_TIMEOUT_ERROR =
  'Loading checklists timed out. Please try again.';

/** The checklists a page shows, split into its two lists. */
export interface IChecklistLists {
  /** Active checklists, plus any in a state this UI does not know. */
  readonly active: readonly IAssignmentView[];
  readonly completed: readonly IAssignmentView[];
}

/** Normalized (trimmed, lowercased) board/model key used for matching. */
export function normalizeDeviceKey(board: string, model: string): string {
  return formatDeviceKey(
    (board ?? '').trim().toLowerCase(),
    (model ?? '').trim().toLowerCase()
  );
}

/**
 * Drops UPCOMING checklists: staged drafts are not shown to partners and are
 * not counted anywhere.
 */
export function dropUpcomingChecklists(
  assignments: readonly IAssignmentView[]
): readonly IAssignmentView[] {
  return assignments.filter(assignment => assignment.state !== 'UPCOMING');
}

/**
 * Splits checklists into the Active and Completed lists, keeping server
 * order. Unknown (future) states stay in the Active list so they never
 * silently disappear; their cards render a non-launchable state badge.
 */
export function splitChecklists(
  assignments: readonly IAssignmentView[]
): IChecklistLists {
  return {
    active: assignments.filter(a => a.state !== 'COMPLETED'),
    completed: assignments.filter(a => a.state === 'COMPLETED'),
  };
}

/**
 * Returns the IDs of active checklists that share their name and device with
 * another one in `active`; only those cards need "Cycle N" to be told apart.
 */
export function findLookalikeChecklistIds(
  active: readonly IAssignmentView[]
): ReadonlySet<string> {
  const idsByIdentity = new Map<string, string[]>();
  for (const assignment of active) {
    const identity = JSON.stringify([
      assignment.displayName,
      normalizeDeviceKey(assignment.board, assignment.model),
    ]);
    const ids = idsByIdentity.get(identity) ?? [];
    ids.push(assignment.assignmentId);
    idsByIdentity.set(identity, ids);
  }
  const lookalikes = new Set<string>();
  for (const ids of idsByIdentity.values()) {
    if (ids.length > 1) {
      ids.forEach(id => lookalikes.add(id));
    }
  }
  return lookalikes;
}

/** The completed checklists to render: a preview unless all are requested. */
export function previewCompleted(
  completed: readonly IAssignmentView[],
  showAll: boolean
): readonly IAssignmentView[] {
  return showAll ? completed : completed.slice(0, COMPLETED_PREVIEW_COUNT);
}

/**
 * Whether the Completed section is open: the user's last explicit choice, or
 * by default only when there is no active checklist to show instead.
 */
export function isCompletedExpanded(
  userChoice: boolean | null,
  activeCount: number
): boolean {
  return userChoice ?? activeCount === 0;
}

/**
 * Whether any checklist card is on screen: an active one, or completed ones
 * with their section open.
 */
export function hasVisibleCard(
  lists: IChecklistLists,
  completedExpanded: boolean
): boolean {
  return (
    lists.active.length > 0 || (lists.completed.length > 0 && completedExpanded)
  );
}

/**
 * Banner text for a refresh that failed while checklists stay on screen; it
 * points to Technical details only when there is a raw error to see there.
 */
export function formatRefreshFailure(detail: string): string {
  const base = "Couldn't refresh checklists. Showing the last loaded data.";
  return detail ? `${base} See Technical details.` : base;
}

/**
 * Partner-facing text for a failed DUT list load. Only a timeout is named as
 * the reason; raw RPC messages are never shown.
 */
export function formatDutsLoadError(err: unknown): string {
  const code =
    err && typeof err === 'object' ? (err as {code?: unknown}).code : null;
  return code === GRPC_DEADLINE_EXCEEDED
    ? "Couldn't load DUTs right now (request timed out)."
    : "Couldn't load DUTs right now.";
}

/** Technical details of a failed checklist load: the raw error, if any. */
export function buildLoadErrorRows(detail: string): ITechnicalDetailRow[] {
  return detail ? [{label: 'Error', value: detail, mono: true}] : [];
}
