import { gitRunner, unsafeForStatus } from '../../system/git.js';

/**
 * The longest that git's calls for one look at the project, or for the note of a commit, take together. Even when git
 * hangs, a hook then answers well inside its 10-second timeout and is not killed.
 */
export const GIT_BUDGET_MS = 3000;
// The space-separated fields before the path in each porcelain v2 record kind; a path may hold spaces.
const FIELDS_BEFORE_PATH: Readonly<Record<string, number>> = { '1': 8, '2': 9, u: 10, '?': 1, '!': 1 };

/** One path `git status` lists, relative to the project. */
export interface StatusEntry {
  /** The porcelain v2 record as git wrote it, with the path from the repository's root. */
  readonly record: string;
  readonly path: string;
  /** The path a renamed or copied file came from. */
  readonly from: string | undefined;
}

/** What `git status` says about the project folder. What only the snapshot needs, it reads from the records itself. */
export interface ProjectStatus {
  /** The commit HEAD names, or undefined before the first commit. */
  readonly head: string | undefined;
  readonly entries: readonly StatusEntry[];
  readonly records: readonly string[];
}

/** What the first record that starts with `header` says after it, or undefined when that is `none`. */
export function headerValue(records: readonly string[], header: string, none: string): string | undefined {
  const value = records.find((record) => record.startsWith(header))?.slice(header.length);
  return value === none ? undefined : value;
}

function pathAfter(record: string, fields: number): string | undefined {
  const words = record.split(' ');
  return words.length > fields ? words.slice(fields).join(' ') : undefined;
}

// Porcelain paths start at the repository's root; the project may be a folder inside it.
function entryOf(record: string, from: string | undefined, prefix: string): StatusEntry | undefined {
  const fields = FIELDS_BEFORE_PATH[record.slice(0, 1)];
  const file = fields === undefined || record.slice(1, 2) !== ' ' ? undefined : pathAfter(record, fields);
  if (file === undefined) return undefined;
  const inProject = (name: string): string => (name.startsWith(prefix) ? name.slice(prefix.length) : name);
  return { record, path: inProject(file), from: from === undefined ? from : inProject(from) };
}

function entriesOf(records: readonly string[], prefix: string): StatusEntry[] {
  const entries: StatusEntry[] = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index] ?? '';
    const from = record.startsWith('2 ') ? records[index + 1] : undefined;
    if (from !== undefined) index += 1;
    const entry = entryOf(record, from, prefix);
    if (entry !== undefined) entries.push(entry);
  }
  return entries;
}

/** Reads `git status --porcelain=v2 -z --branch` output, with paths made relative to the project by `prefix`. */
export function parseStatus(stdout: string, prefix: string): ProjectStatus {
  const records = stdout.split('\0');
  return {
    head: headerValue(records, '# branch.oid ', '(initial)'),
    entries: entriesOf(records, prefix),
    records,
  };
}

/**
 * `git status` of the project folder alone, with untracked files only when asked.
 * Undefined when git cannot say within 3 seconds: no git, no repository, or a failure.
 * Also undefined when the repository's own config could make status run or fetch something: {@link unsafeForStatus}.
 */
export function projectStatus(
  projectDir: string,
  untracked: boolean,
  git = gitRunner(projectDir, GIT_BUDGET_MS),
): ProjectStatus | undefined {
  const prefix = git?.(['rev-parse', '--show-prefix']);
  if (git === undefined || prefix?.status !== 0 || unsafeForStatus(git) !== false) return undefined;
  const files = untracked ? 'normal' : 'no';
  // Submodules are ignored because the config check above does not see theirs.
  const status = git(
    `status --porcelain=v2 -z --branch --ignore-submodules=all --untracked-files=${files} -- .`.split(' '),
  );
  return status.status === 0 ? parseStatus(status.stdout, prefix.stdout.replace(/\r?\n$/, '')) : undefined;
}

/** The changed files that `isWork` counts, in an order that is the same on every OS and locale. */
export function changedFiles(status: ProjectStatus, isWork: (file: string) => boolean): string[] {
  return status.entries
    .map((entry) => entry.path)
    .filter(isWork)
    .sort();
}
