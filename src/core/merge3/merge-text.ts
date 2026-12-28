import { diff3Merge } from 'node-diff3';
import { type MarkerBrand, markerIn } from '../markers.js';
import { asLfText, BYTE_ORDER_MARK, toLf } from '../text.js';
import { countWrittenConflicts } from './conflict-text.js';
import { type MergedText, type MergeRegion, textWithYours } from './merged-text.js';

/** The three versions of one owned Markdown file or block body, and the line ending of the file. */
export interface MergeInput {
  /** The content the kit last wrote, from its base blob. */
  readonly base: string;
  /** The content on disk, with the user's changes. */
  readonly yours: string;
  /** The content the running kit renders. */
  readonly kit: string;
  /** The line ending of the file, used only where `yours` holds none of its own. */
  readonly eol?: '\n' | '\r\n';
}

/**
 * Why a text cannot be merged, so the kit version belongs in a sidecar instead:
 * - `mixed-line-endings`: writing the result would change line endings the user has.
 * - `frontmatter`: both sides changed the YAML frontmatter, which a line merge could break or give a key twice.
 * - `block-markers`: a block body holds a managed-block marker, which would break the file's blocks.
 * - `too-complex`: comparing so many repeated lines would take too long or too much memory.
 */
export type CannotMergeReason = 'mixed-line-endings' | 'frontmatter' | 'block-markers' | 'too-complex';

type MergeResult =
  | { readonly kind: 'clean'; readonly text: string }
  | { readonly kind: 'conflict'; readonly merged: MergedText }
  | { readonly kind: 'cannot-merge'; readonly reason: CannotMergeReason };

/**
 * What a 3-way merge came to. A clean text, like a conflict once written, keeps the byte-order mark and the line
 * endings of `yours`. `unresolved` is true when `yours` still holds a written conflict, from an earlier update or
 * from git, that the kit did not put there: the file needs the user even where this merge is clean.
 */
export type MergeOutcome = MergeResult & { readonly unresolved: boolean };

interface Lines {
  readonly frontmatter: readonly string[];
  readonly body: readonly string[];
  /** Whether the last line ends with a line feed; true for an empty text. */
  readonly ended: boolean;
}

// The diff compares equal lines pair by pair: this many take about 0.1 s, while 100,000 lines of three repeating
// words would hold billions and run out of memory. A 2,000-line file with 600 blank lines holds 360,000.
const MAX_EQUAL_PAIRS = 5_000_000;
const STRAY_RETURN = /\r(?!\n)/;
const BARE_FEED = /(?<!\r)\n/;
const FRONTMATTER_FENCE = /^---[ \t]*$/;

function cannot(reason: CannotMergeReason): MergeResult {
  return { kind: 'cannot-merge', reason };
}

function linesIn(lf: string): string[] {
  return lf === '' ? [] : (lf.endsWith('\n') ? lf.slice(0, -1) : lf).split('\n');
}

function frontmatterLength(lines: readonly string[]): number {
  if (!FRONTMATTER_FENCE.test(lines[0] ?? '')) return 0;
  return lines.findIndex((line, index) => index > 0 && FRONTMATTER_FENCE.test(line)) + 1;
}

function linesOf(lf: string, hasFrontmatter: boolean): Lines {
  const lines = linesIn(lf);
  const start = hasFrontmatter ? frontmatterLength(lines) : 0;
  return {
    frontmatter: lines.slice(0, start),
    body: lines.slice(start),
    ended: lf === '' || lf.endsWith('\n'),
  };
}

function mixesLineEndings(text: string): boolean {
  return STRAY_RETURN.test(text) || (text.includes('\r\n') && BARE_FEED.test(text));
}

function eolOf({ yours, eol = '\n' }: MergeInput): '\n' | '\r\n' {
  if (yours.includes('\r\n')) return '\r\n';
  return yours.includes('\n') ? '\n' : eol;
}

function withoutBom(text: string): string {
  return text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text;
}

// The diff skips the common start, so only equal lines after it cost anything.
function equalPairs(from: readonly string[], to: readonly string[]): number {
  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) start += 1;
  const counts = new Map<string, number>();
  for (const line of to.slice(start)) counts.set(line, (counts.get(line) ?? 0) + 1);
  return from.slice(start).reduce((pairs, line) => pairs + (counts.get(line) ?? 0), 0);
}

function sameLines(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((line, index) => line === right[index]);
}

