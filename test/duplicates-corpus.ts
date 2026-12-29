import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type FunctionCode, functionsIn } from '../src/hooks/runtime/duplicates/functions.js';
import { type Profile, profileOf } from '../src/hooks/runtime/duplicates/profile.js';
import {
  candidates,
  isComparable,
  isDuplicate,
  type Keys,
  type Likeness,
  likeness,
  rarity,
  scoreOf,
  type Weight,
} from '../src/hooks/runtime/duplicates/similarity.js';
import type { Language } from '../src/hooks/runtime/duplicates/tokens.js';

/** A function of a corpus, with where it is and what is compared of it. */
export interface CorpusFunction extends Keys {
  readonly file: string;
  readonly code: FunctionCode;
  readonly profile: Profile;
  readonly language: Language;
}

/** The function most like a written one, with how alike they are and whether the checker reports it. */
export interface Best {
  readonly written: CorpusFunction;
  readonly match: CorpusFunction | undefined;
  readonly alike: Likeness | undefined;
  readonly reported: boolean;
}

/** Reads the functions of one source file. */
export function corpusFunctions(file: string): CorpusFunction[] {
  const language = file.endsWith('.py') ? 'py' : 'js';
  return functionsIn(readFileSync(file, 'utf8'), language).map((code) => {
    const profile = profileOf(code, language);
    return { file, code, profile, language, nameKeys: profile.nameKeys, useKeys: profile.useKeys };
  });
}

/** The function each written one of a seeded file repeats, by name, or undefined for a new one, from its marker line. */
export function seedMarkers(file: string): Map<string, string | undefined> {
  const lines = readFileSync(file, 'utf8').split('\n');
  const marker = /^(?:\/\/|#) (?:again: (\w+)|new)$/;
  const markers = new Map(
    corpusFunctions(file).map(({ code }) => {
      const match = marker.exec(lines[code.line - 2] ?? '');
      if (match === null) throw new Error(`${file}:${String(code.line)} has no marker line above it`);
      return [code.name, match[1]];
    }),
  );
  const marked = lines.filter((line) => marker.test(line)).length;
  if (marked !== markers.size) {
    throw new Error(`${file}: read ${String(markers.size)} of ${String(marked)} marked functions`);
  }
  return markers;
}

const PROTOCOL_FILES = 3;
const PROTOCOL_NAMES = new Set(['main', '_main', 'test', '_test', 'setup', 'teardown', 'handler', 'run']);

// A name that many files share is one something calls by name, such as main, not a function written twice.
function isProtocolName(name: string, functions: readonly CorpusFunction[]): boolean {
  const files = new Set(functions.filter((other) => other.code.name === name).map((other) => other.file));
  return PROTOCOL_NAMES.has(name) || files.size >= PROTOCOL_FILES;
}

/** Finds the best match of a function among others of its language, as the checker judges a pair. */
export function bestMatch(
  written: CorpusFunction,
  others: readonly CorpusFunction[],
  weight: Weight = rarity(others),
): Best {
  const comparable = others.filter(
    (other) => other.language === written.language && isComparable(other.profile),
  );
  const ranked = candidates(written, comparable, weight, 10)
    .map((match) => ({ match, alike: likeness(written.profile, match.profile, weight) }))
    .sort((a, b) => scoreOf(b.alike) - scoreOf(a.alike));
  const best = ranked.find(({ alike }) => isDuplicate(alike)) ?? ranked[0];
  const reported =
    best !== undefined &&
    isComparable(written.profile) &&
    isDuplicate(best.alike) &&
    !isProtocolName(written.code.name, others);
  return { written, match: best?.match, alike: best?.alike, reported };
}

/** The reported matches when each file of a project is written after the ones before it, all compared with those. */
export function replay(functions: readonly CorpusFunction[]): Best[] {
  const weight = rarity(functions);
  return functions
    .map((written) => {
      const earlier = functions.findIndex((other) => other.file === written.file);
      return bestMatch(written, functions.slice(0, earlier), weight);
    })
    .filter((best) => best.reported);
}

/** A written function of a seeded file: what it repeats, if anything, and what the checker made of it. */
export interface SeedResult {
  readonly wanted: string | undefined;
  readonly best: Best;
  readonly right: boolean;
}

/** Judges every written function of a seed folder against its existing ones, inside a real project's functions. */
export function seedResults(folder: string, project: readonly CorpusFunction[]): SeedResult[] {
  return ['ts', 'py'].flatMap((extension) => {
    const existing = [...project, ...corpusFunctions(path.join(folder, `existing.${extension}`))];
    const written = path.join(folder, `written.${extension}`);
    const markers = seedMarkers(written);
    const weight = rarity(existing);
    return corpusFunctions(written).map((code) => {
      const best = bestMatch(code, existing, weight);
      const wanted = markers.get(code.code.name);
      const right = wanted === undefined ? !best.reported : best.reported && best.match?.code.name === wanted;
      return { wanted, best, right };
    });
  });
}

/** Every source file under a folder that `wanted` takes, in path order. */
export function sourceFiles(folder: string, wanted: RegExp): string[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => wanted.test(file))
    .sort()
    .map((file) => path.join(folder, file));
}

/** One line on a best match, for the numbers a run prints. */
export function describeBest({ written, match, alike, reported }: Best): string {
  const parts = alike === undefined ? [] : [scoreOf(alike), alike.name, alike.shape, alike.uses];
  const numbers = `${parts.map((part) => part.toFixed(2)).join(' ')}${alike?.otherSubject === true ? ' subject' : ''}`;
  return `${reported ? 'REPORTED' : 'quiet   '} ${numbers} ${written.code.name} (${path.basename(written.file)}) ~ ${match?.code.name ?? '-'} (${path.basename(match?.file ?? '-')})`;
}
