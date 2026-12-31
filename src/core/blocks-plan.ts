import { importChange, withoutBlocks } from './block-removal.js';
import type { Brand } from './brand.js';
import { type BlockEdits, editBlocks } from './blocks-edit.js';
import { blockParts, type BlocksFile, emptyBlocks, parseBlocks } from './blocks-file.js';
import { conflictedBlocks, planUnwritableBlocks } from './blocks-unwritable.js';
import { MergeError } from './errors.js';
import { contentHash } from './hash.js';
import type { BlockEntry, Removal } from './lock.js';
import { mergeStep, type MergeTaken, type PathMerge } from './merge3/merge-step.js';
import { mergeBlockBody, type MergeOutcome } from './merge3/merge-text.js';
import { rejectedInFile } from './merge3/reject-blocks.js';
import { rejectChange } from './merge3/reject-text.js';
import {
  type OpKind,
  type Ownable,
  type PathOutcome,
  type PathState,
  type PlanOp,
  UNOWNABLE,
} from './plan-types.js';
import type { RenderedEntry } from './render-tree.js';
import { blocksSidecarReason, settledOp, sidecarAction, sidecarPath } from './sidecar.js';
import { toLf } from './text.js';
import { type Ignored, ignoringBlock } from './uninstall-ignore.js';

/** Everything the planner knows about one blocks path. */
export interface BlocksJob {
  readonly path: string;
  readonly entries: readonly RenderedEntry[];
  readonly state: PathState | undefined;
  readonly sidecar: PathState | undefined;
  readonly lock: ReadonlyMap<string, BlockEntry> | undefined;
  readonly isRemoved: (blockId: string) => boolean;
  readonly ownable: Ownable;
  /** The files the project holds that a `.gitignore` block may name: a block that ignores one stays. */
  readonly ignored?: Ignored;
  /** What to merge a changed block with; without it, the kit version goes to the file's sidecar. */
  readonly merge?: PathMerge | undefined;
  readonly brand: Brand;
}

/** What the planner decided for one block. */
interface Decision {
  readonly id: string;
  readonly op: OpKind;
  readonly reason: string;
  /** The next lock entry; undefined drops the block from the lock. */
  readonly entry?: BlockEntry;
  /** Kit content written in place (insert or replace), or only into the sidecar (`sidecar`). */
  readonly body?: string;
  /** The merge of the user's and the kit's changes, which is written in place. */
  readonly merged?: MergeTaken;
  /** Removes the block from the file. */
  readonly strip?: boolean;
  /** Records the block in `removed[]`. */
  readonly removal?: boolean;
}

/** One kit block being planned, with the lock entry after any resolved sidecar. */
interface KitBlock {
  readonly id: string;
  readonly body: string;
  readonly kitHash: string;
  /** The content the kit last wrote to the block, or null where it never wrote. */
  readonly base: string | null;
  readonly pending: string | undefined;
}

/** A kit block as it is in the file, with the line ending of the file. */
interface FoundBlock {
  readonly body: string;
  readonly eol: BlocksFile['eol'];
}

function entryOf(base: string | null, pending?: string): BlockEntry {
  return pending === undefined ? { base } : { base, pending };
}

function kitBlock(entry: RenderedEntry, lock: BlockEntry | undefined): KitBlock {
  const body = entry.content;
  const base = lock?.base ?? null;
  return { id: entry.blockId ?? '', body, kitHash: contentHash(body), base, pending: lock?.pending };
}

function missingBlock(block: KitBlock): Decision {
  const { id, body, kitHash } = block;
  if (block.base === null) {
    return { id, op: 'insertBlock', reason: 'adds the kit block', entry: { base: kitHash }, body };
  }
  const reason = 'the user deleted the kit block; recorded in removed[] so it is never added back';
  return { id, op: 'respectRemoval', reason, removal: true };
}

