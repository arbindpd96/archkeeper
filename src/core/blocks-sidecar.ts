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
 * Whether `text` is the kit's own sidecar of a blocks file: the file as it is now with each pending block holding
 * its pending content. Any other byte, in a block or between blocks, is the user's, and a sidecar that holds one is
 * never rewritten (ADR-0014).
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
 * Whether `text` is the kit's own sidecar of a blocks path it never writes through: only kit blocks, laid out as
 * {@link blocksAlone} writes them, each with content the lock records as its base or pending. Any other byte
 * in it is the user's, and such a sidecar is never rewritten or deleted (ADR-0014).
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
