import type { Profile } from './profile.js';
import { hashOf, hashOfNameWord } from './words.js';

/** How much sharing one key says, from 0 to 1. */
export type Weight = (key: number) => number;

/** What the index keeps of a function: the hashed words of its name and the hashed things it uses. */
export interface Keys {
  readonly nameKeys: readonly number[];
  readonly useKeys: readonly number[];
}

const GENERIC_NAME_WORDS =
  'get make remove is to format parse calc str num arr max min avg sum err uniq truncate merge run send setup save update walk copy by of in for with the a and or on at from all data value item object obj array key name result fn func function helper util handle handler process';
const GENERIC_USES =
  '0 1 2 length len map filter push append join split get set has add value name id key data index items keys values entries then String Number Object Array Math Error ValueError forEach slice includes concat trim format replace test Boolean Promise isinstance list dict set range';
// Words of any project, which say little even where the project is too small to show how common they are.
const GENERIC = new Set([
  ...GENERIC_NAME_WORDS.split(' ').map(hashOfNameWord),
  ...GENERIC_USES.split(' ').map(hashOf),
]);
const GENERIC_WEIGHT = 0.4;

/** Weighs a key by how few of the project's functions have it, so a project's own everyday words count for little. */
export function rarity(functions: readonly Keys[]): Weight {
  const counts = new Map<number, number>();
  for (const { nameKeys, useKeys } of functions) {
    for (const key of [...nameKeys, ...useKeys]) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const scale = Math.log(functions.length + 20);
  return (key) =>
    Math.max(0.05, 1 - Math.log(counts.get(key) ?? 1) / scale) * (GENERIC.has(key) ? GENERIC_WEIGHT : 1);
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

/** How much two functions are alike, each part from 0 to 1. */
export interface Likeness {
  readonly name: number;
  readonly shape: number;
  readonly uses: number;
  /** Whether each works on a subject its own name gives and the other lacks, as getUser and getOrder do. */
  readonly otherSubject: boolean;
  /** The length of the shorter one, in tokens. */
  readonly size: number;
}

// A word of the name that the code uses too, and that the other function neither has in its name nor uses.
function hasOwnSubject(own: Profile, other: Profile): boolean {
  return own.nameKeys.some(
    (key) => own.subjects.has(key) && !other.nameKeys.includes(key) && !other.subjects.has(key),
  );
}

/** Compares two functions of one language by name, shape and what they use. */
export function likeness(left: Profile, right: Profile, weight: Weight): Likeness {
  return {
    name: overlap(left.nameKeys, right.nameKeys, weight),
    shape: overlap(left.shape, right.shape, () => 1),
    uses: overlap(left.uses, right.uses, weight),
    otherSubject: hasOwnSubject(left, right) && hasOwnSubject(right, left),
    size: Math.min(left.shape.length, right.shape.length),
  };
}

const MIN_SIZE = 5;
const SMALL_SIZE = 12;
const THRESHOLD = 0.57;
const SMALL_THRESHOLD = 0.62;
const COPY = 0.76;
const SUBJECT_COST = 0.2;

/** Whether a function says enough to be compared: a one-line wrapper or getter looks like every other. */
export function isComparable(profile: Profile): boolean {
  return profile.shape.length >= MIN_SIZE && profile.useKeys.length >= 2;
}

/** One number for a likeness, by which matches are ranked. */
export function scoreOf({ name, shape, uses, otherSubject }: Likeness): number {
  return 0.35 * name + 0.25 * shape + 0.4 * uses - (otherSubject ? SUBJECT_COST : 0);
}

/** Whether two functions are so alike that the second is likely the first written again. */
export function isDuplicate(alike: Likeness): boolean {
  const small = alike.size < SMALL_SIZE;
  if (scoreOf(alike) >= (small ? SMALL_THRESHOLD : THRESHOLD)) return true;
  return !small && !alike.otherSubject && 0.4 * alike.shape + 0.6 * alike.uses >= COPY;
}

/** The functions worth comparing in full, best first: those whose keys overlap most with the written one's. */
export function candidates<T extends Keys>(
  written: Keys,
  functions: readonly T[],
  weight: Weight,
  limit: number,
): T[] {
  const uses = new Set(written.useKeys);
  return functions
    .filter(({ useKeys }) => useKeys.some((key) => uses.has(key)))
    .map((other) => ({
      other,
      rank:
        overlap(written.nameKeys, other.nameKeys, weight) +
        2 * overlap(written.useKeys, other.useKeys, weight),
    }))
    .filter(({ rank }) => rank > 0.5)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map(({ other }) => other);
}
