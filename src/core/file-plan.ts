import type { Brand } from './brand.js';
import { contentHash } from './hash.js';
import type { FileEntry } from './lock.js';
import { mergeStep, type PathMerge, USER_CHANGED } from './merge3/merge-step.js';
import { mergeOwnedText } from './merge3/merge-text.js';
import { isOwnText } from './merge3/own-text.js';
import { rejectChange } from './merge3/reject-text.js';
import { type OpKind, type PathOutcome, type PathState, UNOWNABLE } from './plan-types.js';
import type { RenderedEntry } from './render-tree.js';
import { keptSidecarReason, settledOp, sidecarAction, sidecarPath } from './sidecar.js';

/** Everything the planner knows about one owned or create-only path. */
export interface FileJob {
  readonly path: string;
  /** The kit's file; undefined when only the lock still lists the path. */
  readonly entry: RenderedEntry | undefined;
  readonly state: PathState | undefined;
  readonly sidecar: PathState | undefined;
  readonly lock: FileEntry | undefined;
  readonly removed: boolean;
  readonly ownable: boolean;
  /** Why a hook script the kit no longer writes stays, since a registration may still run it. */
  readonly held?: string | undefined;
  /** Whether the catalog writes the path as a create-only doc, which stays once the kit stops writing it. */
  readonly createOnly?: boolean;
  /** What to merge a changed file with; without it, the kit version goes to a sidecar. */
  readonly merge?: PathMerge | undefined;
  readonly brand: Brand;
}

/** One kit file being planned: the job, the kit content and the lock entry with any resolved sidecar applied. */
interface KitFile {
  readonly job: FileJob;
  readonly entry: RenderedEntry;
  readonly kitHash: string;
  /** The base the kit last wrote, or null where it never wrote. */
  readonly base: string | null;
  readonly pending: string | undefined;
}

const OWN = "less than half of the kit's text is left in it, so it counts as the user's own";

type Change = Omit<PathOutcome, 'ops' | 'removed'>;

function outcome(job: FileJob, kind: OpKind, reason: string, change: Change = {}): PathOutcome {
  const moved = 'its lock entry now names the module and strategy that write it';
  const op = settledOp(kind, reason, { before: job.lock, after: change.file, sidecar: job.sidecar, moved });
  return { ops: [{ ...op, path: job.path }], removed: [], ...change };
}

function entryOf(file: KitFile, base: string | null, pending?: string): FileEntry {
  const strategy = file.entry.strategy === 'create-only' ? 'create-only' : 'owned';
  return { module: file.entry.module, strategy, base, ...(pending === undefined ? {} : { pending }) };
}

// "The next run finds pending with no sidecar on disk and moves base to pending" (ADR-0014).
function kitFile(job: FileJob, entry: RenderedEntry): KitFile {
  const kitHash = contentHash(entry.content);
  const { lock } = job;
  if (lock?.pending !== undefined && job.sidecar === undefined) {
    return { job, entry, kitHash, base: lock.pending, pending: undefined };
  }
  return { job, entry, kitHash, base: lock?.base ?? null, pending: lock?.pending };
}

function userDeleted(job: FileJob): PathOutcome {
  const reason = 'the user deleted it; recorded in removed[] so the kit never recreates it';
  return { ops: [{ kind: 'respectRemoval', path: job.path, reason }], removed: [{ path: job.path }] };
}

function toSidecar(file: KitFile, why: string): PathOutcome {
  const { job, entry, kitHash } = file;
  const sidecar = sidecarPath(job.path, job.brand);
  const action = sidecarAction(job.sidecar, entry.content, (text) => contentHash(text) === file.pending);
  if (action === 'kept') {
    const kept = entryOf(file, file.base, file.pending);
    return outcome(job, 'skip', `${why}; ${keptSidecarReason(job.path, job.brand)}`, { file: kept });
  }
  const next = entryOf(file, file.base, kitHash);
  if (action === 'same') {
    return outcome(job, 'skip', `${why}; ${sidecar} already holds the kit version`, { file: next });
  }
  const reason = `${why}; it stays, and the kit's version goes to ${sidecar}`;
  return outcome(job, 'sidecar', reason, { file: next, sidecar: entry.content });
}

function withEolOf(content: string, previous: string): string {
  return previous.includes('\r\n') ? content.replaceAll('\n', '\r\n') : content;
}

function planExisting(file: KitFile, content: string): PathOutcome {
  const { job, entry, kitHash, base } = file;
  const current = contentHash(content);
  if (current === kitHash) {
    const kept = base === kitHash && file.pending === undefined;
    const reason = kept ? 'unchanged' : 'already holds the kit version, which is recorded as its base';
    return outcome(job, kept ? 'skip' : 'adopt', reason, { file: entryOf(file, kitHash) });
  }
  if (base !== null && current === base) {
    const reason = 'unchanged since the kit wrote it, so it is rewritten with the new kit version';
    return outcome(job, 'create', reason, {
      content: withEolOf(entry.content, content),
      file: entryOf(file, kitHash),
    });
  }
  if (base === kitHash) {
    const reason = 'the user changed it and the kit has nothing new';
    return outcome(job, 'skip', reason, { file: entryOf(file, kitHash, file.pending) });
  }
  if (base === null) return toSidecar(file, 'you already have this file');
  return bothChanged(file, base, content);
}

