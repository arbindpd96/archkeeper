import type { IndexedFunction } from './index-store.js';
import { type FunctionCode, functionsIn } from './functions.js';
import { type Profile, profileOf } from './profile.js';
import { candidates, isComparable, isDuplicate, likeness, rarity, scoreOf } from './similarity.js';
import type { Language } from './tokens.js';

/** A function in the project that a written one is likely a second copy of. */
export interface Match {
  readonly written: FunctionCode;
  readonly file: string;
  readonly name: string;
  readonly line: number;
  readonly score: number;
}

const MAX_CANDIDATES = 10;
const PROTOCOL_FILES = 3;
const PROTOCOL_NAMES = new Set(['main', '_main', 'test', '_test', 'setup', 'teardown', 'handler', 'run']);

/** Whether a name is one that something calls by name in many files, such as `main`, not a function written twice. */
export function isProtocolName(
  name: string,
  functions: readonly { readonly name: string; readonly file: string }[],
): boolean {
  if (PROTOCOL_NAMES.has(name)) return true;
  return (
    new Set(functions.filter((other) => other.name === name).map(({ file }) => file)).size >= PROTOCOL_FILES
  );
}

/** Reads a project file's source, or undefined for one that must not be read. */
export type ReadSource = (file: string) => string | undefined;

interface Existing {
  readonly code: FunctionCode;
  readonly profile: Profile;
}

// The source on disk decides, never the index, which may be old: a function that is gone or changed matches nothing.
function existingIn(
  read: ReadSource,
  language: Language,
): (file: string, name: string) => Existing | undefined {
  const files = new Map<string, readonly FunctionCode[]>();
  return (file, name) => {
    const functions = files.get(file) ?? functionsIn(read(file) ?? '', language);
    files.set(file, functions);
    const code = functions.find((other) => other.name === name);
    return code === undefined ? undefined : { code, profile: profileOf(code, language) };
  };
}

/** Finds the functions of other files that the written ones likely repeat, the most alike first. */
export function findMatches(
  written: readonly FunctionCode[],
  language: Language,
  project: readonly IndexedFunction[],
  read: ReadSource,
): Match[] {
  const others = project.filter((other) => other.language === language && other.comparable);
  const weight = rarity(others);
  const existing = existingIn(read, language);
  return written
    .filter((code) => !isProtocolName(code.name, project))
    .flatMap((code) => {
      const profile = profileOf(code, language);
      if (!isComparable(profile)) return [];
      return candidates(profile, others, weight, MAX_CANDIDATES).flatMap(({ file, name }): Match[] => {
        const found = existing(file, name);
        if (found === undefined || !isComparable(found.profile)) return [];
        const alike = likeness(profile, found.profile, weight);
        if (!isDuplicate(alike)) return [];
        return [{ written: code, file, name, line: found.code.line, score: scoreOf(alike) }];
      });
    })
    .sort((a, b) => b.score - a.score);
}
