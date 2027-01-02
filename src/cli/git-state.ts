import path from 'node:path';
import { gitRunner, unsafeForStatus } from '../system/git.js';

const LIST_BUDGET_MS = 5_000;
const LIST_MAX_BYTES = 32 * 1024 * 1024;
const FOLDER_PEEK_BYTES = 4096;

/**
 * What git says about a project folder; `unknown` when it gives no answer.
 * `filters` is a repository whose own config could start a program or fetch, so init does not ask git about it.
 */
export type GitState = 'clean' | 'dirty' | 'not-a-repo' | 'ignored' | 'unknown' | 'filters';

/**
 * Asks git, with no shell and no network, whether it can show and undo what init changes in `root`.
 * Only that folder counts, not a change elsewhere in a monorepo, and submodules are not looked into.
 */
export function gitState(root: string): GitState {
  const git = gitRunner(root);
  if (git === undefined) return 'unknown';
  const unsafe = unsafeForStatus(git);
  if (unsafe !== false) return unsafe === true ? 'filters' : 'unknown';
  const status = git(['status', '--porcelain', '--ignore-submodules=all', '--', '.']);
  if (status.status !== 0) return /not a git repository/i.test(status.stderr) ? 'not-a-repo' : 'unknown';
  if (status.stdout.trim() !== '') return 'dirty';
  const ignored = git(['check-ignore', '-q', '--', '.']).status;
  if (ignored === 0) return 'ignored';
  return ignored === 1 ? 'clean' : 'unknown';
}

/** Whose rule makes git ignore a file: a `.gitignore` of the project, or a list that only this person has. */
export type IgnoredBy = 'project' | 'person';

/**
 * Whose rule makes git ignore `file` of `root`, undefined when git tracks or sees it or gives no answer. Git names a
 * `.gitignore` of the repository by its path inside it, and the global list, which may have the same name, in full.
 */
export function ignoredBy(root: string, file: string): IgnoredBy | undefined {
  const asked = gitRunner(root)?.(['-c', 'core.quotePath=false', 'check-ignore', '-v', '--', file]);
  const [, source, pattern] = /^(.+?):\d+:(.*)\t/.exec(asked?.status === 0 ? asked.stdout : '') ?? [];
  if (source === undefined || pattern?.startsWith('!') === true) return undefined;
  return !path.isAbsolute(source) && path.basename(source) === '.gitignore' ? 'project' : 'person';
}

// `--stage` prints `<mode> <object> <stage>\t<path>`; a gitlink, mode 160000, is a submodule, which is a folder.
function stagedPath(entry: string): string {
  const file = entry.slice(entry.indexOf('\t') + 1);
  return entry.startsWith('160000 ') ? `${file}/` : file;
}

/**
 * The files git tracks in `root`, relative to it; undefined when git gives no answer or the list is too large.
 * A submodule ends with `/`. Only the index is read, so git runs no filter program and fetches nothing.
 */
export function trackedFiles(root: string): string[] | undefined {
  const listed = gitRunner(root, LIST_BUDGET_MS, LIST_MAX_BYTES)?.(['ls-files', '-z', '--stage', '--', '.']);
  if (listed?.status !== 0) return undefined;
  return listed.stdout
    .split('\0')
    .filter((entry) => entry !== '')
    .map(stagedPath);
}

/**
 * The files of `root` that git tracks or would add, without the ignored ones, relative to it.
 * Undefined when git gives no answer or the list is too large.
 */
export function projectFiles(root: string): string[] | undefined {
  const git = gitRunner(root, LIST_BUDGET_MS, LIST_MAX_BYTES);
  const listed = git?.('ls-files -z --cached --others --exclude-standard -- .'.split(' '));
  return listed?.status === 0 ? listed.stdout.split('\0').filter((file) => file !== '') : undefined;
}

/**
 * Which of these folders of `root` hold a file git tracks; undefined when git gives no answer.
 * Names match in any case, as a case-insensitive file system resolves them.
 */
export function trackedFolders(root: string, folders: readonly string[]): string[] | undefined {
  const git = gitRunner(root, LIST_BUDGET_MS, FOLDER_PEEK_BYTES);
  if (git === undefined) return undefined;
  const found: string[] = [];
  for (const folder of folders) {
    const listed = git(['ls-files', '-z', '--', `:(icase)${folder}`]);
    // Names before status: a folder git tracks in full prints past the 4 KiB read, which stops git with no status. A
    // git that could not start printed nothing, and its output is undefined, as spawnSync leaves it, so test by truth.
    if (listed.stdout) found.push(folder);
    else if (listed.status !== 0) return undefined;
  }
  return found;
}