// While a sidecar waits, its kit version is not in the block yet, so a merge from the older base would offer it twice.
function bothChanged(job: BlocksJob, block: KitBlock, base: string, found: FoundBlock): Decision {
  const { id, body, kitHash } = block;
  const mergeWith = (baseText: string): MergeOutcome =>
    mergeBlockBody({ base: baseText, yours: found.body, kit: body, eol: found.eol }, job.brand);
  const step = mergeStep(block.pending === undefined ? job.merge : undefined, base, found.body, mergeWith);
  if (step.op === 'sidecar') {
    return { id, op: 'sidecar', reason: step.reason, entry: entryOf(base, kitHash), body };
  }
  return { id, op: step.op, reason: step.reason, entry: { base: kitHash }, merged: step };
}

function presentBlock(job: BlocksJob, block: KitBlock, found: FoundBlock): Decision {
  const { id, body, kitHash, base } = block;
  const current = contentHash(found.body);
  if (current === kitHash) {
    const kept = base === kitHash && block.pending === undefined;
    const reason = kept ? 'unchanged' : 'already holds the kit version, which is recorded as its base';
    return { id, op: kept ? 'skip' : 'adopt', reason, entry: { base: kitHash } };
  }
  if (base !== null && current === base) {
    const reason = 'unchanged since the kit wrote it, so it gets the new kit version';
    return { id, op: 'replaceBlock', reason, entry: { base: kitHash }, body };
  }
  if (base === kitHash) {
    const reason = 'the user changed it and the kit has nothing new';
    return { id, op: 'skip', reason, entry: entryOf(base, block.pending) };
  }
  if (base !== null) return bothChanged(job, block, base, found);
  const reason = 'you already have this block';
  return { id, op: 'sidecar', reason, entry: entryOf(base, kitHash), body };
}

function droppedDecision(
  job: BlocksJob,
  id: string,
  current: string | undefined,
  lock: BlockEntry,
): Decision {
  if (!job.ownable(job.path, id)) {
    return { id, op: 'skip', reason: UNOWNABLE, entry: lock };
  }
  if (current === undefined) {
    return { id, op: 'delete', reason: 'the kit no longer writes it, and it is already gone' };
  }
  if (lock.base !== null && current === lock.base) {
    const reason = 'the kit no longer writes it, and it is unchanged since the kit wrote it';
    return { id, op: 'delete', reason, strip: true };
  }
  return {
    id,
    op: 'skip',
    reason: 'the kit no longer writes it, but the user changed it; kept',
    entry: lock,
  };
}

// "The next run finds pending with no sidecar on disk and moves base to pending" (ADR-0014).
function resolvedLock(job: BlocksJob): ReadonlyMap<string, BlockEntry> {
  const lock = job.lock ?? new Map<string, BlockEntry>();
  if (job.sidecar !== undefined) return lock;
  return new Map(
    [...lock].map(([id, entry]) => [id, entry.pending === undefined ? entry : { base: entry.pending }]),
  );
}

function decide(job: BlocksJob, file: BlocksFile): Decision[] {
  const current = blockParts(file);
  const lock = resolvedLock(job);
  const decisions = job.entries.map((entry): Decision => {
    const block = kitBlock(entry, lock.get(entry.blockId ?? ''));
    if (job.isRemoved(block.id)) {
      // Only a lock entry left beside the removal, as a rebuilt lock can hold, still changes the lock.
      const op = lock.has(block.id) ? 'respectRemoval' : 'skip';
      return { id: block.id, op, reason: 'the user deleted it earlier; the kit never adds it back' };
    }
    const found = current.get(block.id);
    if (found === undefined) return missingBlock(block);
    return presentBlock(job, block, { body: found.body, eol: file.eol });
  });
  const kit = new Set(job.entries.map((entry) => entry.blockId));
  for (const [id, entry] of lock) {
    if (kit.has(id)) continue;
    const found = current.get(id);
    decisions.push(droppedDecision(job, id, found && contentHash(found.body), entry));
  }
  return decisions;
}

