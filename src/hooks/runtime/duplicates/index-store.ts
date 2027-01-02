import { lstatSync } from 'node:fs';
import path from 'node:path';
import { isRecord } from '../../../core/text.js';
import { gitRunner } from '../../../system/git.js';
import { readProjectFile } from '../../../system/project.js';
import { readJsonState, writeState } from '../state.js';
import { type Declaration, declarationsIn } from './declarations.js';
import { functionsOf, type Language, tokenize } from './functions.js';
import { hashOf, isComparable, type Keys, profileOf } from './profile.js';

// The most source files the index holds, the first ones of {@link sourceFilesOf}.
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
 * The project's source files, as git lists them: tracked or new, never an ignored one, which may be private.
 * The edited file comes first, then the ones in its top folder. None without git, since nothing else says what is ignored.
 */
export function sourceFilesOf(projectDir: string, edited: string): string[] {
  const git = gitRunner(projectDir, 1000, 16_000_000);
  const listed = git?.('ls-files -z --cached --others --exclude-standard'.split(' '));
  if (listed?.status !== 0) return [];
  const files = [...new Set(listed.stdout.split('\0'))].filter(languageOf);
  const top = edited.slice(0, edited.indexOf('/') + 1);
  const isNear = (file: string): number => Number(file === edited) + Number(file.startsWith(top));
  return files.sort((a, b) => isNear(b) - isNear(a));
}

// What tells one version of a file from the next, its size and change time; undefined for a link or no file. No archive
// and no checkout can set a change time, so an index that came with the project never fits.
function versionOf(projectDir: string, relative: string): string | undefined {
  const stats = lstatSync(path.join(projectDir, relative), { throwIfNoEntry: false });
  return stats?.isFile() === true ? `${String(stats.size)} ${String(stats.ctimeMs)}` : undefined;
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
// State over 1 MB is not read back, so the index is split by path into parts that stay under it.
const SHARDS = 24;
const MAX_SHARD_LENGTH = 1_000_000;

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

// A shard that is missing, damaged or of another format counts as empty, and is written again.
function readShard(projectDir: string, shard: number): Shard {
  const stored = readJsonState(projectDir, shardName(shard));
  const files = isRecord(stored) && stored.format === FORMAT ? stored.files : undefined;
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
}

// Two sessions may write at once. Each shard is replaced whole, so the last one wins and what it lacks is read again.
function writeShards(projectDir: string, shards: readonly Shard[], changed: ReadonlySet<number>): void {
  for (const shard of changed) {
    const text = JSON.stringify({ format: FORMAT, files: shards[shard] });
    if (text.length < MAX_SHARD_LENGTH) writeState(projectDir, shardName(shard), text);
  }
}

/**
 * The index of the first `MAX_FILES` of `listed`, with new and changed files read again for at most `budgetMs`.
 * Those left when the time is up keep their old entry for the duplicate check alone, which reads a file again before it
 * names it. A file that is gone loses its entry.
 */
export function projectIndex(
  projectDir: string,
  listed: readonly string[],
  edited: string,
  budgetMs: number,
): ProjectIndex {
  const deadline = performance.now() + budgetMs;
  const files = listed.slice(0, MAX_FILES);
  const shards = Array.from({ length: SHARDS }, (_, shard) => readShard(projectDir, shard));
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
  const changed = new Set(entries.filter(({ isRead }) => isRead).map(({ file }) => shardOf(file)));
  // Past the limit another edit brings other files, so a file that is missing then need not be gone.
  const isWhole = files.length === listed.length;
  for (const [shard, before] of shards.entries()) {
    const isGone = (file: string): boolean => !Object.hasOwn(next[shard] ?? {}, file);
    if (isWhole && Object.keys(before).some(isGone)) changed.add(shard);
  }
  writeShards(projectDir, next, changed);
  const current = entries.filter(({ isCurrent }) => isCurrent);
  return {
    functions: entries.flatMap(({ file, entry }) =>
      (entry?.[1] ?? []).map(([name, nameKeys, useKeys]) => ({ file, name, nameKeys, useKeys })),
    ),
    namesBefore: shards[shardOf(edited)]?.[edited]?.[1].map(([name]) => name),
    declared: current.map(({ file, entry }) => [file, entry?.[2] ?? []]),
    unread: listed.length - files.length + entries.length - current.length,
  };
}