// Only Markdown is merged: a script merged line by line could run something neither side wrote. While a sidecar
// waits, its kit version is not in the file yet, so a merge from the older base would offer it twice.
function bothChanged(file: KitFile, base: string, yours: string): PathOutcome {
  const { job, entry } = file;
  if (file.pending !== undefined || !job.path.endsWith('.md')) return toSidecar(file, USER_CHANGED);
  const baseText = job.merge?.bases.get(base);
  if (baseText !== undefined && isOwnText(baseText, yours)) return toSidecar(file, OWN);
  const step = mergeStep(job.merge, base, yours, (baseText) =>
    mergeOwnedText({ base: baseText, yours, kit: entry.content }),
  );
  if (step.op === 'sidecar') return toSidecar(file, step.reason);
  return outcome(job, step.op, step.reason, {
    file: entryOf(file, file.kitHash),
    ...(step.text === undefined ? {} : { content: step.text }),
    ...rejectChange(job.merge, step.rejected),
  });
}

function planOwned(file: KitFile): PathOutcome {
  const { job, entry, kitHash } = file;
  const { state } = job;
  if (state === undefined && file.base !== null) return userDeleted(job);
  if (state === undefined) {
    return outcome(job, 'create', 'new kit file', { content: entry.content, file: entryOf(file, kitHash) });
  }
  if (state.kind === 'file') return planExisting(file, state.content);
  if (file.base === kitHash) {
    const reason =
      'the user replaced it with something the kit never writes through, and the kit has nothing new';
    return outcome(job, 'skip', reason, { file: entryOf(file, kitHash, file.pending) });
  }
  return toSidecar(
    file,
    `is ${state.kind === 'symlink' ? 'a symlink' : 'not a regular text file'}, which the kit never writes through`,
  );
}

function planCreateOnly(file: KitFile): PathOutcome {
  const { job, entry, kitHash } = file;
  const { state, lock } = job;
  if (state === undefined && lock !== undefined) return userDeleted(job);
  if (state === undefined) {
    return outcome(job, 'create', 'new kit file', { content: entry.content, file: entryOf(file, kitHash) });
  }
  if (lock !== undefined) {
    const reason = 'written once by the kit; create-only files are never touched again';
    return outcome(job, 'skip', reason, { file: entryOf(file, lock.base) });
  }
  if (state.kind === 'file' && contentHash(state.content) === kitHash) {
    return outcome(job, 'adopt', 'already holds the kit version', { file: entryOf(file, kitHash) });
  }
  return outcome(job, 'skip', 'already exists; a create-only file is written only where none is');
}

function holds(state: PathState | undefined, hash: string): boolean {
  return state?.kind === 'file' && contentHash(state.content) === hash;
}

// As for a file the kit still writes, a sidecar that is gone means its kit version was seen (ADR-0014). A file the kit
// never wrote stays the user's then, unless it holds that version.
function settledEntry({ state, sidecar }: FileJob, lock: FileEntry): FileEntry {
  const { module, strategy, base, pending } = lock;
  if (pending === undefined || sidecar !== undefined) return lock;
  return { module, strategy, base: base !== null || holds(state, pending) ? pending : null };
}

// A sidecar that still holds the pending kit version goes with its file, since nothing records it afterwards.
function deletedOutcome(job: FileJob, { pending }: FileEntry, reason: string): PathOutcome {
  const deleted = outcome(job, 'delete', reason, { content: null });
  if (pending === undefined || !holds(job.sidecar, pending)) return deleted;
  const path = sidecarPath(job.path, job.brand);
  const beside = { kind: 'delete', path, reason: 'its file goes, and it is as the kit wrote it' } as const;
  return { ...deleted, ops: [...deleted.ops, beside], sidecar: null };
}

function isAsWritten(state: PathState, { base }: FileEntry): boolean {
  return base !== null && holds(state, base);
}

function planDropped(job: FileJob, lock: FileEntry): PathOutcome {
  const { state } = job;
  if (!job.ownable) {
    return outcome(job, 'skip', UNOWNABLE, { file: lock });
  }
  const settled = settledEntry(job, lock);
  const keep = { file: settled };
  // The catalog says which files are docs, as the lock is untrusted; a doc the lock records as one stays a doc too.
  if (lock.strategy === 'create-only' || job.createOnly === true) {
    return outcome(job, 'skip', 'create-only files stay after the kit stops writing them', keep);
  }
  if (job.held !== undefined) {
    return outcome(job, 'skip', `the kit no longer writes it, but ${job.held}; kept`, keep);
  }
  if (state === undefined) {
    return outcome(job, 'delete', 'the kit no longer writes it, and it is already gone');
  }
  if (!isAsWritten(state, settled)) {
    return outcome(job, 'skip', 'the kit no longer writes it, but it is not as the kit wrote it; kept', keep);
  }
  const reason = 'the kit no longer writes it, and it is unchanged since the kit wrote it';
  return deletedOutcome(job, settled, reason);
}

/**
 * Plans an owned or create-only path (#22, ADR-0014). An owned file unchanged since the kit wrote it is rewritten;
 * a file the user changed, or found different on first contact, is never overwritten and the kit version goes
 * to its sidecar; a file identical to the kit version is adopted; a kit file the user deleted goes to `removed[]`.
 * A create-only file is written only where none exists. A symlink is never written through.
 */
export function planFile(job: FileJob): PathOutcome {
  const { entry, lock } = job;
  if (entry === undefined) return lock === undefined ? { ops: [], removed: [] } : planDropped(job, lock);
  if (job.removed) {
    // Only a lock entry left beside the removal, as a rebuilt lock can hold, still changes the lock.
    const kind = lock === undefined ? 'skip' : 'respectRemoval';
    const reason = 'the user deleted it earlier; the kit never recreates it';
    return { ops: [{ kind, path: job.path, reason }], removed: [] };
  }
  const file = kitFile(job, entry);
  return entry.strategy === 'create-only' ? planCreateOnly(file) : planOwned(file);
}
