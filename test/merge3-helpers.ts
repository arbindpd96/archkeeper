import { type CannotMergeReason, type MergeOutcome } from '../src/core/merge3/merge-text.js';
import { textWithMarkers } from '../src/core/merge3/merged-text.js';

export const KIT_VERSION = '0.2.0';

/** A merge outcome as `update` would write it, with conflicts between markers. */
export type Written =
  | { readonly kind: 'clean'; readonly text: string }
  | { readonly kind: 'conflict'; readonly text: string; readonly conflicts: number }
  | { readonly kind: 'cannot-merge'; readonly reason: CannotMergeReason | 'conflict-markers' };

export function written(outcome: MergeOutcome): Written {
  if (outcome.kind === 'clean') return { kind: 'clean', text: outcome.text };
  if (outcome.kind === 'cannot-merge') return { kind: 'cannot-merge', reason: outcome.reason };
  const marked = textWithMarkers(outcome.merged, KIT_VERSION);
  if (marked.kind === 'cannot-merge') return marked;
  const conflicts = outcome.merged.regions.filter((region) => region.kind === 'conflict').length;
  return { kind: 'conflict', text: marked.text, conflicts };
}

export function writtenText(outcome: MergeOutcome): string {
  const result = written(outcome);
  if (result.kind === 'cannot-merge') throw new Error(`not merged: ${result.reason}`);
  return result.text;
}
