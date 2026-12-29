import { lstatSync } from 'node:fs';
import path from 'node:path';
import { isRecord } from '../../../core/text.js';
import { gitRunner } from '../git.js';
import { readProjectFile } from '../project.js';
import { readState, writeState } from '../state.js';
import { functionsIn, type Language } from './functions.js';
import { hashOf, isComparable, type Keys, profileOf } from './profile.js';

// The most source files the index holds; past it, the edited file comes first, then the ones in its top folder.
const MAX_FILES = 3000;
const MAX_FILE_BYTES = 200_000;
// No one writes a line this long; a bundler or generator does.
const MAX_LINE = 1000;

// Folders of generated or outside code and of tests, and every hidden folder, the kit's own state among them.
const SKIPPED_FOLDER =
  /(?:^|\/)(?:\.[^/]*|node_modules|bower_components|vendor|third_party|dist|build|out|target|coverage|_*generated_*|__pycache__|venv|env|site-packages|migrations|_*tests?_*|__mocks__|spec|e2e|fixtures|examples)\//i;
// Declarations, bundles, generated files, tests, and files named for the secrets they hold.
const SKIPPED_FILE =
  /(?:\.d\.[cm]?ts|\.min\.[cm]?js|[._-](?:generated|gen|test|spec|stories)\.\w+|_pb2(?:_grpc)?\.py|(?:^|\/)(?:test_[^/]*|conftest|secrets?|credentials?)\.\w+)$/i;
const GENERATED_MARK = /@generated|DO NOT EDIT|auto-?generated/i;

/** The language the duplicate checker reads a file as, or undefined for one it leaves alone. */
export function languageOf(relative: string): Language | undefined {
  if (SKIPPED_FOLDER.test(relative) || SKIPPED_FILE.test(relative)) return undefined;
  if (/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(relative)) return 'js';
  return /\.py$/i.test(relative) ? 'py' : undefined;
}

/**
 * The project's source files, as git lists them: tracked or new, never an ignored one, which may be private or
 * generated. None without git, since nothing else says what is ignored.
 */
export function sourceFilesOf(projectDir: string, edited: string): string[] {
  const git = gitRunner(projectDir, 1000, 16_000_000);
  const listed = git?.('ls-files -z --cached --others --exclude-standard'.split(' '));
  if (listed?.status !== 0) return [];
  const files = [...new Set(listed.stdout.split('\0'))].filter((file) => languageOf(file) !== undefined);
  const top = edited.slice(0, edited.indexOf('/') + 1);
  const isNear = (file: string): number => Number(file === edited) + Number(file.startsWith(top));
  return files.sort((a, b) => isNear(b) - isNear(a)).slice(0, MAX_FILES);
}

// What tells one version of a file from the next, its size and modification time; undefined for a link or no file.
function versionOf(projectDir: string, relative: string): string | undefined {
  const stats = lstatSync(path.join(projectDir, relative), { throwIfNoEntry: false });
  return stats?.isFile() === true ? `${String(stats.size)} ${String(stats.mtimeMs)}` : undefined;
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

const shardName = (shard: number): string => `duplicates/index-${String(shard)}.json`;
const shardOf = (file: string): number => hashOf(file) % SHARDS;

const isEntry = (value: unknown): boolean =>
  Array.isArray(value) &&
  Array.isArray(value[1]) &&
  value[1].every((item: unknown) => Array.isArray(item) && Array.isArray(item[1]) && Array.isArray(item[2]));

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
  return [
    version,
    functionsIn(readSource(projectDir, file), language).map((code) => {
      const profile = profileOf(code, language);
      const keys = isComparable(profile)
        ? ([profile.nameKeys, profile.useKeys] as const)
        : ([[], []] as const);
      return [code.name, ...keys];
    }),
  ];
}

/** The project's functions, and the names the edited file held before this edit, undefined where the index has no entry. */
export interface ProjectIndex {
  readonly functions: readonly IndexedFunction[];
  readonly namesBefore: readonly string[] | undefined;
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
  return { functions, namesBefore: shards[shardOf(edited)]?.[edited]?.[1].map(([name]) => name) };
}
