import { diff3Merge } from 'node-diff3';
import { type MarkerBrand, markerIn } from '../markers.js';
import { asLfText, BYTE_ORDER_MARK, toLf } from '../text.js';
import { conflictLines, isConflictMarker } from './conflict-text.js';

/** The three versions of one owned Markdown file or block body, and what the result needs to know about them. */
export interface MergeInput {
  /** The content the kit last wrote, from its base blob. */
  readonly base: string;
  /** The content on disk, with the user's changes. */
  readonly yours: string;
  /** The content the running kit renders. */
  readonly kit: string;
  /** The running kit's version, which labels its side of a conflict. */
  readonly kitVersion: string;
  /** The line ending of the file, used only where `yours` holds none of its own. */
  readonly eol?: '\n' | '\r\n';
}

/**
 * Why a text cannot be merged, so the kit version belongs in a sidecar instead:
 * - `mixed-line-endings`: writing the result would change line endings the user has.
 * - `conflict-markers`: the sides conflict, and one already holds a line that reads as a conflict marker.
 * - `block-markers`: a block body holds a managed-block marker, which would break the file's blocks.
 * - `too-complex`: comparing so many repeated lines would take too long or too much memory.
 */
export type CannotMergeReason = 'mixed-line-endings' | 'conflict-markers' | 'block-markers' | 'too-complex';

/** What a 3-way merge came to; `text` keeps the byte-order mark and the line endings of `yours`. */
export type MergeOutcome =
  | { readonly kind: 'clean'; readonly text: string }
  | { readonly kind: 'conflict'; readonly text: string; readonly conflicts: number }
  | { readonly kind: 'cannot-merge'; readonly reason: CannotMergeReason };

interface Lines {
  readonly lines: readonly string[];
  /** Whether the last line ends with a line feed; true for an empty text. */
  readonly ended: boolean;
}

// The diff compares equal lines pair by pair: this many take about 0.1 s, while 100,000 lines of three repeating
// words would hold billions and run out of memory. A 2,000-line file with 600 blank lines holds 360,000.
const MAX_EQUAL_PAIRS = 5_000_000;
const STRAY_RETURN = /\r(?!\n)/;
const BARE_FEED = /(?<!\r)\n/;

function cannot(reason: CannotMergeReason): MergeOutcome {
  return { kind: 'cannot-merge', reason };
}

function linesOf(lf: string): Lines {
  if (lf === '') return { lines: [], ended: true };
  const ended = lf.endsWith('\n');
  return { lines: (ended ? lf.slice(0, -1) : lf).split('\n'), ended };
}

function mixesLineEndings(text: string): boolean {
  return STRAY_RETURN.test(text) || (text.includes('\r\n') && BARE_FEED.test(text));
}

// The diff skips the common start, so only equal lines after it cost anything.
function equalPairs(from: readonly string[], to: readonly string[]): number {
  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) start += 1;
  const counts = new Map<string, number>();
  for (const line of to.slice(start)) counts.set(line, (counts.get(line) ?? 0) + 1);
  return from.slice(start).reduce((pairs, line) => pairs + (counts.get(line) ?? 0), 0);
}

function mergeLines(base: Lines, yours: Lines, kit: Lines, kitVersion: string): MergeOutcome {
  const pairs = Math.max(equalPairs(base.lines, yours.lines), equalPairs(base.lines, kit.lines));
  if (pairs > MAX_EQUAL_PAIRS) return cannot('too-complex');
  const regions = diff3Merge(yours.lines, base.lines, kit.lines);
  const conflicts = regions.filter((region) => region.conflict !== undefined).length;
  if (conflicts > 0 && [yours, base, kit].some((side) => side.lines.some(isConflictMarker))) {
    return cannot('conflict-markers');
  }
  const merged = regions.flatMap(({ ok, conflict }) =>
    conflict === undefined
      ? ok
      : conflictLines({ yours: conflict.a, base: conflict.o, kit: conflict.b }, kitVersion),
  );
  const ended = yours.ended === base.ended ? kit.ended : yours.ended;
  const closesWithMarker = regions.at(-1)?.conflict !== undefined;
  const text = merged.join('\n') + (merged.length > 0 && (ended || closesWithMarker) ? '\n' : '');
  return conflicts === 0 ? { kind: 'clean', text } : { kind: 'conflict', text, conflicts };
}

function mergeLf(base: string, yours: string, kit: string, kitVersion: string): MergeOutcome {
  if (yours === base) return { kind: 'clean', text: kit };
  return mergeLines(linesOf(base), linesOf(yours), linesOf(kit), kitVersion);
}

/**
 * Merges what the user and the kit each changed in an owned Markdown file since the kit last wrote it. Every line
 * the user wrote is in the result, on its own or inside a conflict; where that cannot be promised, nothing is
 * merged and the reason says why.
 */
export function mergeOwnedText(input: MergeInput): MergeOutcome {
  const base = toLf(input.base);
  const kit = toLf(input.kit);
  const bom = input.yours.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  const yours = input.yours.slice(bom.length);
  const yoursLf = toLf(yours);
  if (base === kit || yoursLf === kit) return { kind: 'clean', text: input.yours };
  if (mixesLineEndings(yours)) return cannot('mixed-line-endings');
  const outcome = mergeLf(base, yoursLf, kit, input.kitVersion);
  if (outcome.kind === 'cannot-merge') return outcome;
  const eol = yours.includes('\n') ? (yours.includes('\r\n') ? '\r\n' : '\n') : (input.eol ?? '\n');
  return { ...outcome, text: bom + outcome.text.replaceAll('\n', eol) };
}

/**
 * {@link mergeOwnedText} for the lines between a managed block's markers. A side that holds a marker of the brand
 * is not merged, since it could open or close a block, and the result always ends its last line, so the block's
 * end marker keeps a line of its own.
 */
export function mergeBlockBody(input: MergeInput, brand: MarkerBrand): MergeOutcome {
  const sides = [input.base, input.yours, input.kit];
  if (sides.some((side) => markerIn(side, brand) !== undefined)) return cannot('block-markers');
  return mergeOwnedText({ ...input, base: asLfText(input.base), kit: asLfText(input.kit) });
}
