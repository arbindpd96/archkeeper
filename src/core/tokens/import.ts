import { isDeepStrictEqual } from 'node:util';
import type { Node } from 'jsonc-parser';
import type { Unread } from '../inspect/finding.js';
import { entriesOf, valueAt } from '../inspect/json-nodes.js';
import { readStrictJson } from '../inspect/strict-json.js';
import { asLfText, toLf, withoutBom } from '../text.js';
import { causesOf, without } from './leave-out.js';
import { GroupMerge, type Written } from './merge.js';
import { isGroup, type Names, namesIn, Outline } from './outline.js';
import { type DesignToken, readTokens, type TokenFile } from './read.js';
import { isReserved } from './references.js';
import { edited } from './splice.js';
import { tokenKey } from './values.js';

/** What an import would do to the token file; each path is the names on the way to a token. */
export interface ImportPlan {
  readonly ok: true;
  /** The token file after the import: the very same text when nothing changes. */
  readonly text: string;
  readonly added: readonly Names[];
  /** Tokens, and properties of groups, that hold something else after the import. */
  readonly changed: readonly Names[];
  /** Tokens of the file that the export does not hold, and types of groups that it gives another one; they stay. */
  readonly kept: readonly Names[];
  /** What is a token in one of the two and a group in the other, or holds another token; the file's stays. */
  readonly clashes: readonly Names[];
  /** What the import leaves out, since a token would have another type or value than the export or the file gives it. */
  readonly unfit: readonly Names[];
}

/** A file the import cannot read exactly, and which of the two it is. */
export interface ImportRefusal extends Unread {
  readonly side: 'ours' | 'theirs';
}

/** One of the two files: as it is written, and what the reader makes of it. */
interface Side extends Written {
  readonly outline: Outline;
  readonly file: TokenFile;
}

type Merged = Omit<ImportPlan, 'ok' | 'unfit'>;

// Leaving one token out can take the meaning of another, as far as references lead on. Few exports need a third round.
const MAX_ROUNDS = 12;

function sideOf(text: string): Side | Unread {
  const file = readTokens(text);
  if (!file.ok) return file;
  const json = readStrictJson(text);
  return json.ok ? { text, root: json.root, outline: new Outline(json.root), file } : json;
}

function withLineEndsOf(ours: string, text: string): string {
  return ours.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text;
}

/** Whether a reference is to a whole token, whose type it takes, and not to a part of a value. */
function isWhole(reference: Node | undefined): boolean {
  if (reference?.type !== 'string') return false;
  const text = String(reference.value).replace(/\/\$value$/, '');
  return text.startsWith('{') || (text.startsWith('#') && !text.split('/').some(isReserved));
}

/** Whether a token can take a `$type` of its own: it has none, and none comes from a token it refers to. */
function lacksType(token: Node | undefined): boolean {
  if (token?.type !== 'object' || isGroup(token) || valueAt(token, '$type') !== undefined) return false;
  const value = valueAt(token, '$value');
  const isAlias = value?.type === 'string' && String(value.value).startsWith('{');
  return !isAlias && !isWhole(valueAt(token, '$ref') ?? valueAt(value, '$ref'));
}

const byPath = (tokens: readonly DesignToken[]): Map<string, DesignToken> =>
  new Map(tokens.map((token) => [token.path, token]));

/** What is left of the export in a round. */
interface Left {
  /** The paths of its tokens, inherited ones and those not understood included. */
  readonly paths: ReadonlySet<string>;
  /** The keys of what was left out, and of what clashes with the file. */
  readonly out: ReadonlySet<string>;
}

/** Compares the result of an import with both files, by what the reader makes of each. */
class Comparison {
  readonly #mine: Side;
  readonly #theirs: Side;
  readonly #said: ReadonlyMap<string, DesignToken>;

  constructor(mine: Side, theirs: Side) {
    this.#mine = mine;
    this.#theirs = theirs;
    this.#said = byPath(theirs.file.tokens);
  }

  /** The tokens of the export that need a `$type` of their own to keep the type they have there. */
  untyped(result: TokenFile, left: Left): [key: string, type: string][] {
    const { tokens, misread } = this.#theirs.file;
    const now = new Map([...result.misread, ...result.tokens.map(({ path, type }) => [path, type] as const)]);
    const types = [...misread, ...tokens.map(({ path, type }) => [path, type] as const)];
    return types.flatMap(([path, type]): [string, string][] => {
      if (type === undefined || now.get(path) === type || !this.#isTheirs(path, left)) return [];
      const names = path.split('.');
      return lacksType(this.#theirs.outline.at(names)) ? [[tokenKey(names), type]] : [];
    });
  }

  /**
   * The tokens that do not mean in the result what the export says, or what the file said for those the export does
   * not hold. A token of the file may have another value then, when it refers to one that the export changed.
   */
  mismatches(result: TokenFile, left: Left): Names[] {
    const now = byPath(result.tokens);
    const { misread } = this.#theirs.file;
    const other = [...this.#said].filter(([path, { type, value }]) => {
      const found = now.get(path);
      const isSame = found?.type === type && isDeepStrictEqual(found.value, value);
      return !isSame && this.#isTheirs(path, left);
    });
    const guessed = [...now].filter(([path]) => misread.has(path) && this.#isTheirs(path, left));
    const lost = this.#mine.file.tokens.filter(({ path, type }) => {
      return now.get(path)?.type !== type && !this.#isTheirs(path, left);
    });
    const paths = [...other, ...guessed].map(([path]) => path).concat(lost.map(({ path }) => path));
    return paths.map((path) => path.split('.'));
  }

