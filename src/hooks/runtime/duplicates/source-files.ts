import { lstatSync } from 'node:fs';
import path from 'node:path';
import { gitRunner } from '../git.js';
import { readProjectFile } from '../project.js';
import type { Language } from './tokens.js';

// The most source files the index holds; past it, the ones in the edited file's top folder come first.
const MAX_FILES = 3000;
const MAX_FILE_BYTES = 200_000;
// No one writes a line this long; a bundler or generator does.
const MAX_LINE = 1000;

// Folders of generated or outside code and of tests, and every hidden folder, the kit's own state among them.
const SKIPPED_FOLDER =
  /(?:^|\/)(?:\.[^/]*|node_modules|bower_components|vendor|third_party|dist|build|out|target|coverage|(?:__)?generated(?:__)?|__pycache__|venv|env|site-packages|migrations|(?:__)?tests?(?:__)?|__mocks__|spec|e2e|fixtures|examples)\//i;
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
  const isNear = (file: string): number => Number(file.startsWith(top));
  return files.length > MAX_FILES ? files.sort((a, b) => isNear(b) - isNear(a)).slice(0, MAX_FILES) : files;
}

/** What tells one version of a file from the next, its size and modification time; undefined for a link or no file. */
export function versionOf(projectDir: string, relative: string): string | undefined {
  const stats = lstatSync(path.join(projectDir, relative), { throwIfNoEntry: false });
  return stats?.isFile() === true ? `${String(stats.size)} ${String(stats.mtimeMs)}` : undefined;
}

/** A source file's text, or '' when it is a link, too large, outside the project, or looks generated. */
export function readSource(projectDir: string, relative: string): string {
  const read = readProjectFile(projectDir, relative, MAX_FILE_BYTES);
  if (!('text' in read) || GENERATED_MARK.test(read.text.slice(0, 500))) return '';
  return read.text.split('\n').some((line) => line.length > MAX_LINE) ? '' : read.text;
}
