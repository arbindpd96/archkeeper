import { isRecord } from '../../../core/text.js';
import { readState, writeState } from '../state.js';
import { functionsIn } from './functions.js';
import { hashOf } from './hash.js';
import { profileOf } from './profile.js';
import { isComparable, type Keys } from './similarity.js';
import { languageOf, readSource, versionOf } from './source-files.js';
import type { Language } from './tokens.js';

/** A function as the index knows it. Its place and code are read again before anything is said about it. */
export interface IndexedFunction extends Keys {
  readonly file: string;
  readonly name: string;
  readonly language: Language;
  /** Whether it says enough to be compared; one that does not only counts as a name. */
  readonly comparable: boolean;
}

// A file as a shard holds it: its version, then each function's name, name keys and use keys.
type StoredFunction = readonly [name: string, nameKeys: readonly number[], useKeys: readonly number[]];
interface StoredFile {
  readonly version: string;
  readonly functions: readonly StoredFunction[];
}
type Shard = Record<string, StoredFile>;

// Raised whenever what a shard holds, or how code is read into it, changes, so an older one is built again.
const FORMAT = 1;
// State files over 1 MB are not read back, so the index is split by path, and each part stays under that.
const SHARDS = 8;
const MAX_SHARD_LENGTH = 900_000;
const MAX_FUNCTIONS = 200;

const shardName = (shard: number): string => `duplicates/index-${String(shard)}.json`;
const shardOf = (file: string): number => hashOf(file) % SHARDS;

const isKeys = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((key) => typeof key === 'number');

function isStoredFile(value: unknown): value is StoredFile {
  if (!isRecord(value) || typeof value.version !== 'string' || !Array.isArray(value.functions)) return false;
  return value.functions.every(
    (item: unknown) =>
      Array.isArray(item) && typeof item[0] === 'string' && isKeys(item[1]) && isKeys(item[2]),
  );
}

// A shard that is missing, damaged or of another format counts as empty, and is written again.
function readShard(projectDir: string, shard: number): Shard {
  try {
    const stored: unknown = JSON.parse(readState(projectDir, shardName(shard)) ?? '{}');
    if (!isRecord(stored) || stored.format !== FORMAT || !isRecord(stored.files)) return {};
    return Object.fromEntries(
      Object.entries(stored.files).filter((entry): entry is [string, StoredFile] => isStoredFile(entry[1])),
    );
  } catch {
    return {};
  }
}

function shardText(files: Shard): string {
  let length = 0;
  const kept = Object.entries(files).filter(([file, stored]) => {
    length += file.length + JSON.stringify(stored).length + 4;
    return length <= MAX_SHARD_LENGTH;
  });
  return JSON.stringify({ format: FORMAT, files: Object.fromEntries(kept) });
}

function readFunctions(projectDir: string, file: string, language: Language): StoredFunction[] {
  const source = readSource(projectDir, file);
  if (source === undefined) return [];
  return functionsIn(source, language)
    .slice(0, MAX_FUNCTIONS)
    .map((code) => {
      const profile = profileOf(code, language);
      return isComparable(profile) ? [code.name, profile.nameKeys, profile.useKeys] : [code.name, [], []];
    });
}

/** The project's functions, and the names the edited file held before this edit where the index knew it. */
export interface ProjectIndex {
  readonly functions: readonly IndexedFunction[];
  readonly namesBefore: ReadonlySet<string>;
}

function functionsOf(file: string, stored: StoredFile): IndexedFunction[] {
  const language = languageOf(file);
  if (language === undefined) return [];
  return stored.functions.map(([name, nameKeys, useKeys]) => ({
    file,
    name,
    language,
    nameKeys,
    useKeys,
    comparable: useKeys.length > 0,
  }));
}

const namesOf = (stored: StoredFile | undefined): ReadonlySet<string> =>
  new Set(stored?.functions.map(([name]) => name));

// A file's entry as it should be now: the known one while the file is unchanged or time is up, else a fresh one.
function currentEntry(
  projectDir: string,
  file: string,
  known: StoredFile | undefined,
  deadline: number,
): StoredFile | undefined {
  const language = languageOf(file);
  const version = versionOf(projectDir, file);
  if (language === undefined || version === undefined) return undefined;
  if (known?.version === version || Date.now() >= deadline) return known;
  return { version, functions: readFunctions(projectDir, file, language) };
}

/**
 * The index of `files`, brought up to date for `budgetMs`: only new and changed files are read, and those left when the
 * time is up wait for the next edit. Two sessions may write at once: each shard is replaced whole, so the last one
 * wins and what it lacks is read again.
 */
export function projectIndex(
  projectDir: string,
  files: readonly string[],
  edited: string,
  budgetMs: number,
): ProjectIndex {
  const deadline = Date.now() + budgetMs;
  const shards = Array.from({ length: SHARDS }, (_, shard) => readShard(projectDir, shard));
  const next = shards.map((): Shard => ({}));
  const changed = new Set<number>();
  for (const file of files) {
    const shard = shardOf(file);
    const known = shards[shard]?.[file];
    const entry = currentEntry(projectDir, file, known, deadline);
    if (entry !== undefined) Object.assign(next[shard] ?? {}, { [file]: entry });
    if (entry !== known) changed.add(shard);
  }
  for (const shard of changed) writeState(projectDir, shardName(shard), shardText(next[shard] ?? {}));
  return {
    functions: next.flatMap((shard) =>
      Object.entries(shard).flatMap(([file, stored]) => functionsOf(file, stored)),
    ),
    namesBefore: namesOf(shards[shardOf(edited)]?.[edited]),
  };
}
