import { type Node, visit } from 'jsonc-parser';

/** How the kit reads a co-owned JSON file: comments and trailing commas allowed, an empty text refused. */
export const LENIENT = { allowTrailingComma: true, disallowComments: false, allowEmptyContent: false };

/** A span of a text, from its first offset to the one after its last. */
export type Range = readonly [from: number, to: number];

function commentRanges(text: string): Range[] {
  const comments: Range[] = [];
  const onComment = (offset: number, length: number): void => {
    comments.push([offset, offset + length]);
  };
  visit(text, { onComment }, LENIENT);
  return comments;
}

/** A document's comments, as ranges and indexed by where each starts and ends, so a step over one is a lookup. */
export interface Comments {
  readonly ranges: readonly Range[];
  readonly ends: ReadonlyMap<number, number>;
  readonly starts: ReadonlyMap<number, number>;
}

/** The comments of a JSON text, indexed by where each starts and ends. */
export function commentsOf(text: string): Comments {
  const ranges = commentRanges(text);
  return {
    ranges,
    ends: new Map(ranges.map(([from, to]) => [from, to])),
    starts: new Map(ranges.map(([from, to]) => [to, from])),
  };
}

/** Whether a comment starts inside the range. */
export function holdsComment(comments: Comments, [from, to]: Range): boolean {
  return comments.ranges.some(([start]) => start >= from && start < to);
}

/**
 * Whether the entry at `node`, an object's value or a list's item, holds a comment: jsonc-parser `modify` replaces
 * the whole entry when it sets a new value, so writing over it would delete that comment, a user byte (#41).
 */
export function holdsCommentAt(text: string, node: Node): boolean {
  return holdsComment(commentsOf(text), [node.offset, node.offset + node.length]);
}
