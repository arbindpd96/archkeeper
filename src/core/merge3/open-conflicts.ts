import { type BlockPart, blockParts, parseBlocks } from '../blocks-file.js';
import type { Brand } from '../brand.js';
import { MergeError } from '../errors.js';
import type { Lock } from '../lock.js';
import type { Snapshot } from '../plan-types.js';
import type { RenderTree } from '../render-tree.js';
import { gitConflict } from './marked-conflict.js';
import { isKitReject, rejectPath } from './reject-text.js';
import { holdsUnresolvedConflict } from './unresolved.js';

/** The project once a plan is applied, and what tells the kit's own text in it from the user's. */
export interface AfterPlan {
  readonly tree: RenderTree;
  readonly snapshot: Snapshot;
  readonly writes: ReadonlyMap<string, string | null>;
  readonly lock: Lock;
  readonly bases: ReadonlyMap<string, string>;
  readonly brand: Brand;
}

function textAfter({ snapshot, writes }: AfterPlan, path: string): string | undefined {
  const written = writes.get(path);
  if (written !== undefined) return written ?? undefined;
  const state = snapshot.get(path);
  return state?.kind === 'file' ? state.content : undefined;
}

function open(after: AfterPlan, text: string, kit: string, base: string | null | undefined): boolean {
  const baseText = after.bases.get(base ?? '');
  return holdsUnresolvedConflict(text, baseText === undefined ? [kit] : [kit, baseText]);
}

// A `--restore` plans one path, so broken block markers in another file must not stop it: a full update names them.
function partsOf(path: string, text: string, brand: Brand): ReadonlyMap<string, BlockPart> {
  try {
    return blockParts(parseBlocks(path, text, brand));
  } catch (error) {
    if (error instanceof MergeError) return new Map();
    throw error;
  }
}

function holdsOpenConflict(after: AfterPlan, path: string, text: string): boolean {
  const entries = after.tree.get(path) ?? [];
  const strategy = entries[0]?.strategy;
  if (strategy === 'owned') {
    return (
      path.endsWith('.md') && open(after, text, entries[0]?.content ?? '', after.lock.files.get(path)?.base)
    );
  }
  if (strategy !== 'blocks') return false;
  const parts = partsOf(path, text, after.brand);
  return entries.some(({ blockId = '', content }) => {
    const part = parts.get(blockId);
    return (
      part !== undefined && open(after, part.body, content, after.lock.blocks.get(path)?.get(blockId)?.base)
    );
  });
}

// A block the config now leaves out is only in the lock, and its file waits all the same.
function holdsGitConflict({ tree, lock }: AfterPlan, path: string, text: string): boolean {
  const hasBlocks = tree.get(path)?.[0]?.strategy === 'blocks' || lock.blocks.has(path);
  return hasBlocks && gitConflict(text) !== undefined;
}

/**
 * The files that wait for the user once a plan is applied, in the order of the tree: each kit file, or file with a
 * kit block, that holds a written conflict, each file with a kit block where git left one anywhere, and each `.rej`
 * file the kit wrote, from this run or an earlier one.
 */
export function openConflicts(after: AfterPlan): string[] {
  return [...new Set([...after.tree.keys(), ...after.lock.blocks.keys()])].flatMap((path) => {
    const text = textAfter(after, path);
    const reject = rejectPath(path);
    const rejected = textAfter(after, reject);
    const waits =
      text !== undefined && (holdsGitConflict(after, path, text) || holdsOpenConflict(after, path, text));
    return [
      ...(waits ? [path] : []),
      ...(rejected !== undefined && isKitReject(path, rejected) ? [reject] : []),
    ];
  });
}

/**
 * The files that stay with a conflict in a skill or block the tree no longer has, such as one whose module was turned
 * off, which {@link openConflicts} does not list. A file of the user's own that the kit never wrote is none.
 */
export function leftConflicts(after: AfterPlan): string[] {
  const { tree, lock, brand } = after;
  const files = [...lock.files].filter(([path, { strategy, base }]) => {
    const isLeft = !tree.has(path) && strategy === 'owned' && base !== null && path.endsWith('.md');
    return isLeft && open(after, textAfter(after, path) ?? '', '', base);
  });
  const blocks = [...lock.blocks].filter(([path, entries]) => {
    const written = new Set(tree.get(path)?.map(({ blockId }) => blockId));
    const left = [...entries].filter(([id]) => !written.has(id));
    if (left.length === 0) return false;
    const parts = partsOf(path, textAfter(after, path) ?? '', brand);
    return left.some(([id, { base }]) => open(after, parts.get(id)?.body ?? '', '', base));
  });
  return [...files, ...blocks].map(([path]) => path);
}

/** What a plan records of the conflicts that wait: all of {@link openConflicts}, and those among them that git left. */
export function waitingConflicts(after: AfterPlan): { conflicts: string[]; gitConflicts: string[] } {
  const conflicts = openConflicts(after);
  const gitConflicts = conflicts.filter((path) =>
    holdsGitConflict(after, path, textAfter(after, path) ?? ''),
  );
  return { conflicts, gitConflicts };
}
