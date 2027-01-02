import { lstatSync } from 'node:fs';
import path from 'node:path';
import { type Git, gitRunner } from '../../../system/git.js';
import { changedFiles, projectStatus, type StatusEntry } from '../git-status.js';

/** The longest that git's calls for one look at a change, or for the note of a commit, take together. */
export const GIT_BUDGET_MS = 3000;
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
}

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
export function changeGit(projectDir: string): Git | undefined {
  return gitRunner(projectDir, GIT_BUDGET_MS);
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
export function gitAbout(projectDir: string, command: string, files: readonly string[]): string | undefined {
  const git = changeGit(projectDir);
  let text = '';
  for (const part of inParts(files)) {
    const run = git?.([...`--literal-pathspecs ${command} --`.split(' '), ...part]);
    if (run?.status !== 0) return undefined;
    text += run.stdout;
  }
  return text;
}

// git status lists a new folder once, and its own time says nothing about an edit inside it.
function filesIn(projectDir: string, entries: readonly string[]): readonly string[] {
  const folders = entries.filter((entry) => entry.endsWith('/'));
  if (folders.length === 0) return entries;
  const listed = gitAbout(projectDir, 'ls-files --others --exclude-standard -z', folders);
  if (listed === undefined) return entries;
  const inside = listed.split('\0').filter((file) => file !== '');
  return [...entries.filter((entry) => !entry.endsWith('/')), ...inside].slice(0, MOST_NEW_FILES);
}

const isNew = ({ record }: StatusEntry): boolean => record.startsWith('?');

/** What changed since HEAD among the files `isWork` counts; undefined when git cannot say. */
export function workChange(projectDir: string, isWork: (file: string) => boolean): WorkChange | undefined {
  const status = projectStatus(projectDir, true);
  if (status === undefined) return undefined;
  const work = status.entries.filter(({ path: file }) => isWork(file));
  const tracked = work.filter((entry) => !isNew(entry)).map((entry) => entry.path);
  const untracked = filesIn(
    projectDir,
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
  };
}
