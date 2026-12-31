import { markerStyle } from '../markers.js';
import type { PathState } from '../plan-types.js';
import type { CannotMergeReason, MergeOutcome } from './merge-text.js';
import {
  type MergedText,
  placedConflicts,
  type PlacedConflict,
  textWithMarkers,
  textWithYours,
} from './merged-text.js';
import { rejectPath } from './reject-text.js';

/** How `update --conflict` leaves a conflict: between markers in the file, or in a `.rej` file beside it. */
export const CONFLICT_STYLES = ['markers', 'rej'] as const;

/** One of {@link CONFLICT_STYLES}. */
export type ConflictStyle = (typeof CONFLICT_STYLES)[number];

/** What a plan merges with; a plan without it, such as init's, never merges and offers sidecars. */
export interface MergeContext {
  /** The text of each base copy that is there and hashes to its name, by hash. */
  readonly bases: ReadonlyMap<string, string>;
  readonly conflicts: ConflictStyle;
}

/** What one path is merged with: the plan's context, the running kit, and what is at the path's `.rej` file. */
export interface PathMerge extends MergeContext {
  readonly path: string;
  readonly kitVersion: string;
  readonly reject: PathState | undefined;
}

/** A merge that takes: the file or block then holds every kit change, but for the conflicts it reports. */
export interface MergeTaken {
  readonly op: 'merge' | 'adopt' | 'conflict';
  readonly reason: string;
  /** The text to write, with the user's line endings; absent when it is what is there. */
  readonly text?: string;
  /** The conflicts that go to the `.rej` file; empty when they are marked in the text. */
  readonly rejected: readonly PlacedConflict[];
}

/** What a merge does to a file or block: takes it, or offers the kit version in a sidecar. */
export type MergeStep = MergeTaken | { readonly op: 'sidecar'; readonly reason: string };

/** Why the kit version of something the user changed goes to a sidecar where no merge is tried. */
export const USER_CHANGED = 'the user changed it';

const CANNOT: Readonly<Record<CannotMergeReason | 'conflict-markers', string>> = {
  'mixed-line-endings': 'it mixes line endings, which a merge would change',
  frontmatter: 'the kit changed its frontmatter too, which is never merged line by line',
  'block-markers': 'a block marker in it would break the file once merged',
  'too-complex': 'it repeats too many lines to compare',
  'conflict-markers':
    'the kit changed the same lines, and a line that reads as a conflict marker is there already',
};

function sidecar(why: string): MergeStep {
  return { op: 'sidecar', reason: `${USER_CHANGED}, and ${why}` };
}

function clashes(count: number): string {
  const places = count === 1 ? 'one place' : `${String(count)} places`;
  return `the user and the kit changed the same lines in ${places}`;
}

// git reads a marker line in an ignore file as a pattern, so a conflict there never goes into the file.
function markedStep(merge: PathMerge, merged: MergedText): MergeStep {
  if (markerStyle(merge.path) !== 'html') {
    return sidecar('the kit changed the same lines, where git would read conflict markers as patterns');
  }
  const marked = textWithMarkers(merged, merge.kitVersion);
  if (marked.kind === 'cannot-merge') return sidecar(CANNOT[marked.reason]);
  const reason = `${clashes(placedConflicts(merged).length)}, marked there for the user to resolve`;
  return { op: 'conflict', reason, text: marked.text, rejected: [] };
}

function rejectedStep(merge: PathMerge, yours: string, merged: MergedText): MergeStep {
  const reject = rejectPath(merge.path);
  if (merge.reject !== undefined) {
    return sidecar(`the kit changed the same lines, while ${reject} is there already`);
  }
  const rejected = placedConflicts(merged);
  const text = textWithYours(merged);
  const reason = `${clashes(rejected.length)}, where the user's stay and the kit's go to ${reject}`;
  return { op: 'conflict', reason, rejected, ...(text === yours ? {} : { text }) };
}

/**
 * Decides what to do with a file or block that the user and the kit both changed (ADR-0014): the merge of both
 * against the base copy that `base` names, or a sidecar where there is no such copy or the texts cannot be merged.
 */
export function mergeStep(
  merge: PathMerge | undefined,
  base: string,
  yours: string,
  mergeWith: (baseText: string) => MergeOutcome,
): MergeStep {
  if (merge === undefined) return { op: 'sidecar', reason: USER_CHANGED };
  const baseText = merge.bases.get(base);
  if (baseText === undefined) return sidecar('the base copy a merge needs is missing or damaged');
  const outcome = mergeWith(baseText);
  if (outcome.kind === 'cannot-merge') return sidecar(CANNOT[outcome.reason]);
  if (outcome.kind === 'conflict') {
    const { merged } = outcome;
    return merge.conflicts === 'markers' ? markedStep(merge, merged) : rejectedStep(merge, yours, merged);
  }
  if (outcome.text === yours) {
    const reason = 'already holds every change of the kit version, which is recorded as its base';
    return { op: 'adopt', reason, rejected: [] };
  }
  const reason = 'the user and the kit both changed it, and the merge keeps both changes';
  return { op: 'merge', reason, text: outcome.text, rejected: [] };
}
