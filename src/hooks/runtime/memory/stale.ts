import { lstatSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../../../core/brand.js';
import { type Git, gitRunner, unsafeForStatus } from '../git.js';
import { isWorkFile } from '../work-files.js';
import { readableMarkdown, sectionText } from './markdown.js';

// A session waits for this, so its git calls share one second and the log stays short even in a huge repository.
const GIT_BUDGET_MS = 1000;
const MAX_GIT_BYTES = 4_000_000;
const COMMITS_READ = 300;
const MANY_COMMITS = 20;
const MAX_FOLDERS = 50;
// No renames, so a moved file counts as deleted, and no signatures, which would run the repository's own gpg.program.
const LOG =
  `log --max-count=${String(COMMITS_READ)} --format=tformat:@%H --name-status --no-renames --relative --no-show-signature --no-ext-diff --no-color`.split(
    ' ',
  );
const CHANGE = /^([A-Z])\t(.+)$/;
const CODE_SPAN = /`([^`\n]+)`/g;
// A name can hold a sentence, and Claude reads the alert, so only a short plain path is ever shown.
const PLAIN_PATH = /^[\w.@+/-]{1,60}$/;

/** A Markdown file the stale check judges: its project-relative path and its text. */
export interface JudgedFile {
  readonly file: string;
  readonly text: string;
}

interface Commit {
  readonly hash: string;
  readonly changes: { readonly status: string; readonly path: string }[];
}

/** What changed after the commit that last changed a file, and that commit, or the oldest one read. */
interface Since {
  readonly base: string;
  readonly commits: readonly Commit[];
}

// git puts a path with a line break, a tab or a quote in quotes, so each line is one path.
function commitsOf(log: string): Commit[] {
  const commits: Commit[] = [];
  for (const line of log.split('\n')) {
    if (line.startsWith('@')) commits.push({ hash: line.slice(1), changes: [] });
    const [, status, file] = CHANGE.exec(line) ?? [];
    if (status !== undefined && file !== undefined) commits.at(-1)?.changes.push({ status, path: file });
  }
  return commits;
}

function sinceSaved(commits: readonly Commit[], file: string): Since {
  const saved = commits.findIndex(({ changes }) => changes.some((change) => change.path === file));
  const base = commits.at(saved)?.hash ?? '';
  return { base, commits: saved === -1 ? commits : commits.slice(0, saved) };
}

function pathsWith(status: string, { commits }: Since): string[] {
  const changes = commits.flatMap((commit) => commit.changes);
  return [...new Set(changes.filter((change) => change.status === status).map((change) => change.path))];
}

function isOnDisk(projectDir: string, file: string): boolean {
  try {
    return lstatSync(path.join(projectDir, file), { throwIfNoEntry: false }) !== undefined;
  } catch {
    return false;
  }
}

// Only a path git saw deleted counts: a missing one may be planned, and so may every path of a new feature.
function goneNames(projectDir: string, markdown: string, since: Since): string[] {
  const deleted = pathsWith('D', since);
  const spans = [...markdown.matchAll(CODE_SPAN)].map(([, span = '']) => span.replace(/^\.\//, ''));
  const named = new Set(spans.map((span) => span.replace(/:\d+$|\/$/, '')));
  const wasDeleted = (name: string): boolean =>
    deleted.some((file) => file === name || (name.includes('/') && file.startsWith(`${name}/`)));
  return [...named].filter((name) => wasDeleted(name) && !isOnDisk(projectDir, name));
}

function newFolders(projectDir: string, git: Git, markdown: string, since: Since): string[] {
  const parents = pathsWith('A', since)
    .filter(isWorkFile)
    .map((file) => file.split('/').slice(0, -1).slice(0, 2));
  const folders = new Set(parents.flatMap((names) => names.map((_, at) => names.slice(0, at + 1).join('/'))));
  const unnamed = [...folders].filter(
    (folder) => !/(?:^|\/)[."]/.test(folder) && !markdown.includes(path.posix.basename(folder)),
  );
  const present = unnamed.filter((folder) => isOnDisk(projectDir, folder)).slice(0, MAX_FOLDERS);
  if (present.length === 0) return [];
  const before = git(['ls-tree', '-d', '--name-only', since.base, '--', ...present]);
  if (before.status !== 0) return [];
  const old = new Set(before.stdout.split('\n'));
  return present.filter((folder) => !old.has(folder));
}

function shown(names: readonly string[]): string {
  const [first = ''] = names;
  const name = PLAIN_PATH.test(first) ? `\`${first}\`` : 'a path with an unusual name';
  return names.length > 1 ? `${name} and ${String(names.length - 1)} more` : name;
}

function mapProblem(projectDir: string, git: Git, map: JudgedFile, since: Since): string | undefined {
  const markdown = readableMarkdown(map.text);
  const gone = goneNames(projectDir, markdown, since);
  const added = newFolders(projectDir, git, markdown, since);
  const parts = [
    ...(gone.length > 0 ? [`still names ${shown(gone)}, now deleted`] : []),
    ...(added.length > 0 ? [`lacks the new folder ${shown(added)}`] : []),
  ];
  return parts.length === 0 ? undefined : `${map.file} ${parts.join(' and ')}; offer /update-map.`;
}

// An edit git has not committed yet, or a memory it does not track, means the last commit is not the last save.
function isCommitted(git: Git, file: string): boolean {
  const status = git(['status', '--porcelain', '--ignored', '--', file]);
  return status.status === 0 && status.stdout === '';
}

function memoryProblem(projectDir: string, git: Git, memory: JudgedFile, since: Since): string | undefined {
  const next = sectionText(readableMarkdown(memory.text), 'Next step') ?? '';
  const gone = goneNames(projectDir, next, since);
  const check = 'check it against the code.';
  if (gone.length > 0) return `the Next step names ${shown(gone)}, now deleted; ${check}`;
  const busy = since.commits.filter(({ changes }) => changes.some((change) => isWorkFile(change.path)));
  if (busy.length < MANY_COMMITS || !isCommitted(git, memory.file)) return undefined;
  return `at least ${String(busy.length)} commits changed code since the Next step was saved; ${check}`;
}

/**
 * One line naming what no longer matches the code in the architecture map and the active feature's memory, or
 * undefined when nothing is stale or git cannot say within a second. It goes by what commits changed after the one
 * that last changed each file, never by age.
 */
export function staleLine(
  projectDir: string,
  map: JudgedFile | undefined,
  memory: JudgedFile | undefined,
): string | undefined {
  if (map === undefined && memory === undefined) return undefined;
  const git = gitRunner(projectDir, GIT_BUDGET_MS, MAX_GIT_BYTES);
  // The log of a partial clone could fetch, as status could, so the same check of the config guards it.
  if (git === undefined || unsafeForStatus(git) !== false) return undefined;
  const log = git(LOG);
  const commits = log.status === 0 ? commitsOf(log.stdout) : [];
  if (commits.length === 0) return undefined;
  const problems = [
    map && mapProblem(projectDir, git, map, sinceSaved(commits, map.file)),
    memory && memoryProblem(projectDir, git, memory, sinceSaved(commits, memory.file)),
  ].filter((problem) => problem !== undefined);
  return problems.length === 0 ? undefined : `${BRAND.displayName} stale check: ${problems.join(' Also, ')}`;
}
