import { lstatSync } from 'node:fs';
import path from 'node:path';
import { isRecord } from '../../../core/text.js';
import { readProjectFile } from '../../../system/project.js';
import { readOwnState, writeState } from '../state.js';
import { type Declaration, declarationsIn } from './declarations.js';
import { functionsOf, tokenize } from './functions.js';
import { hashOf, isComparable, type Keys, profileOf } from './profile.js';
import { languageOf, MAX_FILES } from './source-files.js';

const MAX_FILE_BYTES = 200_000;
// No one writes a line this long; a bundler or generator does.
const MAX_LINE = 1000;

const GENERATED_MARK = /@generated|DO NOT EDIT|auto-?generated/i;

// What tells one version of a file from the next, its size and change time; undefined for a link, or a file that is gone.
// No archive and no checkout can set a change time, so an index that came with the project never fits.
function versionOf(projectDir: string, relative: string): string | undefined {
  try {
    const stats = lstatSync(path.join(projectDir, relative), { throwIfNoEntry: false });
    return stats?.isFile() === true ? `${String(stats.size)} ${String(stats.ctimeMs)}` : undefined;
  } catch {
    // One file that cannot be looked at must not end the check of all others.
    return undefined;
  }
}

/** A source file's text, or '' when it is a link, too large, outside the project, or looks generated. */
export function readSource(projectDir: string, relative: string): string {
  const read = readProjectFile(projectDir, relative, MAX_FILE_BYTES);
  if (!('text' in read) || GENERATED_MARK.test(read.text.slice(0, 500))) return '';
  return read.text.split('\n').some((line) => line.length > MAX_LINE) ? '' : read.text;
}

/** A function as the index knows it; one that says too little to be compared has no keys and only counts as a name. */
export interface IndexedFunction extends Keys {
  readonly file: string;
  readonly name: string;
}

// A file as a shard holds it: its version, each function's name, name keys and use keys, then what the list shows.
type Entry = readonly [
  version: string,
  functions: readonly (readonly [name: string, nameKeys: readonly number[], useKeys: readonly number[]])[],
  declarations: readonly Declaration[],
];
type Shard = Record<string, Entry | undefined>;

// Raised whenever what a shard holds, or how code is read into it, changes, so an older one is built again.
const FORMAT = 4;
// State over 1 MB is not read back, so the index is split by path into parts that stay under it with their folder's mark.
const SHARDS = 24;
const MAX_SHARD_LENGTH = 999_900;

const shardName = (shard: number): string => `duplicates/index-${String(shard)}.json`;
const shardOf = (file: string): number => hashOf(file) % SHARDS;

const isEntry = (value: unknown): boolean =>
  Array.isArray(value) &&
  Array.isArray(value[1]) &&
  value[1].every(
    (item: unknown) => Array.isArray(item) && Array.isArray(item[1]) && Array.isArray(item[2]),
  ) &&
  Array.isArray(value[2]) &&
  value[2].every((item: unknown) => isRecord(item) && typeof item.text === 'string');

// A shard that is missing, damaged, of another format or from another folder counts as empty, and is written again.
function readShard(projectDir: string, shard: number): Shard {
  const stored = readOwnState(projectDir, shardName(shard));
  const files = stored?.format === FORMAT ? stored.files : undefined;
  return isRecord(files) && Object.values(files).every(isEntry) ? (files as Shard) : {};
}

function readEntry(projectDir: string, file: string, version: string): Entry {
  const language = languageOf(file) ?? 'js';
  const source = readSource(projectDir, file);
  const tokens = tokenize(source, language);
  const functions = functionsOf(tokens, language).map((code) => {
    const profile = profileOf(code, language);
    const keys = isComparable(profile) ? ([profile.nameKeys, profile.useKeys] as const) : ([[], []] as const);
    return [code.name, ...keys] as const;
  });
  return [version, functions, declarationsIn(source, tokens, language)];
}

