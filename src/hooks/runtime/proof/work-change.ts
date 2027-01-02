import { lstatSync } from 'node:fs';
import path from 'node:path';
import { type Git, gitRunner } from '../../../system/git.js';
import {
  changedFiles,
  GIT_BUDGET_MS,
  type ProjectStatus,
  projectStatus,
  type StatusEntry,
} from '../git-status.js';

// How much of git's time may pass until a stop knows what changed. Who waits on a slow git should not wait the whole time.
const LISTING_MS = 1800;
// Far more files than a person adds by hand: an unignored folder of libraries must not slow the stop down.
const MOST_NEW_FILES = 2000;
/** How many characters of names one command gets: Windows starts none with more than 32,767 in all. */
const MOST_NAMES = 20_000;

/** The work files that differ from HEAD, and when they were last saved. */
export interface WorkChange {
  readonly projectDir: string;
  /** Undefined before the first commit. */
  readonly head: string | undefined;
  /** The files as git status lists them, where a new folder is one entry. */
  readonly files: readonly string[];
  readonly tracked: readonly string[];
  /** The new files, those inside new folders too. */
  readonly untracked: readonly string[];
  /** The newest save, in milliseconds; 0 when nothing changed. */
  readonly savedAt: number;
  /** The same without the files that are gone, whose time is only a guess. */
  readonly keptAt: number;
  /** git for what else is asked about the change. */
  readonly git: Git | undefined;
  /** Of each tracked file that differs from HEAD, the lines added and removed; undefined when git cannot say. */
  readonly counts: () => Counts | undefined;
}
type Counts = ReadonlyMap<string, readonly number[]>;

/** One look at the project, which the parts of a stop share: each question to git once, and one deadline for all. */
export interface Look {
  readonly status: () => ProjectStatus | undefined;
  /** What changed since HEAD among the files `isWork` counts; undefined when git cannot say. */
  readonly change: (isWork: IsWork) => WorkChange | undefined;
  /** Whether git did not list what changed in time. */
  readonly isLate: () => boolean;
  /** Looks anew from here on, as after a test run that may have changed files. */
  readonly renew: () => void;
}

type IsWork = (file: string) => boolean;

/** When a file was last saved, in milliseconds; undefined when it is gone. */
export function timeOf(projectDir: string, file: string): number | undefined {
  try {
    return lstatSync(path.join(projectDir, file), { throwIfNoEntry: false })?.mtimeMs;
  } catch (error) {
    // A file took the place of its folder, for which `throwIfNoEntry: false` still throws.
    if ((error as NodeJS.ErrnoException).code === 'ENOTDIR') return undefined;
    throw error;
  }
}

/**
 * When a file was last saved or removed. One that is gone has no time, but removing it changed the time of its folder,
 * or of the nearest one still there.
 */
export function modifiedAt(projectDir: string, file: string): number {
  return timeOf(projectDir, file) ?? (file === '.' ? 0 : modifiedAt(projectDir, path.posix.dirname(file)));
}

/** The latest of these times, or 0 when there is none. */
export const newest = (times: readonly number[]): number =>
  times.reduce((last, time) => Math.max(last, time), 0);

/** git for one look at a change, with one deadline for all its calls; undefined when there is none. */
export function changeGit(projectDir: string, budgetMs = GIT_BUDGET_MS): Git | undefined {
  // Room for the names of about 100,000 changed files.
  return gitRunner(projectDir, budgetMs, 16_000_000);
}

function inParts(names: readonly string[]): string[][] {
  const parts: string[][] = [];
  let length = Infinity;
  for (const name of names) {
    // A space before each name, and quotes around one that has a space itself.
    length += name.length + 3;
    if (length > MOST_NAMES) {
      parts.push([]);
      length = name.length + 3;
    }
    parts.at(-1)?.push(name);
  }
  return parts;
}