// A dropped block stays, with the reason, while taking its lines out would change what the user's text imports or
// would put a file it ignores in git status.
function guardedStrips(job: BlocksJob, file: BlocksFile, decisions: readonly Decision[]): Decision[] {
  const strips = new Set(decisions.filter((d) => d.strip === true).map((d) => d.id));
  const change = importChange(job.path, file, strips);
  const parts = blockParts(file);
  const lock = resolvedLock(job);
  const why = (id: string): string | undefined =>
    change ?? ignoringBlock(job.path, parts.get(id)?.body ?? '', job.ignored ?? new Map());
  return decisions.map((decision) => {
    const kept = decision.strip === true ? why(decision.id) : undefined;
    if (kept === undefined) return decision;
    const entry = lock.get(decision.id);
    const reason = `the kit no longer writes it, but ${kept}; kept`;
    return { id: decision.id, op: 'skip', reason, ...(entry === undefined ? {} : { entry }) };
  });
}

// A dropped block goes with the blank line editBlocks put beside it, so a file the kit only added to comes back.
function edited(job: BlocksJob, file: BlocksFile, changes: BlockEdits): string {
  const kept = withoutBlocks(file, changes.remove);
  return editBlocks(kept, { ...changes, remove: new Set() }, job.brand.markerPrefix);
}

function settled(job: BlocksJob, decision: Decision): Decision {
  const moved = `records the kit version that ${sidecarPath(job.path, job.brand)} already holds`;
  const before = job.lock?.get(decision.id);
  const change = { before, after: decision.entry, sidecar: job.sidecar, moved };
  const { kind, reason } = settledOp(decision.op, decision.reason, change);
  return { ...decision, op: kind, reason };
}

function edits(decisions: readonly Decision[], withSidecar: boolean): Required<BlockEdits> {
  const written = (op: OpKind): boolean => op === 'replaceBlock' || (withSidecar && op === 'sidecar');
  return {
    replace: new Map(
      decisions.flatMap((d) => (written(d.op) && d.body !== undefined ? [[d.id, d.body] as const] : [])),
    ),
    merged: new Map(
      decisions.flatMap(({ id, merged }) => (merged?.text === undefined ? [] : [[id, merged.text] as const])),
    ),
    remove: new Set(decisions.filter((d) => d.strip === true).map((d) => d.id)),
    insert: decisions.flatMap((d) =>
      d.op === 'insertBlock' && d.body !== undefined ? [{ id: d.id, body: d.body }] : [],
    ),
  };
}

function changesAny({ replace, merged, remove, insert }: Required<BlockEdits>): boolean {
  return replace.size + merged.size + remove.size + insert.length > 0;
}

/**
 * Whether `text` is the kit's own sidecar of a blocks file: the file as it is now with each pending block holding
 * its pending content. Any other byte, in a block or between blocks, is the user's, and a sidecar that holds one is
 * never rewritten (ADR-0014).
 */
export function uneditedSidecar(
  job: Pick<BlocksJob, 'path' | 'lock' | 'brand'>,
  file: BlocksFile,
  text: string,
): boolean {
  const pending = [...(job.lock ?? [])].filter(([, entry]) => entry.pending !== undefined);
  if (pending.length === 0) return false;
  try {
    const parts = blockParts(parseBlocks(job.path, text, job.brand));
    const replace = new Map<string, string>();
    for (const [id, entry] of pending) {
      const part = parts.get(id);
      if (part === undefined || contentHash(part.body) !== entry.pending) return false;
      replace.set(id, toLf(part.body));
    }
    const kit = editBlocks(file, { replace, remove: new Set(), insert: [] }, job.brand.markerPrefix);
    return toLf(kit) === toLf(text);
  } catch (error) {
    if (error instanceof MergeError) return false;
    throw error;
  }
}

// The lock keeps no hash of the whole sidecar, so once the user edits the file outside its blocks, the kit's own
// sidecar no longer matches and is kept like an edited one, though ADR-0014 would rewrite it (a known gap).
function keptBlocksSidecarReason(sidecar: string, path: string): string {
  return `${sidecar} no longer matches ${path} with the kit blocks swapped in, so the kit cannot tell it from one the user edited and leaves it alone; delete it and run again to get the newest kit version`;
}

