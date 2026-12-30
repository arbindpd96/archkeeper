import { BRAND } from '../../../core/brand.js';
import { isRecord, isStringList } from '../../../core/text.js';
import { headerValue, type ProjectStatus, projectStatus, type StatusEntry } from '../git-status.js';
import { readState, type StateWrite, writeState } from '../state.js';

/** The snapshot's state name under `<state dir>/local/` (ADR-0014). */
const SNAPSHOT_STATE = 'snapshots/latest.json';
/** The snapshot's project-relative path, as hooks name it. */
export const SNAPSHOT_FILE = `${BRAND.stateDir}/local/${SNAPSHOT_STATE}`;
const MAX_STATUS_LINES = 50;
const MAX_AGE_MS = 15 * 60_000;

/** What pre-compact saves before Claude Code compacts the conversation, from the clock and git alone. */
export interface Snapshot {
  readonly savedAt: string;
  /** The branch, or null on a detached HEAD or when git could not say. */
  readonly branch: string | null;
  /** The first 50 lines of `git status --short` for the project folder, or null when git could not say. */
  readonly status: readonly string[] | null;
  /** How many status lines were left out after the first 50. */
  readonly more: number;
}

/** An entry as `git status --short` shows it, with its two-letter code. */
export function shortLine({ record, path, from }: StatusEntry): string {
  const kind = record.slice(0, 1);
  const code = kind === '?' || kind === '!' ? `${kind}${kind}` : record.slice(2, 4).replaceAll('.', ' ');
  return `${code} ${from === undefined ? path : `${from} -> ${path}`}`;
}

/** The current branch, or null on a detached HEAD. */
export function branchOf({ records }: ProjectStatus): string | null {
  return headerValue(records, '# branch.head ', '(detached)') ?? null;
}

/** Takes a project's snapshot at `now`: the branch and `git status --short`, untracked files included. */
export function takeSnapshot(projectDir: string, now: Date): Snapshot {
  const status = projectStatus(projectDir, true);
  const lines = status?.entries.map(shortLine) ?? [];
  return {
    savedAt: now.toISOString(),
    branch: status === undefined ? null : branchOf(status),
    status: status === undefined ? null : lines.slice(0, MAX_STATUS_LINES),
    more: Math.max(0, lines.length - MAX_STATUS_LINES),
  };
}

/** Saves a snapshot as the latest, through the runtime's confined state write. */
export function saveSnapshot(projectDir: string, snapshot: Snapshot): StateWrite {
  return writeState(projectDir, SNAPSHOT_STATE, `${JSON.stringify(snapshot, null, 2)}\n`);
}

const isTime = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value));
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

function snapshotOf(value: unknown): Snapshot | undefined {
  if (!isRecord(value)) return undefined;
  const { savedAt, branch, status, more } = value;
  const branchOk = branch === null || typeof branch === 'string';
  const statusOk = status === null || isStringList(status);
  return isTime(savedAt) && branchOk && statusOk && isCount(more)
    ? { savedAt, branch, status, more }
    : undefined;
}

// Compaction follows its PreCompact hook within minutes, so an older snapshot, or one from the future, is not its own.
function isRecent(snapshot: Snapshot, now: number): boolean {
  const age = now - Date.parse(snapshot.savedAt);
  return age >= 0 && age <= MAX_AGE_MS;
}

/**
 * The snapshot saved in the 15 minutes before `now` (milliseconds since the epoch), or undefined when there is none,
 * it is older or from the future, or it does not hold a snapshot's fields.
 */
export function readSnapshot(projectDir: string, now: number): Snapshot | undefined {
  const text = readState(projectDir, SNAPSHOT_STATE);
  if (text === null) return undefined;
  try {
    const snapshot = snapshotOf(JSON.parse(text));
    return snapshot !== undefined && isRecent(snapshot, now) ? snapshot : undefined;
  } catch {
    return undefined;
  }
}
