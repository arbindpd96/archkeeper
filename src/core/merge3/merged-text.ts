import { BYTE_ORDER_MARK } from '../text.js';
import { type Conflict, conflictLines, isConflictMarker } from './conflict-text.js';

/** A run of lines that merged, or a conflict. */
export type MergeRegion =
  { readonly kind: 'lines'; readonly lines: readonly string[] } | ({ readonly kind: 'conflict' } & Conflict);

/** A merged text before it is written: its regions in order, and how the user's file spells its lines. */
export interface MergedText {
  readonly regions: readonly MergeRegion[];
  readonly bom: boolean;
  readonly eol: '\n' | '\r\n';
  /** Whether the last line ends with a line ending. */
  readonly ended: boolean;
}

/** A text with its conflicts written into it, or why they cannot be: a line already there reads as a marker. */
export type MarkedText =
  | { readonly kind: 'marked'; readonly text: string }
  | { readonly kind: 'cannot-merge'; readonly reason: 'conflict-markers' };

function textOf({ bom, eol }: MergedText, lines: readonly string[], ended: boolean): string {
  return (bom ? BYTE_ORDER_MARK : '') + lines.join(eol) + (lines.length > 0 && ended ? eol : '');
}

function holdsMarker(region: MergeRegion): boolean {
  if (region.kind === 'lines') return region.lines.some(isConflictMarker);
  return [region.yours, region.base, region.kit].some((lines) => lines.some(isConflictMarker));
}

/** Writes each conflict between markers, with the base inline. */
export function textWithMarkers(merged: MergedText, kitVersion: string): MarkedText {
  const { regions } = merged;
  if (regions.some(holdsMarker)) return { kind: 'cannot-merge', reason: 'conflict-markers' };
  const lines = regions.flatMap((region) =>
    region.kind === 'lines' ? region.lines : conflictLines(region, kitVersion),
  );
  const closesWithMarker = regions.at(-1)?.kind === 'conflict';
  return { kind: 'marked', text: textOf(merged, lines, merged.ended || closesWithMarker) };
}

/** A conflict, and the line from 1 that the user's side of it starts on in {@link textWithYours}. */
export interface PlacedConflict {
  readonly line: number;
  readonly conflict: Conflict;
}

/** Each conflict of a merged text, in order, with its line where the user's side is written. */
export function placedConflicts({ regions }: MergedText): PlacedConflict[] {
  let line = 1;
  return regions.flatMap((region) => {
    const start = line;
    line += (region.kind === 'lines' ? region.lines : region.yours).length;
    return region.kind === 'lines' ? [] : [{ line: start, conflict: region }];
  });
}

/** Writes the user's side of each conflict and no marker, for a caller that reports the kit's side elsewhere. */
export function textWithYours(merged: MergedText): string {
  const lines = merged.regions.flatMap((region) => (region.kind === 'lines' ? region.lines : region.yours));
  return textOf(merged, lines, merged.ended);
}