// Taken whole from the side that changed it, so no marker and no half of an edit lands inside the YAML.
function mergedFrontmatter(base: Lines, yours: Lines, kit: Lines): readonly string[] | undefined {
  if (sameLines(yours.frontmatter, base.frontmatter)) return kit.frontmatter;
  const kitHasNoOther =
    sameLines(kit.frontmatter, base.frontmatter) || sameLines(kit.frontmatter, yours.frontmatter);
  return kitHasNoOther ? yours.frontmatter : undefined;
}

function mergeLines(
  base: Lines,
  yours: Lines,
  kit: Lines,
  spelling: Pick<MergedText, 'bom' | 'eol'>,
): MergeResult {
  const frontmatter = mergedFrontmatter(base, yours, kit);
  if (frontmatter === undefined) return cannot('frontmatter');
  const pairs = Math.max(equalPairs(base.body, yours.body), equalPairs(base.body, kit.body));
  if (pairs > MAX_EQUAL_PAIRS) return cannot('too-complex');
  const body = diff3Merge(yours.body, base.body, kit.body).map(({ ok, conflict }): MergeRegion =>
    conflict === undefined
      ? { kind: 'lines', lines: ok }
      : { kind: 'conflict', yours: conflict.a, base: conflict.o, kit: conflict.b },
  );
  const merged: MergedText = {
    ...spelling,
    regions: frontmatter.length === 0 ? body : [{ kind: 'lines', lines: frontmatter }, ...body],
    ended: yours.ended === base.ended ? kit.ended : yours.ended,
  };
  if (body.some((region) => region.kind === 'conflict')) return { kind: 'conflict', merged };
  return { kind: 'clean', text: textWithYours(merged) };
}

const lfText = (text: string): string => toLf(withoutBom(text));

// The kit's own text may show a conflict as an example, so only those beyond the base's count.
function holdsUnresolved(input: MergeInput): boolean {
  const yours = lfText(input.yours);
  if (yours === lfText(input.kit)) return false;
  return countWrittenConflicts(linesIn(yours)) > countWrittenConflicts(linesIn(lfText(input.base)));
}

function merge(input: MergeInput, hasFrontmatter: boolean): MergeResult {
  const base = lfText(input.base);
  const yours = lfText(input.yours);
  const kit = lfText(input.kit);
  if (base === kit || yours === kit) return { kind: 'clean', text: input.yours };
  if (mixesLineEndings(input.yours)) return cannot('mixed-line-endings');
  const spelling = { bom: input.yours.startsWith(BYTE_ORDER_MARK), eol: eolOf(input) };
  const kitLines = linesOf(kit, hasFrontmatter);
  if (yours === base) {
    const regions: MergeRegion[] = [{ kind: 'lines', lines: linesIn(kit) }];
    return { kind: 'clean', text: textWithYours({ ...spelling, regions, ended: kitLines.ended }) };
  }
  return mergeLines(linesOf(base, hasFrontmatter), linesOf(yours, hasFrontmatter), kitLines, spelling);
}

/**
 * Merges what the user and the kit each changed in an owned Markdown file since the kit last wrote it. Every line
 * the user wrote is in the result, on its own or inside a conflict; where that cannot be promised, nothing is
 * merged and the reason says why. YAML frontmatter comes whole from the side that changed it.
 */
export function mergeOwnedText(input: MergeInput): MergeOutcome {
  return { ...merge(input, true), unresolved: holdsUnresolved(input) };
}

function withLastLineEnded(text: string, eol: string): string {
  return text === '' || text.endsWith('\n') ? text : text + eol;
}

/**
 * Merges the lines between a managed block's markers as {@link mergeOwnedText} does a file, where `---` opens no
 * frontmatter. A side that holds a marker of the brand is not merged, since it could open or close a block. The
 * result always ends its last line, so the block's end marker keeps a line of its own.
 */
export function mergeBlockBody(input: MergeInput, brand: MarkerBrand): MergeOutcome {
  const unresolved = holdsUnresolved(input);
  const sides = [input.base, input.yours, input.kit];
  if (sides.some((side) => markerIn(side, brand) !== undefined)) {
    return { ...cannot('block-markers'), unresolved };
  }
  const ended = {
    ...input,
    base: asLfText(input.base),
    yours: withLastLineEnded(input.yours, eolOf(input)),
    kit: asLfText(input.kit),
  };
  return { ...merge(ended, false), unresolved };
}
