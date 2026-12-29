import type { IndexedFunction } from './index-store.js';
import { type FunctionCode, functionsIn } from './functions.js';
import { profileOf } from './profile.js';
import { candidates, isComparable, isDuplicate, likeness, rarity, scoreOf } from './similarity.js';
import { languageOf } from './source-files.js';
import type { Language } from './tokens.js';

/** A function in the project that a written one is likely a second copy of. */
export interface Match {
  readonly written: FunctionCode;
  readonly file: string;
  readonly existing: FunctionCode;
  readonly score: number;
}

const MAX_CANDIDATES = 10;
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
  const matchesOf = (code: FunctionCode): Match[] => {
    const profile = profileOf(code, language);
    if (!isComparable(profile) || isProtocolName(code.name, project)) return [];
    return candidates(profile, others, weight, MAX_CANDIDATES).flatMap(({ file, name }) => {
      const existing = functionsIn(read(file), language).find((other) => other.name === name);
      if (existing === undefined) return [];
      const other = profileOf(existing, language);
      const alike = likeness(profile, other, weight);
      const matches = isComparable(other) && isDuplicate(alike);
      return matches ? [{ written: code, file, existing, score: scoreOf(alike) }] : [];
    });
  };
  return written.flatMap(matchesOf).sort((a, b) => b.score - a.score);
}
