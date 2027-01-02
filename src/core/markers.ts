import type { Brand } from './brand.js';
import { KEBAB_CASE } from './paths.js';

/** How a managed-block marker is written: an HTML comment in Markdown, a `#` comment anywhere else. */
export type MarkerStyle = 'html' | 'hash';

/** Which end of a managed block a marker line opens or closes. */
export type MarkerEdge = 'begin' | 'end';

/** What the markers of a brand take from it: their prefix. */
export type MarkerBrand = Pick<Brand, 'markerPrefix'>;

const MARKDOWN = /\.(?:md|mdx|markdown)$/i;

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/**
 * Matches `<prefix>:begin` or `<prefix>:end` anywhere in a text, in any case.
 * Render and the block parser have to share it: render refuses what it matches, so no value can open or close a block.
 */
export function markerPattern(brand: MarkerBrand): RegExp {
  return new RegExp(`${escaped(brand.markerPrefix)}:(?:begin|end)`, 'iu');
}

/** The marker found in `text`, written in lower case, such as `<prefix>:end`, or undefined when it has none. */
export function markerIn(text: string, brand: MarkerBrand): string | undefined {
  return markerPattern(brand).exec(text)?.[0].toLowerCase();
}

/** The marker style of a blocks file: HTML comments for Markdown, which Claude Code strips from context. */
export function markerStyle(path: string): MarkerStyle {
  return MARKDOWN.test(path) ? 'html' : 'hash';
}

/** One marker line, such as `<!-- <prefix>:begin imports -->` or `# <prefix>:end base`. */
export function markerLine(style: MarkerStyle, prefix: string, edge: MarkerEdge, id: string): string {
  const marker = `${prefix}:${edge} ${id}`;
  return style === 'html' ? `<!-- ${marker} -->` : `# ${marker}`;
}

/** A well-formed marker line, read back. */
export interface Marker {
  readonly edge: MarkerEdge;
  readonly id: string;
}

/**
 * Reads a line that {@link markerPattern} matched, or returns undefined when it is not exactly one marker.
 * A marker takes the whole line, in lower case, with one space between its parts.
 */
export function parseMarker(line: string, style: MarkerStyle, brand: MarkerBrand): Marker | undefined {
  const body = `${escaped(brand.markerPrefix)}:(begin|end) (${KEBAB_CASE})`;
  const form = style === 'html' ? `<!-- ${body} -->` : `# ${body}`;
  const match = new RegExp(`^${form}[ \\t]*$`).exec(line);
  if (match === null) return undefined;
  const [, edge = '', id = ''] = match;
  return { edge: edge === 'begin' ? 'begin' : 'end', id };
}