function withSidecar(
  job: BlocksJob,
  file: BlocksFile,
  decisions: Decision[],
): { decisions: Decision[]; sidecar?: string } {
  if (!decisions.some((decision) => decision.op === 'sidecar')) return { decisions };
  const text = edited(job, file, edits(decisions, true));
  const action = sidecarAction(job.sidecar, text, (existing) => uneditedSidecar(job, file, existing));
  const sidecar = sidecarPath(job.path, job.brand);
  if (action === 'write') {
    const updated = changesAny(edits(decisions, false));
    const reason = (why: string): string => blocksSidecarReason(why, sidecar, updated);
    return {
      decisions: decisions.map((d) => (d.op === 'sidecar' ? { ...d, reason: reason(d.reason) } : d)),
      sidecar: text,
    };
  }
  return {
    decisions: decisions.map((d) => {
      if (d.op !== 'sidecar') return d;
      const kept =
        action === 'same'
          ? `${sidecar} already holds the kit version`
          : keptBlocksSidecarReason(sidecar, job.path);
      const entry = (action === 'same' ? d.entry : job.lock?.get(d.id)) ?? { base: null };
      return { ...d, op: 'skip', reason: `${d.reason}; ${kept}`, entry };
    }),
  };
}

// A file that held nothing but the blocks taken out goes, since the lock names it no more and no later run could take
// it. One blank line of the user's keeps it, as every other byte outside the blocks stays.
function withoutEmptied(outcome: PathOutcome, path: string, strips: boolean): PathOutcome {
  if (!strips || outcome.content !== '') return outcome;
  const reason = 'the kit took out every block it wrote, and nothing else is left in it, so it goes';
  return { ...outcome, ops: [...outcome.ops, { kind: 'delete', path, reason }], content: null };
}

function outcome(job: BlocksJob, file: BlocksFile, decided: Decision[]): PathOutcome {
  const { decisions: offered, sidecar } = withSidecar(job, file, decided);
  const decisions = offered.map((decision) => settled(job, decision));
  const changes = edits(decisions, false);
  const content = changesAny(changes) ? edited(job, file, changes) : undefined;
  const ops: PlanOp[] = decisions.map(({ op, id, reason }) => ({
    kind: op,
    path: job.path,
    entry: id,
    reason,
  }));
  const blocks = new Map(decisions.flatMap((d) => (d.entry === undefined ? [] : [[d.id, d.entry] as const])));
  const removed: Removal[] = decisions
    .filter((d) => d.removal === true)
    .map((d) => ({ path: job.path, blockId: d.id }));
  const planned = {
    ops,
    removed,
    blocks,
    ...(content === undefined ? {} : { content }),
    ...(sidecar === undefined ? {} : { sidecar }),
    ...blocksReject(job, content, decisions),
  };
  return withoutEmptied(planned, job.path, changes.remove.size > 0);
}

function blocksReject(
  job: BlocksJob,
  content: string | undefined,
  decisions: readonly Decision[],
): { reject?: string } {
  const rejected = new Map(decisions.map(({ id, merged }) => [id, merged?.rejected ?? []]));
  const text = content ?? (job.state?.kind === 'file' ? job.state.content : '');
  return rejectChange(job.merge, rejectedInFile(job.path, text, job.brand, rejected));
}

/**
 * Plans a blocks file (#22, ADR-0014): the kit owns only the regions between its markers, and every byte outside
 * them stays as it is. Blocks are judged one by one against their base: an unchanged block is replaced in place,
 * a block the user changed is kept and the file's one sidecar holds the file with the kit version, and a block
 * the user deleted goes to `removed[]`. A file left empty by the blocks the kit no longer writes goes with them.
 * While git's own conflict waits anywhere in the file, `update` leaves all of it as it is. Broken markers throw
 * MergeError naming the line, before any write.
 */
export function planBlocks(job: BlocksJob): PathOutcome {
  const { state } = job;
  if (state !== undefined && state.kind !== 'file') {
    const what = state.kind === 'symlink' ? 'a symlink' : 'not a regular text file';
    return planUnwritableBlocks(job, resolvedLock(job), what);
  }
  const file = state === undefined ? emptyBlocks(job.path) : parseBlocks(job.path, state.content, job.brand);
  return conflictedBlocks(job) ?? outcome(job, file, guardedStrips(job, file, decide(job, file)));
}