/** What git prints about these files, asked in as many parts as their names need; undefined when git cannot say. */
export function gitAbout(
  git: Git | undefined,
  command: string,
  files: readonly string[],
): string | undefined {
  let text = '';
  for (const part of inParts(files)) {
    const run = git?.([...`--literal-pathspecs ${command} --`.split(' '), ...part]);
    if (run?.status !== 0) return undefined;
    text += run.stdout;
  }
  return text;
}

// git status lists a new folder once, and its own time says nothing about an edit inside it.
function filesIn(git: Git | undefined, entries: readonly string[]): readonly string[] {
  const folders = entries.filter((entry) => entry.endsWith('/'));
  if (folders.length === 0) return entries;
  const listed = gitAbout(git, 'ls-files --others --exclude-standard -z', folders);
  if (listed === undefined) return entries;
  const inside = listed.split('\0').filter((file) => file !== '');
  return [...entries.filter((entry) => !entry.endsWith('/')), ...inside].slice(0, MOST_NEW_FILES);
}

const isNew = ({ record }: StatusEntry): boolean => record.startsWith('?');

/**
 * A diff for which git runs nothing that the repository's own config names. So it must not look into a submodule
 * either, whose config nobody checked.
 */
export const DIFF =
  'diff --no-ext-diff --no-textconv --no-color --no-renames --ignore-submodules=all --relative HEAD';

// All files at once, since git looks through the whole project for each command. A file that is not text has `-` for
// both numbers, which reads as NaN.
function countsIn(git: Git | undefined): Counts | undefined {
  const run = git?.(`${DIFF} --numstat -z -- .`.split(' '));
  if (run?.status !== 0) return undefined;
  const rows = run.stdout.split('\0').map((row) => row.split('\t'));
  return new Map(
    rows.map(([added, removed, ...file]) => [file.join('\t'), [Number(added), Number(removed)]]),
  );
}

function changeIn(
  projectDir: string,
  status: ProjectStatus,
  isWork: IsWork,
  git: Git | undefined,
): Omit<WorkChange, 'counts'> {
  const work = status.entries.filter(({ path: file }) => isWork(file));
  const tracked = work.filter((entry) => !isNew(entry)).map((entry) => entry.path);
  const untracked = filesIn(
    git,
    work.filter(isNew).map((entry) => entry.path),
  ).filter(isWork);
  const left = work.flatMap(({ from }) => (from === undefined ? [] : [from]));
  const changed = [...tracked, ...untracked, ...left];
  return {
    projectDir,
    head: status.head,
    files: changedFiles(status, isWork),
    tracked,
    untracked,
    savedAt: newest(changed.map((file) => modifiedAt(projectDir, file))),
    keptAt: newest(changed.map((file) => timeOf(projectDir, file) ?? 0)),
    git,
  };
}

/** Starts a look at the project. git is asked only once somebody wants to know. */
export function lookAt(projectDir: string): Look {
  const known = new Map<unknown, unknown>();
  const once = <T>(key: unknown, ask: () => T): T => {
    if (!known.has(key)) known.set(key, ask());
    return known.get(key) as T;
  };
  let isLate = false;
  const git = (): Git | undefined => once(changeGit, () => changeGit(projectDir));
  const counts = (): Counts | undefined => once(countsIn, () => countsIn(git()));
  const status = (): ProjectStatus | undefined =>
    once(projectStatus, () => {
      git();
      const lister = changeGit(projectDir, LISTING_MS);
      const found = projectStatus(projectDir, true, lister);
      // Past its time limit, git gives no status to any command.
      isLate = found === undefined && lister?.(['version']).status === null;
      return found;
    });
  const change = (isWork: IsWork): WorkChange | undefined =>
    once(isWork, () => {
      const found = status();
      return found && { ...changeIn(projectDir, found, isWork, git()), counts };
    });
  const renew = (): void => {
    known.clear();
  };
  return { status, change, isLate: () => isLate, renew };
}
