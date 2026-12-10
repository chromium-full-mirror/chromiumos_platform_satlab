import {IDut} from '../models/dut';

/** Partner-facing labels for the DUT states reported by the fleet. */
const DUT_STATUS_LABELS: ReadonlyMap<string, string> = new Map([
  ['ready', 'Ready'],
  ['running', 'Busy'],
  ['repairing', 'Repairing'],
  ['deploying', 'Deploying'],
  ['repair_failed', 'Repair failed'],
  ['needs_repair', 'Needs repair'],
  ['needs_reset', 'Needs reset'],
  ['needs_manual_repair', 'Needs manual repair'],
  ['needs_replacement', 'Needs replacement'],
  ['needs_deploy', 'Needs deploy'],
  ['reserved', 'Reserved'],
  ['missing', 'Missing'],
]);

/** Busy fleet states and their partner-facing labels. */
const BUSY_DUT_LABELS: ReadonlyMap<string, string> = new Map([
  ['running', 'Busy'],
  ['repairing', 'Repairing'],
  ['deploying', 'Deploying'],
]);

/** A fleet state is one word of letters and underscores, e.g. needs_repair. */
const DUT_STATE_WORD_RE = /^[a-z_]+$/i;

/** Whether a DUT can take a launch now, later, or not at all. */
export type DutReadiness = 'ready' | 'busy' | 'not-ready';

/** Ready and total DUT counts of one pool. */
export interface IPoolReadiness {
  readonly ready: number;
  readonly total: number;
}

function normalizeStatus(status: string | null | undefined): string {
  return (status ?? '').trim().toLowerCase();
}

/**
 * Returns true when an enrolled DUT is currently in the ready state and not
 * running a Swarming task.
 */
export function isDutReady(dut: IDut): boolean {
  return !dut.isBusy && normalizeStatus(dut.status) === 'ready';
}

/**
 * Classifies a DUT status. When the authoritative `isBusy` flag (from
 * `BotInfo.BotState.BUSY`) is provided, it wins over string heuristics: a busy
 * bot is always `'busy'` (even for letter/underscore-only task names such as
 * `"test"` or `"audit_servo"`), and a non-busy bot only classifies as `'busy'`
 * for known busy fleet states. When `isBusy` is omitted, falls back to
 * treating non-state-word strings as task names.
 */
export function classifyDutStatus(
  status: string | null | undefined,
  isBusy?: boolean
): DutReadiness {
  if (isBusy === true) {
    return 'busy';
  }
  const normalized = normalizeStatus(status);
  if (normalized === 'ready') {
    return 'ready';
  }
  if (isBusy === false) {
    return BUSY_DUT_LABELS.has(normalized) ? 'busy' : 'not-ready';
  }
  const isTaskName = normalized !== '' && !DUT_STATE_WORD_RE.test(normalized);
  return isTaskName || BUSY_DUT_LABELS.has(normalized) ? 'busy' : 'not-ready';
}

/**
 * Sorts DUTs with ready devices first, then alphabetically by hostname.
 */
export function sortDutsReadyFirst(duts: readonly IDut[]): IDut[] {
  return [...duts].sort((a, b) => {
    const aReady = isDutReady(a);
    const bReady = isDutReady(b);
    if (aReady !== bReady) {
      return aReady ? -1 : 1;
    }
    return a.hostname.localeCompare(b.hostname);
  });
}

/**
 * Turns a raw DUT status (e.g. "repair_failed") into partner-facing text
 * ("Repair failed"). A task name is never shown: it reads "Busy". Unknown
 * state words are sentence-cased; a missing status stays empty.
 */
export function formatDutStatus(
  status: string | null | undefined,
  isBusy?: boolean
): string {
  const normalized = normalizeStatus(status);
  if (isBusy === true) {
    return BUSY_DUT_LABELS.get(normalized) ?? 'Busy';
  }
  const known = DUT_STATUS_LABELS.get(normalized);
  if (known) {
    return known;
  }
  if (classifyDutStatus(status, isBusy) === 'busy') {
    return 'Busy';
  }
  const spaced = normalized.replace(/_+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Formats a DUT option label, omitting the status suffix when it is unknown
 * (e.g. "dut-1 (Ready)" or just "dut-1").
 */
export function formatDutOptionLabel(dut: IDut): string {
  const status = formatDutStatus(dut.status, dut.isBusy);
  return status ? `${dut.hostname} (${status})` : dut.hostname;
}

/**
 * Returns the distinct, trimmed, sorted pools a DUT belongs to.
 */
export function getDutPools(dut: IDut | null | undefined): string[] {
  const pools = new Set<string>();
  for (const pool of dut?.pools ?? []) {
    const trimmed = pool.trim();
    if (trimmed) {
      pools.add(trimmed);
    }
  }
  return Array.from(pools).sort((a, b) => a.localeCompare(b));
}

/** Counts the known DUTs of `pool` and how many of them are ready. */
export function countPoolReadiness(
  pool: string,
  duts: readonly IDut[]
): IPoolReadiness {
  let total = 0;
  let ready = 0;
  for (const dut of duts) {
    if (!(dut.pools ?? []).some(p => p.trim() === pool)) {
      continue;
    }
    total++;
    if (isDutReady(dut)) {
      ready++;
    }
  }
  return {ready, total};
}

/**
 * Formats a pool option label with live ready/total DUT counts when matching
 * DUTs are known (e.g. "partner-dvt-pool (2/2 ready)").
 */
export function formatPoolOptionLabel(
  pool: string,
  duts: readonly IDut[]
): string {
  const {ready, total} = countPoolReadiness(pool, duts);
  return total === 0 ? pool : `${pool} (${ready}/${total} ready)`;
}

/**
 * Returns the non-blocking note about the readiness of a launch target, or ''
 * when there is nothing to say. Selected DUTs that are not ready win, then
 * selected DUTs that are busy, then the pool; hostnames not in `duts` are
 * never mentioned.
 */
export function formatDutReadinessWarning(
  duts: readonly IDut[],
  selectedHostnames: readonly string[],
  selectedPool: string
): string {
  const selected = new Set(selectedHostnames.map(h => h.trim()));
  const chosen = duts.filter(dut => selected.has(dut.hostname));
  const notReady = chosen.filter(
    dut => classifyDutStatus(dut.status, dut.isBusy) === 'not-ready'
  );
  if (notReady.length === 1) {
    const status =
      formatDutStatus(notReady[0].status, notReady[0].isBusy) ||
      'Status unknown';
    return (
      `${notReady[0].hostname} is not ready (${status}). ` +
      'The run may fail \u2014 check Manage DUTs.'
    );
  }
  if (notReady.length > 1) {
    return (
      `${notReady.length} selected DUTs are not ready. ` +
      'Runs may fail \u2014 check Manage DUTs.'
    );
  }
  const busy = chosen.filter(
    dut => classifyDutStatus(dut.status, dut.isBusy) === 'busy'
  );
  if (busy.length === 1) {
    return (
      `${busy[0].hostname} is busy with another job. ` +
      'The run will wait until it is free.'
    );
  }
  if (busy.length > 1) {
    return (
      `${busy.length} selected DUTs are busy. ` +
      'Runs will wait until they are free.'
    );
  }
  const pool = selectedPool.trim();
  const {ready, total} = countPoolReadiness(pool, duts);
  return pool && total > 0 && ready === 0
    ? 'No DUTs in this pool are ready. The run may wait or fail \u2014 ' +
        'check Manage DUTs.'
    : '';
}
