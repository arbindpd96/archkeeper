import { lstatSync } from 'node:fs';
import path from 'node:path';
import { gitRunner } from '../git.js';
import { readProjectFile } from '../project.js';
import type { Language } from './tokens.js';

const LANGUAGES: Readonly<Record<string, Language>> = {
  '.ts': 'js',
  '.tsx': 'js',
  '.mts': 'js',
  '.cts': 'js',
  '.js': 'js',
  '.jsx': 'js',
  '.mjs': 'js',
  '.cjs': 'js',
  '.py': 'py',
};
const GIT_BUDGET_MS = 1000;
const GIT_MAX_BYTES = 16_000_000;
/** The most source files the index holds; past it, the ones nearest the edited file count. */
export const MAX_FILES = 5000;
const MAX_FILE_BYTES = 200_000;
// No one writes a line this long; a bundler or generator does.
const MAX_LINE = 1000;

// Folders of generated or outside code and of tests, and every hidden folder, the kit's own state among them.
const SKIPPED_FOLDER =
  /(?:^|\/)(?:\.[^/]*|node_modules|bower_components|vendor|third_party|dist|build|out|target|coverage|generated|__generated__|__pycache__|venv|env|site-packages|migrations|tests?|__tests__|__mocks__|spec|e2e|fixtures|examples)\//i;
// Declarations, bundles, generated files, tests, and files named for the secrets they hold.
const SKIPPED_FILE =
  /(?:\.d\.[cm]?ts|\.min\.[cm]?js|[._-](?:generated|gen|test|spec|stories)\.\w+|_pb2(?:_grpc)?\.py|(?:^|\/)(?:test_[^/]*|conftest)\.py|(?:^|\/)(?:secrets?|credentials?)\.\w+)$/i;
const GENERATED_MARK = /@generated|DO NOT EDIT|auto-?generated/i;

/** The language the duplicate checker reads a file as, or undefined for one it leaves alone. */
export function languageOf(relative: string): Language | undefined {
  if (SKIPPED_FOLDER.test(relative) || SKIPPED_FILE.test(relative)) return undefined;
  return LANGUAGES[path.posix.extname(relative).toLowerCase()];
}

function sharedFolders(left: string, right: string): number {
  const others = right.split('/');
  const parts = left.split('/');
  const differs = parts.findIndex((part, index) => part !== others[index]);
  return differs === -1 ? parts.length : differs;
}

/**
 * The project's source files, as git lists them: tracked or new, never an ignored one, which may be private or
 * generated. Undefined without git, since nothing else says what is ignored.
 */
export function sourceFilesOf(projectDir: string, edited: string): string[] | undefined {
  const git = gitRunner(projectDir, GIT_BUDGET_MS, GIT_MAX_BYTES);
  const listed = git?.('ls-files -z --cached --others --exclude-standard'.split(' '));
  if (listed?.status !== 0) return undefined;
  const files = [...new Set(listed.stdout.split('\0'))].filter((file) => languageOf(file) !== undefined);
  if (files.length <= MAX_FILES) return files;
  const nearness = new Map(files.map((file) => [file, sharedFolders(file, edited)]));
  return files.sort((a, b) => (nearness.get(b) ?? 0) - (nearness.get(a) ?? 0)).slice(0, MAX_FILES);
}

/** What tells one version of a file from the next: its size and modification time. */
export function versionOf(projectDir: string, relative: string): string | undefined {
  try {
    const stats = lstatSync(path.join(projectDir, relative));
    return stats.isFile() ? `${String(stats.size)} ${String(stats.mtimeMs)}` : undefined;
  } catch {
    return undefined;
  }
}

function hasLongLine(text: string): boolean {
  let start = 0;
  while (start < text.length) {
    const newline = text.indexOf('\n', start);
    const end = newline === -1 ? text.length : newline;
    if (end - start > MAX_LINE) return true;
    start = end + 1;
  }
  return false;
}

/** A source file's text, or undefined when it is a link, too large, outside the project, or looks generated. */
export function readSource(projectDir: string, relative: string): string | undefined {
  const read = readProjectFile(projectDir, relative, MAX_FILE_BYTES);
  if (!('text' in read) || hasLongLine(read.text)) return undefined;
  return GENERATED_MARK.test(read.text.slice(0, 500)) ? undefined : read.text;
}
