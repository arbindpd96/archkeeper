import { editBlocks, type NewBlock } from './blocks-edit.js';
import { blockParts, type BlocksFile, emptyBlocks, parseBlocks } from './blocks-file.js';
import type { BlocksJob } from './blocks-job.js';
import { MergeError } from './errors.js';
import { contentHash } from './hash.js';
import { toLf } from './text.js';

type Judged = Pick<BlocksJob, 'path' | 'lock' | 'brand'>;

/** The sidecar of a blocks path the kit never writes through: the given blocks and nothing else. */
export function blocksAlone(job: Judged, blocks: readonly NewBlock[]): string {
  const edits = { replace: new Map<string, string>(), remove: new Set<string>(), insert: blocks };
  return editBlocks(emptyBlocks(job.path), edits, job.brand.markerPrefix);
}

/**
 * Whether `text` is the kit's own sidecar: the file as it is now, with each pending block at its pending version.
 * Any other byte is the user's, and a sidecar that holds one is never rewritten (ADR-0014).
 */
export function uneditedSidecar(job: Judged, file: BlocksFile, text: string): boolean {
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

/**
 * {@link uneditedSidecar} for a path the kit never writes through, whose sidecar is {@link blocksAlone}.
 * Each block must hold the base or the pending version of the lock.
 */
export function unwritableKitSidecar(job: Judged, text: string): boolean {
  try {
    const parts = [...blockParts(parseBlocks(job.path, text, job.brand)).values()];
    const known = parts.every((part) => {
      const entry = job.lock?.get(part.id);
      const hash = contentHash(part.body);
      return entry !== undefined && (hash === entry.base || hash === entry.pending);
    });
    const layout = blocksAlone(
      job,
      parts.map((part) => ({ id: part.id, body: toLf(part.body) })),
    );
    return known && toLf(layout) === toLf(text);
  } catch (error) {
    if (error instanceof MergeError) return false;
    throw error;
  }
}
