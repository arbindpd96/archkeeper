import { isDeepStrictEqual } from 'node:util';
import type { Node } from 'jsonc-parser';
import type { Unread } from '../inspect/finding.js';
import { entriesOf, valueAt } from '../inspect/json-nodes.js';
import { readStrictJson } from '../inspect/strict-json.js';
import { entryHash } from '../json-entries.js';
import { asLfText, toLf, withoutBom } from '../text.js';
import { causesOf, sourcesOf, without } from './leave-out.js';
import { GroupMerge, type Written } from './merge.js';
import { MAX_TOKEN_TEXT, TooMuch, Work } from './misread.js';
import { isGroup, type Names, namesIn, Outline } from './outline.js';
import { type DesignToken, readTokens, type TokenFile } from './read.js';
import { isReserved } from './references.js';
import { edited } from './splice.js';
import { TYPES } from './types.js';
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
  /** Tokens that stay as they are written, and have a new value since they refer to or inherit a changed one. */
  readonly following: readonly Names[];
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

type Merged = Omit<ImportPlan, 'ok' | 'following' | 'unfit'>;

// Leaving one token out can take the meaning of another, as far as references lead on. Few exports need a third round.
const MAX_ROUNDS = 12;

// Both files, the result, and in a second round what is left of the export and the result again.
const FILES_READ = 5;

const TOGETHER = 'together with the token file it stands for more than the kit works through.';

/** Why the result of an import cannot be read, in words that do not blame the export for it. */
function problemOf({ reason, problem }: Unread, result: string): string {
  if (result.length > MAX_TOKEN_TEXT) return 'the token file would be larger than 4 MB after the import.';
  return reason === 'too-much' ? TOGETHER : problem;
}

