import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type FunctionCode, functionsIn, type Language } from '../src/hooks/runtime/duplicates/functions.js';
import type { IndexedFunction } from '../src/hooks/runtime/duplicates/index-store.js';
import { findMatches, type Match } from '../src/hooks/runtime/duplicates/matches.js';
import { isComparable, profileOf } from '../src/hooks/runtime/duplicates/profile.js';
import { REPO_ROOT } from './helpers.js';

/** Where the seeded files are: one folder per round, each with existing and written functions in both languages. */
export const SEEDS = path.join(REPO_ROOT, 'test/fixtures/duplicates');
/** The most matches the hook names, so one past them would not reach Claude. */
const SHOWN = 3;

const languageOf = (file: string): Language => (file.endsWith('.py') ? 'py' : 'js');
const read = (file: string): string => readFileSync(file, 'utf8');

// The detector leaves out fixtures and installed packages by their path, so a corpus file stands in a plain folder.
const corpusFiles = new Map<string, string>();
function plainPath(file: string): string {
  const plain = `src/${String(corpusFiles.size)}/${path.basename(file)}`;
  corpusFiles.set(plain, file);
  return plain;
}
/** The real path of a corpus file that a match names. */
export const realPath = (plain: string): string => corpusFiles.get(plain) ?? plain;

/** A file's functions as the hook's index holds them. */
export function indexed(file: string): IndexedFunction[] {
  const plain = plainPath(file);
  return functionsIn(read(file), languageOf(file)).map((code) => {
    const profile = profileOf(code, languageOf(file));
    const { nameKeys, useKeys } = isComparable(profile) ? profile : { nameKeys: [], useKeys: [] };
    return { file: plain, name: code.name, nameKeys, useKeys };
  });
}

/** What the hook would name for one written function. */
export function shownFor(code: FunctionCode, file: string, project: readonly IndexedFunction[]): Match[] {
  return findMatches([code], languageOf(file), project, (plain) => read(realPath(plain))).slice(0, SHOWN);
}

/** One written function of a seeded file: what it repeats, if anything, and the names the hook would give. */
export interface Seeded {
  readonly name: string;
  readonly wanted: string | undefined;
  /** Whether it does the same job by other steps, which names and structure say little about. */
  readonly otherSteps: boolean;
  readonly shown: readonly string[];
}

const MARKER = /^(?:\/\/|#) (?:again(?<other>, other steps)?: (?<wanted>\w+)|new)$/;

/** Runs the detector on one round's written functions against `project` and that round's existing ones. */
export function runRound(round: string, project: readonly IndexedFunction[]): Seeded[] {
  return ['ts', 'py'].flatMap((extension) => {
    const file = path.join(SEEDS, round, `written.${extension}`);
    const lines = read(file).split('\n');
    const others = [...project, ...indexed(path.join(SEEDS, round, `existing.${extension}`))];
    const seeded = functionsIn(read(file), languageOf(file)).map((code) => {
      const marker = MARKER.exec(lines[code.line - 2] ?? '');
      if (marker === null) throw new Error(`${file}:${String(code.line)} has no marker line above it`);
      const { wanted, other } = marker.groups ?? {};
      const shown = shownFor(code, file, others).map(({ existing }) => existing.name);
      return { name: code.name, wanted, otherSteps: other !== undefined, shown };
    });
    const marked = lines.filter((line) => MARKER.test(line)).length;
    if (marked !== seeded.length) {
      throw new Error(`${file}: read ${String(seeded.length)} of ${String(marked)} marked functions`);
    }
    return seeded;
  });
}

/** Every source file under a folder that `wanted` takes, in path order. */
export function sourceFiles(folder: string, wanted: RegExp): string[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => wanted.test(file))
    .sort()
    .map((file) => path.join(folder, file));
}
