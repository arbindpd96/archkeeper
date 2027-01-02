import { exactHash } from '../../../core/hash.js';
import { isRecord, isStringList } from '../../../core/text.js';
import { pause } from '../../../system/busy-files.js';
import { readOwnState, type StateWrite, writeState } from '../state.js';

/** Where the newest checks are kept: `{ "v": 1, "runs": Run[] }` and the folder's mark, per computer and out of git. */
export const LEDGER = 'checks.json';

const VERSION = 1;
const NEWEST = 40;
/** How long a note waits before it looks whether another program's write dropped it, and how often it tries. */
export const PAUSE_MS = 25;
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
  /** The {@link shortId} of a check's words, or of a commit's own hash. */
  readonly id: string;
  /** Whether a check was the only command in its line and ran in the project folder; true for every commit. */
  readonly alone: boolean;
  /** Null when another command followed it, so that the exit code was not its own. */
  readonly ok: boolean | null;
  /** Of a failure: what stays the same when the same error comes again. */
  readonly signature?: string;
  /** Of a failure: the message of the person that Claude worked on, where Claude Code names it. */
  readonly prompt?: string | undefined;
  /** Of a commit: when the newest of its work files was saved or removed, in milliseconds. */
  readonly changedAt?: number;
  /** Of a commit that removed a work file: the same without the files that are gone, whose time is only a guess. */
  readonly keptAt?: number | undefined;
  /** Of an amended commit: the id of the one it took the place of. */
  readonly replaces?: string | undefined;
  /** Of a commit: how many lines of its work files changed; none where one of them is not text. */
  readonly lines?: number | undefined;
  /** Of a commit: the {@link fileIds} of its work files. */
  readonly files?: readonly string[];
}

/** The first 12 characters of a hash, which tell the runs of the list apart. */
export const shortId = (hash: string): string => hash.slice(0, 12);

/** A small change is in no more files than this. */
export const FEW_FILES = 3;

/** What tells files apart without their names; one more than a few is enough to know that there are too many. */
export const fileIds = (files: readonly string[]): string[] =>
  files.slice(0, FEW_FILES + 1).map((file) => shortId(exactHash(file)));

/** The runs, the oldest first. */
export interface Ledger {
  readonly runs: readonly Run[];
}

/** The type that each field of a run has to have for the list to count. */
const TYPES = { at: 'number', session: 'string', kind: 'string', id: 'string', alone: 'boolean' };
const TYPES_IF_THERE = {
  signature: 'string',
  replaces: 'string',
  changedAt: 'number',
  keptAt: 'number',
  lines: 'number',
};

function isRun(value: unknown): value is Run {
  if (!isRecord(value)) return false;
  const { kind, ok, files = [] } = value;
  return (
    Object.entries(TYPES).every(([name, type]) => typeof value[name] === type) &&
    Object.entries(TYPES_IF_THERE).every(([name, type]) =>
      ['undefined', type].includes(typeof value[name]),
    ) &&
    KINDS.some((one) => one === kind) &&
    (ok === null || typeof ok === 'boolean') &&
    isStringList(files)
  );
}

/** This folder's list, or undefined when it is missing or damaged: no JSON, another version or a run of another shape. */
export function readLedger(projectDir: string): Ledger | undefined {
  const value = readOwnState(projectDir, LEDGER);
  if (value?.v !== VERSION || !Array.isArray(value.runs)) return undefined;
  const runs: readonly unknown[] = value.runs;
  return runs.every(isRun) ? { runs } : undefined;
}

const isSame = (left: Run, right: Run): boolean =>
  left.at === right.at && left.session === right.session && left.kind === right.kind && left.id === right.id;

function missingFrom(ledger: Ledger | undefined, runs: readonly Run[]): readonly Run[] {
  return runs.filter((run) => ledger?.runs.some((one) => isSame(one, run)) !== true);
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
    if (ledger !== undefined && missing.length === 0) break;
    const kept = [...(ledger?.runs ?? []), ...missing].slice(-NEWEST);
    const saved = writeState(projectDir, LEDGER, { v: VERSION, runs: kept });
    if (!saved.written || newest.length === 0) return saved;
    pause(PAUSE_MS);
    ledger = readLedger(projectDir);
    missing = missingFrom(ledger, newest);
  }
  return { written: true };
}