  /** Whether the import wrote the token at a path: no own one of the file comes before it, and it was not left out. */
  #isTheirs(path: string, { paths, out }: Left): boolean {
    if (!paths.has(path)) return false;
    const names = path.split('.');
    const isInherited = this.#theirs.outline.at(names) === undefined;
    if (isInherited && this.#mine.outline.at(names) !== undefined) return false;
    return !names.some((_, index) => out.has(tokenKey(names.slice(0, index + 1))));
  }
}

/** Runs the rounds of one import: merge, read the result, then write types or leave tokens out until it is right. */
class Import {
  readonly #ours: string;
  readonly #mine: Side;
  readonly #theirs: Side;
  readonly #types = new Map<string, string>();
  readonly #out = new Map<string, Names>();

  constructor(ours: string, mine: Side, theirs: Side) {
    this.#ours = ours;
    this.#mine = mine;
    this.#theirs = theirs;
  }

  plan(): ImportPlan | Unread {
    const comparison = new Comparison(this.#mine, this.#theirs);
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const theirs = this.#exportLeft();
      if (!('file' in theirs)) return theirs;
      const merged = this.#merged(theirs);
      const result = readTokens(merged.text);
      // Each file may be within the caps and the two together past them; a line of the result would name neither.
      if (!result.ok) return { ...result, line: null };
      const { tokens, misread } = theirs.file;
      const left = {
        paths: new Set([...tokens.map(({ path }) => path), ...misread.keys()]),
        out: new Set([...this.#out.keys(), ...merged.clashes.map(tokenKey)]),
      };
      const untyped = comparison.untyped(result, left).filter(([key]) => !this.#types.has(key));
      for (const [key, type] of untyped) this.#types.set(key, type);
      if (untyped.length > 0) continue;
      const wrong = comparison.mismatches(result, left);
      if (wrong.length === 0) return { ok: true, ...merged, unfit: [...this.#out.values()] };
      // A plan that is known to be wrong is never shown as one to write.
      if (!this.#leaveOut(wrong, theirs.outline)) break;
    }
    const problem =
      'its groups and references would give tokens another type here, and no part of it is to blame alone.';
    return { ok: false, line: null, reason: 'too-much', problem };
  }

  #exportLeft(): Side | Unread {
    const { text, root } = this.#theirs;
    return this.#out.size === 0 ? this.#theirs : sideOf(without(text, root, new Set(this.#out.keys())));
  }

  /** Leaves out what makes these tokens wrong, and says whether there was anything. */
  #leaveOut(wrong: readonly Names[], theirs: Outline): boolean {
    const causes = wrong.flatMap((names) => causesOf(names, [this.#mine.outline, theirs]));
    for (const names of causes) this.#out.set(tokenKey(names), names);
    return causes.length > 0;
  }

  #merged(theirs: Written): Merged {
    const added = namesIn(theirs.root);
    if (entriesOf(this.#mine.root).length === 0) {
      return { text: theirs.text, added, changed: [], kept: [], clashes: [] };
    }
    const merge = new GroupMerge(this.#mine, theirs, this.#types);
    const held = new Set(added.map(tokenKey));
    const kept = namesIn(this.#mine.root).filter((names) => !held.has(tokenKey(names)));
    const text =
      merge.edits.length === 0
        ? this.#ours
        : withLineEndsOf(this.#ours, edited(this.#mine.text, merge.edits));
    return {
      text,
      added: merge.added,
      changed: merge.changed,
      kept: [...kept, ...merge.keptTypes],
      clashes: merge.clashes,
    };
  }
}

/**
 * Plans the import of a design tool's export into the token file, undefined when there is none yet (ADR-0022). Tokens
 * are matched by path: each one the export holds is added or replaced as it is written there, and none is removed.
 * The plan is read again before anyone sees it, and what would give a token another meaning is left out. A file with
 * CRLF in it gets CRLF throughout, and one with a byte-order mark loses it, once anything is imported.
 */
export function planImport(ours: string | undefined, theirs: string): ImportPlan | ImportRefusal {
  const exported = sideOf(asLfText(withoutBom(theirs)));
  if (!('file' in exported)) return { ...exported, side: 'theirs' };
  const mine = sideOf(toLf(withoutBom(ours ?? '{}')));
  if (!('file' in mine)) return { ...mine, side: 'ours' };
  const plan = new Import(ours ?? '', mine, exported).plan();
  return plan.ok ? plan : { ...plan, side: 'theirs' };
}
