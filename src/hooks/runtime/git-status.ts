import { gitRunner, unsafeForStatus } from '../../system/git.js';

// One deadline for every git call of a status read, so a hook ends well inside its 10-second timeout even when git
// hangs, and lets the action go on by itself instead of being killed.
const GIT_BUDGET_MS = 3000;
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
 * `git status` of the project folder alone, untracked files included only when asked, through the hardened
 * runner. Undefined when git is missing, the folder is in no repository, git fails or its calls take over 3 seconds
 * in all, or the repository's own config sets a filter program or a promisor remote, which status would run or fetch
 * from.
 */
export function projectStatus(projectDir: string, untracked: boolean): ProjectStatus | undefined {
  const git = gitRunner(projectDir, GIT_BUDGET_MS);
  const prefix = git?.(['rev-parse', '--show-prefix']);
  if (git === undefined || prefix?.status !== 0 || unsafeForStatus(git) !== false) return undefined;
  const files = untracked ? 'normal' : 'no';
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
