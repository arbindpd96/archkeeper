import { isRecord } from '../../../core/text.js';
import { readState, type StateWrite, writeState } from '../state.js';

/** Where the newest checks are kept: `{ "v": 1, "runs": Run[] }`, per computer and out of git. */
export const LEDGER = 'checks.json';

const VERSION = 1;
const NEWEST = 40;
/** How long a note waits before it looks whether another program's write dropped it, and how often it tries. */
const PAUSE_MS = 25;
const MOST_TRIES = 5;
const KINDS = ['test', 'types', 'lint', 'build', 'commit'] as const;

/** What a shell command did that says something about the work. */
export type Kind = (typeof KINDS)[number];

/** One check or commit that ran. It holds no word of the command and none of its output. */
export interface Run {
  /** When the hook noted it, in milliseconds. */
  readonly at: number;
  readonly session: string;
  readonly kind: Kind;
  /** 12 characters of a hash of the check's words; for a commit, of HEAD's own hash. */
  readonly id: string;
  /** Whether a check was the only command in its line and ran in the project folder; true for every commit. */
  readonly alone: boolean;
  /** Null when another command followed it, so that the exit code was not its own. */
  readonly ok: boolean | null;
  /** Of a failure: what stays the same when the same error comes again. */
  readonly signature?: string;
  /** Of a commit: when the newest of its work files was saved or removed, in milliseconds. */
  readonly changedAt?: number;
  /** Of a commit that removed a work file: the same without the files that are gone, whose time is only a guess. */
  readonly keptAt?: number;
  /** Of an amended commit: the id of the one it took the place of. */
  readonly replaces?: string;
  /** Of a commit that holds one work file: how many lines of it changed. */
  readonly lines?: number;
}

/** The runs, the oldest first. */
export interface Ledger {
  readonly runs: readonly Run[];
}

const isTime = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);

function hasOptionalFields(run: Readonly<Record<string, unknown>>): boolean {
  const { signature, replaces, changedAt, keptAt, lines } = run;
  const texts = [signature, replaces].filter((value) => value !== undefined);
  const numbers = [changedAt, keptAt, lines].filter((value) => value !== undefined);
  return texts.every((value) => typeof value === 'string') && numbers.every(isTime);
}

function isRun(value: unknown): value is Run {
  if (!isRecord(value)) return false;
  const { at, session, kind, id, alone, ok } = value;
  const isNamed = typeof session === 'string' && typeof id === 'string';
  const isJudged = typeof alone === 'boolean' && (ok === null || typeof ok === 'boolean');
  return isTime(at) && isNamed && isJudged && KINDS.some((one) => one === kind) && hasOptionalFields(value);
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The list, or why there is none: `damaged` is no JSON, another version or a run of another shape. */
export function readLedger(projectDir: string): Ledger | 'missing' | 'damaged' {
  const text = readState(projectDir, LEDGER);
  if (text === null) return 'missing';
  const value = parsed(text);
  if (!isRecord(value) || value.v !== VERSION || !Array.isArray(value.runs)) return 'damaged';
  const runs: readonly unknown[] = value.runs;
  return runs.every(isRun) ? { runs } : 'damaged';
}

const isSame = (left: Run, right: Run): boolean =>
  left.at === right.at && left.session === right.session && left.kind === right.kind && left.id === right.id;

function missingFrom(ledger: ReturnType<typeof readLedger>, runs: readonly Run[]): readonly Run[] {
  return typeof ledger === 'string'
    ? runs
    : runs.filter((run) => !ledger.runs.some((one) => isSame(one, run)));
}

/** Waits a moment for another program's write. */
export function pause(): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, PAUSE_MS);
}

/**
 * Adds runs to the list and keeps the newest 40. A missing or damaged list starts afresh, also with no run to add.
 * So a list that is there tells "nothing ran" from "nothing was ever noted here".
 */
export function noteRuns(projectDir: string, runs: readonly Run[]): StateWrite {
  const newest = runs.slice(-NEWEST);
  let ledger = readLedger(projectDir);
  let missing: readonly Run[] = newest;
  // Checks that ran side by side are noted at the same moment, and the later write would drop the other's runs.
  for (let tries = 0; tries < MOST_TRIES; tries += 1) {
    if (typeof ledger !== 'string' && missing.length === 0) break;
    const kept = [...(typeof ledger === 'string' ? [] : ledger.runs), ...missing].slice(-NEWEST);
    const saved = writeState(projectDir, LEDGER, `${JSON.stringify({ v: VERSION, runs: kept })}\n`);
    if (!saved.written || newest.length === 0) return saved;
    pause();
    ledger = readLedger(projectDir);
    missing = missingFrom(ledger, newest);
  }
  return { written: true };
}