function sideOf(text: string, work: Work): Side | Unread {
  const file = readTokens(text, work);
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

/** The hash of what a token is written to hold, or undefined for what is no token. */
function valueHash(token: Node | undefined): string | undefined {
  const value = valueAt(token, '$value') ?? valueAt(token, '$ref');
  return value === undefined ? undefined : entryHash(value);
}

const byPath = (tokens: readonly DesignToken[]): Map<string, DesignToken> =>
  new Map(tokens.map((token) => [token.path, token]));

/** The type of each token by its path, as far as it is known. */
const typesOf = ({ tokens, misread }: TokenFile): Map<string, string | undefined> =>
  new Map([...misread, ...tokens.map(({ path, type }) => [path, type] as const)]);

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
  readonly #work: Work;

  constructor(mine: Side, theirs: Side, work: Work) {
    this.#mine = mine;
    this.#theirs = theirs;
    this.#work = work;
  }

  /** The tokens of the export that need a `$type` of their own to keep the type they have there. */
  untyped(result: TokenFile, left: Left): [key: string, type: string][] {
    const now = typesOf(result);
    return [...typesOf(this.#theirs.file)].flatMap(([path, type]): [string, string][] => {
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
    const types = typesOf(result);
    const { tokens, misread } = this.#theirs.file;
    const mine = this.#mine.file;
    const other = tokens.filter(({ path, type, value }) => {
      const found = now.get(path);
      const isSame = found?.type === type && isDeepStrictEqual(found.value, value);
      return !isSame && this.#isTheirs(path, left);
    });
    const guessed = [...misread].filter(([path, type]) => {
      return (now.has(path) || types.get(path) !== type) && this.#isTheirs(path, left);
    });
    const lost = mine.tokens.filter(({ path, type }) => {
      return now.get(path)?.type !== type && !this.#isTheirs(path, left);
    });
    const retyped = [...mine.misread].filter(([path, type]) => {
      return type !== undefined && types.get(path) !== type && !this.#isTheirs(path, left);
    });
    const unread = [...guessed, ...retyped].map(([path]) => path);
    return [...[...other, ...lost].map(({ path }) => path), ...unread].map((path) => path.split('.'));
  }

  /** The tokens of the file that have another value in the result, though the import does not write them. */
  following(result: TokenFile, left: Left): Names[] {
    const now = byPath(result.tokens);
    const { tokens, misread } = this.#mine.file;
    const read = tokens
      .filter(({ path, value }) => {
        return !isDeepStrictEqual(now.get(path)?.value, value) && !this.#isTheirs(path, left);
      })
      .map(({ path }) => path.split('.'));
    const unread = [...misread]
      .filter(([path, type]) => type !== undefined && !TYPES.has(type) && !this.#isTheirs(path, left))
      .map(([path]) => path.split('.'));
    return [...read, ...unread.filter((names) => this.#hasNewSource(names, left))];
  }

  /**
   * Whether the export writes another value where a token of the file takes its own from. For a type outside the format,
   * whose values the reader does not resolve.
   */
  #hasNewSource(names: Names, left: Left): boolean {
    return sourcesOf(names, this.#mine.outline, this.#work).some((source) => {
      const theirs = this.#theirs.outline.at(source);
      if (theirs === undefined || !this.#isTheirs(source.join('.'), left)) return false;
      const mine = this.#mine.outline.at(source);
      this.#work.spend(theirs.length + (mine?.length ?? 0));
      return valueHash(mine) !== valueHash(theirs);
    });
  }

  /** Whether the import wrote the token at a path: no own one of the file comes before it, and it was not left out. */
  #isTheirs(path: string, { paths, out }: Left): boolean {
    if (!paths.has(path)) return false;
    const names = path.split('.');
    const isInherited = this.#theirs.outline.at(names) === undefined;
    if (isInherited && this.#mine.outline.at(names) !== undefined) return false;
    if (out.size === 0) return true;
    this.#work.spend(path.length * names.length);
    return !names.some((_, index) => out.has(tokenKey(names.slice(0, index + 1))));
  }
}

/** Runs the rounds of one import: merge, read the result, then write types or leave tokens out until it is right. */
class Import {
  readonly #work: Work;
  readonly #ours: string;
  readonly #mine: Side;
  readonly #theirs: Side;
  readonly #types = new Map<string, string>();
  readonly #out = new Map<string, Names>();

  constructor(work: Work, ours: string, mine: Side, theirs: Side) {
    this.#work = work;
    this.#ours = ours;
    this.#mine = mine;
    this.#theirs = theirs;
  }

  plan(): ImportPlan | Unread {
    const comparison = new Comparison(this.#mine, this.#theirs, this.#work);
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const theirs = this.#exportLeft();
      if (!('file' in theirs)) return theirs;
      const merged = this.#merged(theirs);
      const result = readTokens(merged.text, this.#work);
      // Each file may be within the caps and the two together past them; a line of the result would name neither.
      if (!result.ok) return { ...result, line: null, problem: problemOf(result, merged.text) };
      const left = {
        paths: new Set(typesOf(theirs.file).keys()),
        out: new Set([...this.#out.keys(), ...merged.clashes.map(tokenKey)]),
      };
      const untyped = comparison.untyped(result, left).filter(([key]) => !this.#types.has(key));
      for (const [key, type] of untyped) this.#types.set(key, type);
      if (untyped.length > 0) continue;
      const wrong = comparison.mismatches(result, left);
      if (wrong.length === 0) return this.#planOf(merged, comparison.following(result, left));
      // A plan that is known to be wrong is never shown as one to write.
      if (!this.#leaveOut(wrong, theirs.outline)) break;
    }
    const problem =
      'its groups and references would give tokens another type here, and no part of it is to blame alone.';
    return { ok: false, line: null, reason: 'too-much', problem };
  }

  #planOf(merged: Merged, following: readonly Names[]): ImportPlan {
    const moved = new Set(following.map(tokenKey));
    const kept = merged.kept.filter((names) => !moved.has(tokenKey(names)));
    return { ok: true, ...merged, kept, following, unfit: [...this.#out.values()] };
  }

  #exportLeft(): Side | Unread {
    const { text, root } = this.#theirs;
    if (this.#out.size === 0) return this.#theirs;
    return sideOf(without(text, root, new Set(this.#out.keys())), this.#work);
  }

  /** Leaves out what makes these tokens wrong, and says whether there was anything. */
  #leaveOut(wrong: readonly Names[], theirs: Outline): boolean {
    const causes = wrong.flatMap((names) => causesOf(names, [this.#mine.outline, theirs], this.#work));
    for (const names of causes) this.#out.set(tokenKey(names), names);
    return causes.length > 0;
  }

  #merged(theirs: Written): Merged {
    const added = namesIn(theirs.root);
    if (entriesOf(this.#mine.root).length === 0) {
      return { text: theirs.text, added, changed: [], kept: [], clashes: [] };
    }
    const merge = new GroupMerge(this.#mine, theirs, this.#types, this.#work);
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
  const work = new Work(undefined, FILES_READ);
  const exported = sideOf(asLfText(withoutBom(theirs)), work);
  if (!('file' in exported)) return { ...exported, side: 'theirs' };
  const mine = sideOf(toLf(withoutBom(ours ?? '{}')), work);
  if (!('file' in mine)) return { ...mine, side: 'ours' };
  try {
    const plan = new Import(work, ours ?? '', mine, exported).plan();
    return plan.ok ? plan : { ...plan, side: 'theirs' };
  } catch (error) {
    if (!(error instanceof TooMuch)) throw error;
    return { ok: false, line: null, reason: 'too-much', problem: TOGETHER, side: 'theirs' };
  }
}