/** What the index knows of the project once it is up to date, or its time is up. */
export interface ProjectIndex {
  readonly functions: readonly IndexedFunction[];
  /** The names the edited file held before this edit, undefined where the index has no entry. */
  readonly namesBefore: readonly string[] | undefined;
  /** What each file declares, without the files that changed since they were read. */
  readonly declared: readonly (readonly [file: string, declarations: readonly Declaration[]])[];
  /** How many source files are not read as they now stand, those past the most it holds included. */
  readonly unread: number;
  /** Whether git named the project's files; if not, only those the index knew already are in it. */
  readonly isListed: boolean;
}

// Two sessions may write at once. Each shard is replaced whole, so the last one wins and what it lacks is read again.
function writeShards(projectDir: string, shards: readonly Shard[], changed: ReadonlySet<number>): void {
  for (const shard of changed) {
    const content = { format: FORMAT, files: shards[shard] };
    if (JSON.stringify(content).length < MAX_SHARD_LENGTH) writeState(projectDir, shardName(shard), content);
  }
}

// The edited file and all that the index holds, then others while there is room. So in a large project no edit pushes
// out what is known; only edited files can take it over the limit.
function filesToHold(all: readonly string[], held: ReadonlySet<string>, edited: string): string[] {
  const isKept = (file: string): boolean => file === edited || held.has(file);
  let room = MAX_FILES - all.filter(isKept).length;
  return all.filter((file) => isKept(file) || room-- > 0);
}

// After an edit in a large project, `listed` lacks the files that git does not track yet.
function withHeld(listed: readonly string[] | undefined, held: string[], edited: string): readonly string[] {
  if (listed === undefined) return held;
  return edited !== '' && listed.length > MAX_FILES ? [...new Set([...listed, ...held])] : listed;
}

/**
 * The index of some `MAX_FILES` of `listed`, if any, with new and changed ones read again for at most `budgetMs`.
 * Those left when the time is up keep their old entry for the duplicate check alone, which reads a file again to name it.
 * Without `listed` it reads nothing, since git may ignore a file by now, and holds what it knew of unchanged files.
 */
export function projectIndex(
  projectDir: string,
  listed: readonly string[] | undefined,
  edited: string,
  budgetMs: number,
): ProjectIndex | undefined {
  if (listed?.length === 0) return undefined;
  const deadline = listed === undefined ? 0 : performance.now() + budgetMs;
  const shards = Array.from({ length: SHARDS }, (_, shard) => readShard(projectDir, shard));
  const held = new Set(shards.flatMap((shard) => Object.keys(shard)));
  const all = withHeld(listed, [...held].filter(languageOf), edited);
  const files = filesToHold(all, held, edited);
  const entries = files.flatMap((file) => {
    const version = versionOf(projectDir, file);
    if (version === undefined) return [];
    const known = shards[shardOf(file)]?.[file];
    const isKnown = known?.[0] === version;
    const isRead = !isKnown && performance.now() < deadline;
    const entry = isRead ? readEntry(projectDir, file, version) : known;
    return [{ file, entry, isRead, isCurrent: isKnown || isRead }];
  });
  const next = shards.map((): Shard => ({}));
  for (const { file, entry } of entries) Object.assign(next[shardOf(file)] ?? {}, { [file]: entry });
  const read = entries.filter(({ isRead }) => isRead).map(({ file }) => file);
  const gone = [...held].filter((file) => !next[shardOf(file)]?.[file]);
  writeShards(projectDir, next, new Set([...read, ...gone].map(shardOf)));
  const current = entries.filter(({ isCurrent }) => isCurrent);
  return {
    functions: entries.flatMap(({ file, entry }) =>
      (entry?.[1] ?? []).map(([name, nameKeys, useKeys]) => ({ file, name, nameKeys, useKeys })),
    ),
    namesBefore: shards[shardOf(edited)]?.[edited]?.[1].map(([name]) => name),
    declared: current.map(({ file, entry }) => [file, entry?.[2] ?? []]),
    unread: all.length - files.length + entries.length - current.length,
    isListed: listed !== undefined,
  };
}
