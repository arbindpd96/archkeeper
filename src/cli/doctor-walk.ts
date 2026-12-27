import { type Dirent, readdirSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../core/brand.js';
import type { ProjectWalk } from '../core/doctor/view.js';
import { LEFT_OUT_FOLDERS } from '../core/map-seed.js';
import { compareText } from '../core/text.js';
import { type Git, gitRunner, unsafeForStatus } from '../hooks/runtime/git.js';

/** What git says of the paths it is asked about: the ignored ones, and those in a submodule, whose own files say. */
export interface IgnoreAnswer {
  readonly ignored: Set<string>;
  readonly inSubmodule: Set<string>;
}

/** Asks git about some paths: nothing is ignored outside a repository; undefined when git cannot be asked. */
export type AskIgnored = (paths: readonly string[]) => IgnoreAnswer | undefined;

const GIT_BUDGET_MS = 5_000;
const GIT_MAX_BYTES = 32 * 1024 * 1024;
// Windows takes 32,767 characters in a command line, macOS 1 MiB with the environment.
const BATCH_CHARACTERS = process.platform === 'win32' ? 24_000 : 100_000;
const CHECK_IGNORE = '-c core.excludesFile= -c core.quotePath=false check-ignore --'.split(' ');
const IN_SUBMODULE = /^fatal: Pathspec '\.\/([^]*)' is in submodule '([^]*)'\s*$/;
const NO_REPOSITORY = 'fatal: not a git repository';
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

// The part of the path that is the submodule, which git names from the repository's root, not from the project.
function submoduleOf(stderr: string): string | undefined {
  const [, asked = '', submodule = ''] = IN_SUBMODULE.exec(stderr) ?? [];
  const segments = asked.split('/');
  return segments
    .map((_, index) => segments.slice(0, segments.length - index).join('/'))
    .find((folder) => folder !== '' && `/${submodule}`.endsWith(`/${folder}`));
}

// Git answers nothing for a batch with a path in a submodule, so those paths are taken out and the rest asked again.
function askBatch(git: Git, batch: readonly string[], answer: IgnoreAnswer): boolean {
  let left = batch;
  while (left.length > 0) {
    const run = git([...CHECK_IGNORE, ...left.map((one) => `./${one}`)]);
    if (run.status === 0 || run.status === 1) {
      const lines = run.stdout.split('\n').filter((line) => line !== '');
      for (const line of lines) answer.ignored.add(unquoted(line).slice(2));
      return true;
    }
    if (run.status === null) return false;
    if (run.stderr.startsWith(NO_REPOSITORY)) return true;
    const submodule = submoduleOf(run.stderr);
    if (submodule === undefined) return false;
    for (const one of left) if (one.startsWith(`${submodule}/`)) answer.inSubmodule.add(one);
    left = left.filter((one) => !answer.inSubmodule.has(one));
  }
  return true;
}

/**
 * Asks git which paths of the project the repository's own ignore files ignore (#42): `check-ignore` with no global
 * ignore file, through the hardened runner, and never in a repository whose config sets a filter program or a promisor
 * remote. The paths must not run through a symlink. The calls of one asker share a 5-second budget.
 */
export function ignoreAsker(rootReal: string): AskIgnored {
  const git = gitRunner(rootReal, GIT_BUDGET_MS, GIT_MAX_BYTES);
  if (git === undefined || unsafeForStatus(git) !== false) return () => undefined;
  return (paths) => {
    const answer: IgnoreAnswer = { ignored: new Set(), inSubmodule: new Set() };
    return batches(paths).every((batch) => askBatch(git, batch, answer)) ? answer : undefined;
  };
}

function entriesOf(absolute: string): Dirent[] | undefined {
  try {
    return readdirSync(absolute, { withFileTypes: true });
  } catch {
    return undefined;
  }
}

// The folders git does not ignore; it is not asked again below a submodule's top folders, as it cannot say there.
function unignored(ask: AskIgnored): (folders: readonly string[]) => string[] {
  if (ask([''])?.ignored.has('') !== false) return (folders) => [...folders];
  const foreign = new Set<string>();
  return (folders) => {
    for (const folder of folders) if (foreign.has(path.posix.dirname(folder))) foreign.add(folder);
    const answer = ask(folders.filter((folder) => !foreign.has(folder)));
    for (const folder of answer?.inSubmodule ?? []) foreign.add(folder);
    return folders.filter((folder) => answer?.ignored.has(folder) !== true);
  };
}

function isLeftOut(name: string): boolean {
  return name === '.git' || name === BRAND.stateDir || LEFT_OUT_FOLDERS.has(name);
}

/**
 * Walks the project level by level, so that git is asked once a level, until it has visited `maxEntries` entries. A
 * project that lies in an ignored folder itself is walked whole, and so is a submodule.
 */
export function walkProject(rootReal: string, maxEntries: number): ProjectWalk {
  const ask = ignoreAsker(rootReal);
  const kept = unignored(ask);
  const files: string[] = [];
  const unread: string[] = [];
  let visited = 0;
  const visit = (folder: string): string[] => {
    const entries = entriesOf(path.join(rootReal, folder));
    if (entries === undefined) unread.push(folder);
    const within = (entries ?? []).slice(0, maxEntries - visited);
    visited += entries?.length ?? 0;
    const pathOf = ({ name }: Dirent): string => (folder === '' ? name : `${folder}/${name}`);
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
