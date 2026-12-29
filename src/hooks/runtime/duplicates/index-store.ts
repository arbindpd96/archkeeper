import { isRecord } from '../../../core/text.js';
import { readState, writeState } from '../state.js';
import { functionsIn } from './functions.js';
import { profileOf } from './profile.js';
import { isComparable, type Keys } from './similarity.js';
import { languageOf, readSource, versionOf } from './source-files.js';
import { hashOf } from './words.js';

/** A function as the index knows it; one that says too little to be compared has no keys and only counts as a name. */
export interface IndexedFunction extends Keys {
  readonly file: string;
  readonly name: string;
}

// A file as a shard holds it: its version, then each function's name, name keys and use keys.
type Entry = readonly [
  version: string,
  functions: readonly (readonly [name: string, nameKeys: readonly number[], useKeys: readonly number[]])[],
];
type Shard = Record<string, Entry | undefined>;

// Raised whenever what a shard holds, or how code is read into it, changes, so an older one is built again.
const FORMAT = 1;
// State over 1 MB is not read back, so the index is split by path into parts that stay under it.
const SHARDS = 8;
const MAX_SHARD_LENGTH = 1_000_000;
const MAX_FUNCTIONS = 200;

const shardName = (shard: number): string => `duplicates/index-${String(shard)}.json`;
const shardOf = (file: string): number => hashOf(file) % SHARDS;

const isEntry = (value: unknown): boolean =>
  Array.isArray(value) &&
  Array.isArray(value[1]) &&
  value[1].every(
    (item: unknown) =>
      Array.isArray(item) && typeof item[0] === 'string' && Array.isArray(item[1]) && Array.isArray(item[2]),
  );

// A shard that is missing, damaged or of another format counts as empty, and is written again.
function readShard(projectDir: string, shard: number): Shard {
  try {
    const stored: unknown = JSON.parse(readState(projectDir, shardName(shard)) ?? '');
    const files = isRecord(stored) && stored.format === FORMAT ? stored.files : undefined;
    return isRecord(files) && Object.values(files).every(isEntry) ? (files as Shard) : {};
  } catch {
    return {};
  }
}

function readEntry(projectDir: string, file: string, version: string): Entry {
  const language = languageOf(file) ?? 'js';
  const functions = functionsIn(readSource(projectDir, file), language).slice(0, MAX_FUNCTIONS);
  return [
    version,
    functions.map((code) => {
      const profile = profileOf(code, language);
      return isComparable(profile) ? [code.name, profile.nameKeys, profile.useKeys] : [code.name, [], []];
    }),
  ];
}

/** The project's functions, and the names the edited file held before this edit where the index knew it. */
export interface ProjectIndex {
  readonly functions: readonly IndexedFunction[];
  readonly namesBefore: ReadonlySet<string>;
}

/**
 * The index of `files`, brought up to date for `budgetMs`: only new and changed files are read, and those left when the
 * time is up keep their old entry until the next edit. Two sessions may write at once: each shard is replaced whole, so
 * the last one wins and what it lacks is read again.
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
  const functions = files.flatMap((file) => {
    const shard = shardOf(file);
    const known = shards[shard]?.[file];
    const version = versionOf(projectDir, file);
    const isCurrent = version === undefined || known?.[0] === version || Date.now() >= deadline;
    const entry = isCurrent ? known : readEntry(projectDir, file, version);
    if (!isCurrent) changed.add(shard);
    Object.assign(next[shard] ?? {}, { [file]: entry });
    return (entry?.[1] ?? []).map(([name, nameKeys, useKeys]) => ({ file, name, nameKeys, useKeys }));
  });
  for (const shard of changed) {
    const text = JSON.stringify({ format: FORMAT, files: next[shard] });
    if (text.length < MAX_SHARD_LENGTH) writeState(projectDir, shardName(shard), text);
  }
  const before = shards[shardOf(edited)]?.[edited]?.[1] ?? [];
  return { functions, namesBefore: new Set(before.map(([name]) => name)) };
}
