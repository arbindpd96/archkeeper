import { type BlocksFile, parseBlocks } from '../blocks-file.js';
import { BRAND } from '../brand.js';
import { MergeError } from '../errors.js';
import { contentHash } from '../hash.js';
import type { Lock } from '../lock.js';
import { toLf } from '../text.js';
import type { CheckContext, Draft } from './check-context.js';
import { shown } from './fix-text.js';
import { UNSAFE } from './score.js';

/** The command that a fix for the kit's own text names. */
export const UPDATE = `npx ${BRAND.npmName} update`;

/** A kit block in a memory file, with its marker lines. */
export interface KitBlock {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly hash: string;
  /** The text between its markers. */
  readonly body: string;
}

function partsOf(file: string, text: string): BlocksFile['parts'] {
  try {
    return parseBlocks(file, text, BRAND).parts;
  } catch (error) {
    if (error instanceof MergeError) return [];
    throw error;
  }
}

/** The kit's blocks in a memory file; none where its markers do not pair up. */
export function kitBlocks(file: string, text: string): KitBlock[] {
  let next = 1;
  return partsOf(file, text).flatMap((part): KitBlock[] => {
    const from = next;
    const own = part.kind === 'text' ? part.text : part.begin + part.body + part.end;
    next += toLf(own).split('\n').length - 1;
    if (part.kind === 'text') return [];
    return [
      { id: part.id, from, to: Math.max(from, next - 1), hash: contentHash(part.body), body: part.body },
    ];
  });
}

/** The kit block that holds a line of a memory file. */
export function kitBlockAt({ blocks }: CheckContext, file: string, line: number): KitBlock | undefined {
  return blocks(file).find(({ from, to }) => from <= line && line <= to);
}

/** Whether the user changed the kit's text around a finding, or undefined where the lock does not say. */
function isEdited(
  { graph }: CheckContext,
  file: string,
  block: KitBlock | undefined,
  lock?: Lock,
): boolean | undefined {
  const base =
    block === undefined ? lock?.files.get(file)?.base : lock?.blocks.get(file)?.get(block.id)?.base;
  if (typeof base !== 'string') return undefined;
  return (block?.hash ?? contentHash(graph.file(file).text)) !== base;
}

// The advice on an unsafe text always stays, since the user may have added it to the kit's.
function kitFix({ id, fix }: Draft, edited: boolean | undefined, restore: string): string {
  const own = fix.replace(/\.$/, '');
  if (edited === true) return `${own}; or, for the kit's own text, ${restore}.`;
  const changed = edited === false ? '' : `; if you changed it, which update keeps, ${restore}`;
  const start = UNSAFE.has(id) ? `${own}; for the kit's own text, also` : 'the kit wrote this text:';
  return `${start} run ${UPDATE}, which writes the current one${changed}.`;
}

/**
 * A finding with the fix that fits text the kit wrote (#42, rule 5): `update` replaces what the user left alone, and
 * `--restore` only puts back what is gone.
 */
export function withKitFix(context: CheckContext, draft: Draft, lock?: Lock): Draft {
  const { file, line } = draft;
  if (line === null || file.endsWith('.json')) return draft;
  const block = kitBlockAt(context, file, line);
  if (block === undefined && lock?.files.get(file)?.strategy !== 'owned') return draft;
  const what = block === undefined ? 'this file' : `the block "${block.id}", markers included,`;
  const restore = `delete ${what} and run ${UPDATE} --restore ${shown(file)}`;
  return { ...draft, fix: kitFix(draft, isEdited(context, file, block, lock), restore) };
}
