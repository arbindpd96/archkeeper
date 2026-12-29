import { type FunctionCode, functionsIn, type Language } from './functions.js';
import type { IndexedFunction } from './index-store.js';
import { hashOfNameWord, type Keys, type Profile, profileOf } from './profile.js';
import { languageOf } from './source-files.js';

/** How much sharing one key says, from 0 to 1. */
export type Weight = (key: number) => number;

// Words of any function's name, which say little even where the project is too small to show how common they are.
const GENERIC = new Set(
  'get make remove is to format parse calculate str num arr max min avg sum err uniq truncate merge run send setup save update walk copy by of in for with the a and or on at from all data value item objec array key name resul fn func funct helpe util handl proce'
    .split(' ')
    .map(hashOfNameWord),
);

/** Weighs a key by how few of the project's functions have it, so a project's own everyday words count for little. */
export function rarity(functions: readonly Keys[]): Weight {
  const counts = new Map<number, number>();
  for (const { nameKeys, useKeys } of functions) {
    for (const key of [...nameKeys, ...useKeys]) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const scale = Math.log(functions.length + 20);
  return (key) => Math.max(0.05, 1 - Math.log(counts.get(key) ?? 1) / scale) * (GENERIC.has(key) ? 0.4 : 1);
}

const sum = (keys: readonly number[], weight: Weight): number =>
  keys.reduce((total, key) => total + weight(key), 0);

// Twice the shared weight over the weight of both: 1 for the same keys, 0 for none in common.
function overlap(left: readonly number[], right: readonly number[], weight: Weight): number {
  const counts = new Map<number, number>();
  for (const key of right) counts.set(key, (counts.get(key) ?? 0) + 1);
  const shared = left.filter((key) => {
    const count = counts.get(key) ?? 0;
    counts.set(key, count - 1);
    return count > 0;
  });
  const total = sum(left, weight) + sum(right, weight);
  return total === 0 ? 0 : (2 * sum(shared, weight)) / total;
}

/** How much two functions are alike, each part from 0 to 1, and the length of the shorter one in tokens. */
export interface Likeness {
  readonly name: number;
  readonly shape: number;
  readonly uses: number;
  readonly size: number;
}

/** Compares two functions of one language by name, shape and what they use. */
export function likeness(left: Profile, right: Profile, weight: Weight): Likeness {
  return {
    name: overlap(left.nameKeys, right.nameKeys, weight),
    shape: overlap(left.shape, right.shape, () => 1),
    uses: overlap(left.uses, right.uses, weight),
    size: Math.min(left.shape.length, right.shape.length),
  };
}

/** Whether a function says enough to be compared: a one-line wrapper or getter looks like every other. */
export function isComparable({ shape, useKeys }: Profile): boolean {
  return shape.length >= 5 && useKeys.length >= 2;
}

/** One number for a likeness, by which matches are ranked. */
export function scoreOf({ name, shape, uses }: Likeness): number {
  return 0.35 * name + 0.25 * shape + 0.4 * uses;
}

/** Whether two functions are so alike that the second is likely the first written again. */
export function isDuplicate(alike: Likeness): boolean {
  if (alike.size < 12) return scoreOf(alike) >= 0.65;
  return scoreOf(alike) >= 0.58 || 0.4 * alike.shape + 0.6 * alike.uses >= 0.76;
}

const MAX_CANDIDATES = 10;

/** The functions worth comparing in full, best first: those whose keys overlap most with the written one's. */
export function candidates<T extends Keys>(written: Keys, functions: readonly T[], weight: Weight): T[] {
  const uses = new Set(written.useKeys);
  const rankOf = ({ nameKeys, useKeys }: Keys): number =>
    overlap(written.nameKeys, nameKeys, weight) + 2 * overlap(written.useKeys, useKeys, weight);
  return functions
    .filter(({ useKeys }) => useKeys.some((key) => uses.has(key)))
    .map((other) => ({ other, rank: rankOf(other) }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, MAX_CANDIDATES)
    .map(({ other }) => other);
}

// A file written whole can hold many functions; past these, the rest go unchecked rather than slow the edit down.
const MAX_WRITTEN = 20;
const PROTOCOL_FILES = 3;
const PROTOCOL_NAME = /^(?:_?(?:main|test)|setup|teardown|handler|run)$/;

/** Whether a name is one that something calls by name in many files, such as `main`, not a function written twice. */
export function isProtocolName(
  name: string,
  functions: readonly { readonly name: string; readonly file: string }[],
): boolean {
  const files = new Set(functions.filter((other) => other.name === name).map(({ file }) => file));
  return PROTOCOL_NAME.test(name) || files.size >= PROTOCOL_FILES;
}

/** A function in the project that a written one is likely a second copy of. */
export interface Match {
  readonly written: FunctionCode;
  readonly file: string;
  readonly existing: FunctionCode;
  readonly score: number;
}

/**
 * Finds the functions of other files that the written ones likely repeat, the most alike first. The source `read` gives
 * decides, never the index, which may be old or planted: a function that is gone or changed matches nothing.
 */
export function findMatches(
  written: readonly FunctionCode[],
  language: Language,
  project: readonly IndexedFunction[],
  read: (file: string) => string,
): Match[] {
  const others = project.filter(({ file, useKeys }) => useKeys.length > 0 && languageOf(file) === language);
  const weight = rarity(others);
  const parsed = new Map<string, readonly FunctionCode[]>();
  const functionsOf = (file: string): readonly FunctionCode[] => {
    const functions = parsed.get(file) ?? functionsIn(read(file), language);
    parsed.set(file, functions);
    return functions;
  };
  const matchesOf = (code: FunctionCode): Match[] => {
    const profile = profileOf(code, language);
    if (!isComparable(profile) || isProtocolName(code.name, project)) return [];
    return candidates(profile, others, weight).flatMap(({ file, name }) => {
      const existing = functionsOf(file).find((other) => other.name === name);
      if (existing === undefined) return [];
      const other = profileOf(existing, language);
      const alike = likeness(profile, other, weight);
      const matches = isComparable(other) && isDuplicate(alike);
      return matches ? [{ written: code, file, existing, score: scoreOf(alike) }] : [];
    });
  };
  return written
    .slice(0, MAX_WRITTEN)
    .flatMap(matchesOf)
    .sort((a, b) => b.score - a.score);
}
