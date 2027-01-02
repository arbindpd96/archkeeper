import { type Dirent, readdirSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../core/brand.js';
import type { IgnoreAnswer, ProjectWalk } from '../core/doctor/view.js';
import { LEFT_OUT_FOLDERS } from '../core/left-out-folders.js';
import { joined } from '../core/paths.js';
import { compareText } from '../core/text.js';
import { type Git, gitRunner, repositoryRoot, unsafeForStatus } from '../system/git.js';
import { realOrUndefined } from '../system/project.js';
import { isOuterGit } from './outer-repository.js';
import { lstatOrUndefined } from './project-files.js';

/** Asks git about some paths of the project, none of which may run through a symlink. */
export type AskIgnored = (paths: readonly string[]) => IgnoreAnswer;

type Answer = Record<keyof IgnoreAnswer, Set<string>>;

const GIT_BUDGET_MS = 5_000;
const GIT_MAX_BYTES = 32 * 1024 * 1024;
// Windows takes 32,767 characters in a command line, macOS 1 MiB with the environment.
const BATCH_CHARACTERS = process.platform === 'win32' ? 24_000 : 100_000;
// check-ignore compares each path with every tracked file, so past this many a list of the tracked ones is faster.
const MANY_PATHS = 100;
// The index of a downloaded project can hold names of any length, and all their folders would fill the memory.
const MOST_FOLDERS = 200_000;
const LONGEST_NAME = 1000;
const CHECK_IGNORE = '-c core.excludesFile= -c core.quotePath=false check-ignore --'.split(' ');
const IN_SUBMODULE = /^fatal: Pathspec '\.\/([^]*)' is in submodule '([^]*)'\s*$/;
const ESCAPED = /\\(?:([0-7]{3})|(.))/g;
const CONTROLS: Readonly<Record<string, string>> = {
  a: '\x07',
  b: '\b',
  t: '\t',
  n: '\n',
  v: '\v',
  f: '\f',
  r: '\r',
};

// Git quotes a name that holds a control character, a quote or a backslash as C does.
function unquoted(line: string): string {
  if (!line.startsWith('"')) return line;
  return line
    .slice(1, -1)
    .replace(ESCAPED, (_, octal: string | undefined, letter: string) =>
      octal === undefined ? (CONTROLS[letter] ?? letter) : String.fromCharCode(Number.parseInt(octal, 8)),
    );
}

function batches(paths: readonly string[]): string[][] {
  const all: string[][] = [];
  let size = Infinity;
  for (const one of paths) {
    size += one.length + 3;
    if (size > BATCH_CHARACTERS) {
      all.push([]);
      size = one.length + 3;
    }
    all.at(-1)?.push(one);
  }
  return all;
}

// The paths in the submodule that git's refusal names, from the repository's root rather than from the project.
function insideSubmodule(batch: readonly string[], stderr: string): string[] {
  const [, asked = '', submodule = ''] = IN_SUBMODULE.exec(stderr) ?? [];
  const segments = asked.split('/').slice(0, -1);
  const folder = segments
    .map((_, index) => segments.slice(0, segments.length - index).join('/'))
    .find((one) => `/${submodule}`.endsWith(`/${one}`));
  return folder === undefined ? [] : batch.filter((one) => one.startsWith(`${folder}/`));
}

// Git on macOS composes the names it is given; elsewhere the two forms of a name are two files.
function asGitNames(one: string): string {
  return process.platform === 'darwin' ? one.normalize() : one;
}

// An echo that matches none of the paths asked leaves in doubt every path that no echo matched.
function placeAnswers(batch: readonly string[], stdout: string, answer: Answer): void {
  const lines = stdout.split('\n').filter((line) => line !== '');
  const echoed = new Set(lines.map((line) => unquoted(line).slice(2)).map(asGitNames));
  const known = new Set(batch.map(asGitNames));
  const inDoubt = [...echoed].some((one) => !known.has(one));
  for (const one of batch) {
    if (echoed.has(asGitNames(one))) answer.ignored.add(one);
    else if (inDoubt) answer.unanswered.add(one);
  }
}

// Git answers nothing for a batch that holds a path it refuses. If it names a submodule, the paths in that are taken
// out. Otherwise the batch is halved until the refused path is alone.
function askBatch(git: Git, batch: readonly string[], answer: Answer): void {
  if (batch.length === 0) return;
  const run = git([...CHECK_IGNORE, ...batch.map((one) => `./${one}`)]);
  if (run.status === 0 || run.status === 1) {
    placeAnswers(batch, run.stdout, answer);
    return;
  }
  const inside = insideSubmodule(batch, run.stderr);
  for (const one of inside) answer.inSubmodule.add(one);
  if (inside.length > 0) {
    askBatch(
      git,
      batch.filter((one) => !answer.inSubmodule.has(one)),
      answer,
    );
  } else if (run.status === null || batch.length === 1) {
    for (const one of batch) answer.unanswered.add(one);
  } else {
    const half = batch.length >> 1;
    askBatch(git, batch.slice(0, half), answer);
    askBatch(git, batch.slice(half), answer);
  }
}

// Whether git would read its ignore rules from the repository alone. A hostile one can point elsewhere:
// `core.worktree` can name any folder, and `.git/info/exclude` can be a link to any file.
function readsOnlyRepository(git: Git, rootReal: string, repository: string): boolean {
  const run = git('rev-parse --show-toplevel --git-path info/exclude'.split(' '));
  const [top = '', named = ''] = run.status === 0 ? run.stdout.split(/\r?\n/) : [];
  if (named === '' || realOrUndefined(top) !== repository) return false;
  const exclude = path.resolve(rootReal, named);
  const gitFolder = realOrUndefined(path.join(exclude, '../..'));
  const real = realOrUndefined(exclude);
  if (gitFolder === undefined) return false;
  if (real === undefined) return true;
  return real === path.join(gitFolder, 'info/exclude') && lstatOrUndefined(real)?.isFile() === true;
}

// Only the time git itself takes counts, since doctor runs hooks and programs between two questions.
function timedGit(rootReal: string): Git | undefined {
  if (isOuterGit(rootReal) || gitRunner(rootReal) === undefined) return undefined;
  let left = GIT_BUDGET_MS;
  return (args) => {
    const start = Date.now();
    const ran = gitRunner(rootReal, left, GIT_MAX_BYTES)?.(args);
    left -= Date.now() - start;
    return ran ?? { status: null, stdout: '', stderr: '' };
  };
}

function safeGit(rootReal: string, repository: string): Git | undefined {
  const git = timedGit(rootReal);
  if (git === undefined || unsafeForStatus(git) !== false) return undefined;
  return readsOnlyRepository(git, rootReal, repository) ? git : undefined;
}

// The folders that hold a tracked file, which git never calls ignored. None when git gives no list. Git is asked about a
// folder that the limits leave out.
function trackedFolders(git: Git): Set<string> {
  const listed = git(['ls-files', '-z']);
  const all = new Set<string>();
  for (const file of listed.status === 0 ? listed.stdout.split('\0') : []) {
    if (all.size > MOST_FOLDERS || file.length > LONGEST_NAME) continue;
    for (let one = path.posix.dirname(file); one !== '.' && !all.has(one); one = path.posix.dirname(one)) {
      all.add(one);
    }
  }
  return all;
}

/**
 * Asks git which paths of the project the repository's own ignore files ignore, without the user's global one.
 * Every path is unanswered where the repository's config is unsafe, and once git has used its 5 seconds for all calls.
 * Outside a repository nothing is ignored, and no git runs.
 */
export function ignoreAsker(rootReal: string): AskIgnored {
  const repository = repositoryRoot(rootReal);
  const git = repository === undefined ? undefined : safeGit(rootReal, repository);
  let tracked: ReadonlySet<string> | undefined;
  const isOpen = (one: string): boolean => tracked?.has(one) !== true;
  return (paths) => {
    const answer: Answer = { ignored: new Set(), inSubmodule: new Set(), unanswered: new Set() };
    if (git !== undefined && paths.length > MANY_PATHS) tracked ??= trackedFolders(git);
    if (git !== undefined) for (const batch of batches(paths.filter(isOpen))) askBatch(git, batch, answer);
    else if (repository !== undefined) for (const one of paths) answer.unanswered.add(one);
    return answer;
  };
}

function entriesOf(absolute: string): Dirent[] | undefined {
  try {
    return readdirSync(absolute, { withFileTypes: true });
  } catch {
    return undefined;
  }
}

// The folders git does not ignore. `foreign` holds the submodules and the folders in them, where git gives no answer.
function unignored(ask: AskIgnored, foreign: Set<string>): (folders: readonly string[]) => string[] {
  const top = ask(['']);
  if (top.ignored.has('') || top.unanswered.has('')) return (folders) => [...folders];
  return (folders) => {
    for (const folder of folders) if (foreign.has(path.posix.dirname(folder))) foreign.add(folder);
    const { ignored, inSubmodule } = ask(folders.filter((folder) => !foreign.has(folder)));
    for (const folder of inSubmodule) foreign.add(folder);
    return folders.filter((folder) => !ignored.has(folder));
  };
}

function isLeftOut(name: string): boolean {
  return name === '.git' || name === BRAND.stateDir || LEFT_OUT_FOLDERS.has(name);
}

/**
 * Walks the project level by level, so that git is asked once a level, up to `maxEntries` entries.
 * A submodule is walked whole, and so is a project that lies in an ignored folder itself.
 */
export function walkProject(rootReal: string, ask: AskIgnored, maxEntries: number): ProjectWalk {
  const foreign = new Set<string>();
  const kept = unignored(ask, foreign);
  const files: string[] = [];
  const unread: string[] = [];
  let visited = 0;
  const visit = (folder: string): string[] => {
    const entries = entriesOf(path.join(rootReal, folder));
    if (entries === undefined) unread.push(folder);
    if (folder !== '' && entries?.some(({ name }) => name === '.git') === true) foreign.add(folder);
    const within = (entries ?? []).slice(0, maxEntries - visited);
    visited += entries?.length ?? 0;
    const pathOf = ({ name }: Dirent): string => joined(folder, name);
    files.push(...within.filter((entry) => entry.isFile()).map(pathOf));
    return within.filter((entry) => entry.isDirectory() && !isLeftOut(entry.name)).map(pathOf);
  };
  let level = [''];
  while (level.length > 0 && visited <= maxEntries) {
    const below: string[] = [];
    for (const folder of level) {
      if (visited > maxEntries) break;
      below.push(...visit(folder));
    }
    level = visited > maxEntries ? [] : kept(below);
  }
  return { files: files.sort(compareText), capped: visited > maxEntries, unread: unread.sort(compareText) };
}
