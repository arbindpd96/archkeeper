import type { Node } from 'jsonc-parser';
import { shownPath } from '../inspect/shown.js';

/** The most characters of a token file the kit reads; a file of thousands of tokens stays far below it. */
export const MAX_TOKEN_TEXT = 4_000_000;
/** The most steps one file may take: a few lines of groups that extend each other can stand for millions of tokens. */
export const MAX_STEPS = 500_000;
/** The most values or groups that lead on to each other, far more than a design system chains. */
export const MAX_CHAIN = 100;
/** The problem of a chain of references without an end, or past {@link MAX_CHAIN}. */
export const CIRCLE = 'refers to itself, directly or through others, or through too long a chain';

/** Why one token or group is not understood, in the kit's words, and the node that shows it. */
export class Misread extends Error {
  override readonly name = 'Misread';
  readonly node: Node;
  /** Whether references lead in a circle, or on for more than {@link MAX_CHAIN}, which every token on the way shares. */
  readonly circular: boolean;

  constructor(node: Node, problem: string, circular = false) {
    super(problem);
    this.node = node;
    this.circular = circular;
  }
}

/** Stops the reading of a whole file that stands for more than the kit works through. */
export class TooMuch extends Error {
  override readonly name = 'TooMuch';
}

/** The key a value stands under, a list's own key for its items. */
function keyOf({ parent }: Node): string {
  if (parent === undefined) return '';
  return parent.type === 'property' ? String(parent.children?.[0]?.value) : keyOf(parent);
}

/** The refusal of a value that is not what its place needs. */
export function mustBe(node: Node, needed: string): Misread {
  const key = keyOf(node);
  return new Misread(node, `needs ${needed} in ${key === '$value' ? key : shownPath(key)}`);
}
