import { type FunctionCode, functionsIn, type Language } from './functions.js';
import type { IndexedFunction } from './index-store.js';
import { isComparable, type Keys, nameKeysOf, type Profile, profileOf } from './profile.js';
import { languageOf } from './source-files.js';

// How much sharing one key says, from 0 to 1.
type Weight = (key: number) => number;

// Words of any function's name, which say little even where the project is too small to show how common they are.
const GENERIC_WORDS = [
  'get make remove format parse calculate truncate merge run send setup save update walk copy handle process',
  'is to by of in for with the a and or on at from all',
  'str num arr max min avg sum err uniq',
  'data value item object array key name result',
  'fn func function helper util',
];
const GENERIC = new Set(nameKeysOf(GENERIC_WORDS.join(' ')));

function countsOf(keys: readonly number[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}

// Weighs a key by how few of the project's functions have it, so a project's own everyday words count for little.
function rarity(functions: readonly Keys[]): Weight {
  const counts = countsOf(functions.flatMap(({ nameKeys, useKeys }) => [...nameKeys, ...useKeys]));
  const scale = Math.log(functions.length + 20);
  return (key) => Math.max(0.05, 1 - Math.log(counts.get(key) ?? 1) / scale) * (GENERIC.has(key) ? 0.4 : 1);
}

const sum = (keys: readonly number[], weight: Weight): number =>
  keys.reduce((total, key) => total + weight(key), 0);

// Twice the shared weight over the weight of both: 1 for the same keys, 0 for none in common.
function overlap(left: readonly number[], right: readonly number[], weight: Weight): number {
  const counts = countsOf(right);
  const shared = left.filter((key) => {
    const count = counts.get(key) ?? 0;
    counts.set(key, count - 1);
    return count > 0;
  });
  const total = sum(left, weight) + sum(right, weight);
  return total === 0 ? 0 : (2 * sum(shared, weight)) / total;
}

// How alike two functions are by name, shape and what they use, or 0 when the second is not likely the first written
// again. Two short ones must be more alike, and two nearly equal bodies need no likeness in name.
function scoreOf(left: Profile, right: Profile, weight: Weight): number {
  const shape = overlap(left.shape, right.shape, () => 1);
  const uses = overlap(left.uses, right.uses, weight);
  const score = 0.35 * overlap(left.nameKeys, right.nameKeys, weight) + 0.25 * shape + 0.4 * uses;
  const isShort = Math.min(left.shape.length, right.shape.length) < 12;
  const isCopy = !isShort && 0.4 * shape + 0.6 * uses >= 0.76;
  return isCopy || score >= (isShort ? 0.65 : 0.58) ? score : 0;
}

const MAX_CANDIDATES = 10;

// The functions worth comparing in full: those whose keys overlap most with the written one's.
function candidates(written: Keys, functions: readonly IndexedFunction[], weight: Weight): IndexedFunction[] {
  const uses = new Set(written.useKeys);
  const rankOf = ({ nameKeys, useKeys }: Keys): number =>
    overlap(written.nameKeys, nameKeys, weight) + 2 * overlap(written.useKeys, useKeys, weight);
  return functions
    .filter(({ useKeys }) => useKeys.some((key) => uses.has(key)))
    .map((other) => [rankOf(other), other] as const)
    .sort(([a], [b]) => b - a)
    .slice(0, MAX_CANDIDATES)
    .map(([, other]) => other);
}

// A file written whole can hold many functions; past these, the rest go unchecked rather than slow the edit down.
const MAX_WRITTEN = 20;
const PROTOCOL_FILES = 3;
const PROTOCOL_NAME = /^(?:_?(?:main|test)|setup|teardown|handler|run)$/;

// Whether a name is one that something calls by name in many files, such as `main`, not a function written twice.
function isProtocolName(name: string, functions: readonly IndexedFunction[]): boolean {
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
 * Finds the functions of other files that the written ones likely repeat, the most alike first.
 * The source that `read` gives decides, never the index, which may be old or planted.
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
      const score = isComparable(other) ? scoreOf(profile, other, weight) : 0;
      return score > 0 ? [{ written: code, file, existing, score }] : [];
    });
  };
  return written
    .slice(0, MAX_WRITTEN)
    .flatMap(matchesOf)
    .sort((a, b) => b.score - a.score);
}
