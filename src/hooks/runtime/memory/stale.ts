import { existsSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../../../core/brand.js';
import { LEFT_OUT_FOLDERS } from '../../../core/left-out-folders.js';
import { SLASH } from '../../../core/slash-names.js';
import { type Git, gitRunner, unsafeForStatus } from '../../../system/git.js';
import { skillCommand } from '../skill-command.js';
import { isWorkFile } from '../work-files.js';
import { readableMarkdown, sectionText } from './markdown.js';

// First parents only, so a merge counts as one commit. No renames, so a moved file counts as deleted. No signatures,
// which would run the repository's own gpg.program.
const LOG =
  'log --first-parent --max-count=300 --format=tformat:@%H --name-status --no-renames --relative --no-show-signature --no-color';
const MANY_COMMITS = 20;
// A name can hold a sentence, and Claude reads the alert, so only a short plain path is ever shown.
const PLAIN_PATH = /^[\w.@+/-]{1,60}$/;

/** A Markdown file the stale check judges: its project-relative path and its text. */
export interface JudgedFile {
  readonly file: string;
  readonly text: string;
}

/** A commit's hash, and its changes as git prints them: a status letter, a tab and a path, quoted when it is unusual. */
interface Commit {
  readonly hash: string;
  readonly changes: readonly string[];
}

/** The project, its git and what changed after the commit that last changed the judged file. */
interface Since {
  readonly projectDir: string;
  readonly git: Git;
  /** That commit's hash, or the oldest one read when it is older. */
  readonly base: string;
  readonly commits: readonly Commit[];
}

function commitsOf(log: string): Commit[] {
  const texts = log.split(/^@/m).slice(1);
  return texts.map((text) => {
    const [hash = '', ...changes] = text.split('\n');
    return { hash, changes: changes.filter((line) => line !== '') };
  });
}

function pathsWith(status: string, { commits }: Since): string[] {
  const changes = commits.flatMap((commit) => commit.changes);
  return changes.filter((line) => line.startsWith(status)).map((line) => line.slice(2));
}

// Maps each deleted file, and each folder above it, to a deleted file. A top-level folder is left out, since its name
// may be just a word. So is a path over 300 characters, or a hostile history could make this slow.
function deletedPaths(since: Since): Map<string, string> {
  const paths = new Map<string, string>();
  for (const file of pathsWith('D', since).filter(({ length }) => length <= 300)) {
    paths.set(file, file);
    let folder = path.posix.dirname(file);
    while (folder.includes('/')) {
      paths.set(folder, file);
      folder = path.posix.dirname(folder);
    }
  }
  return paths;
}

// Only a path git saw deleted counts: a missing one may be planned, as a Next step's often is. One that git ignores now
// may just not be built yet, as in a fresh clone.
function goneNames(markdown: string, since: Since): string[] {
  const deleted = deletedPaths(since);
  const spans = [...markdown.matchAll(/`([^`\n]+)`/g)].map(([, span = '']) =>
    span.replace(/^\.\/|:\d+$|\/$/g, ''),
  );
  const gone = [...new Set(spans)]
    .filter((name) => deleted.has(name) && !existsSync(path.join(since.projectDir, name)))
    .slice(0, 50);
  if (gone.length === 0) return [];
  const files = gone.map((name) => deleted.get(name) ?? name);
  const { status, stdout } = since.git(['check-ignore', '--', ...files]);
  const ignored = stdout.split('\n');
  return status === 0 || status === 1 ? gone.filter((_, index) => !ignored.includes(files[index] ?? '')) : [];
}

function isBuilt(file: string): boolean {
  return file
    .split('/')
    .slice(0, -1)
    .some((folder) => LEFT_OUT_FOLDERS.has(folder));
}

// Folders at most two levels deep, as /map lists them, which leaves out dependency and build folders.
function newFolders(markdown: string, since: Since): string[] {
  const added = pathsWith('A', since).filter((file) => isWorkFile(file) && !isBuilt(file));
  const folders = added.flatMap((file) =>
    [/^[^/]+(?=\/)/, /^[^/]+\/[^/]+(?=\/)/].flatMap((folder) => folder.exec(file)?.[0] ?? []),
  );
  const unnamed = [...new Set(folders)]
    .slice(0, 1000)
    .filter(
      (folder) =>
        !/(?:^|\/)[."]/.test(folder) &&
        !markdown.includes(path.posix.basename(folder)) &&
        existsSync(path.join(since.projectDir, folder)),
    );
  const asked = unnamed.slice(0, 50);
  if (asked.length === 0) return [];
  const before = since.git(['ls-tree', '-d', '--name-only', since.base, '--', ...asked]);
  const old = before.stdout.split('\n');
  return before.status === 0 ? asked.filter((folder) => !old.includes(folder)) : [];
}

function shown(words: string, names: readonly string[], end = ''): string[] {
  const [first] = names;
  if (first === undefined) return [];
  const name = PLAIN_PATH.test(first) ? `\`${first}\`` : 'a path with an unusual name';
  return [`${words} ${name}${names.length > 1 ? ` and ${String(names.length - 1)} more` : ''}${end}`];
}

/** The command that brings the map up to date; empty where the project has no such skill of ours. */
export const mapCommand = (projectDir: string): string => skillCommand(projectDir, SLASH.map, BRAND, '');

function mapProblem({ file, text }: JudgedFile, since: Since): string[] {
  const markdown = readableMarkdown(text);
  const parts = [
    ...shown('still names', goneNames(markdown, since), ', now deleted'),
    ...shown('lacks the new folder', newFolders(markdown, since)),
  ];
  if (parts.length === 0) return [];
  const command = mapCommand(since.projectDir);
  return [`${file} ${parts.join(' and ')}${command && `; offer ${command}`}.`];
}

function memoryProblem({ file, text }: JudgedFile, since: Since): string[] {
  const next = sectionText(readableMarkdown(text), 'Next step') ?? '';
  const check = '; check it against the code.';
  const gone = shown('the Next step names', goneNames(next, since), `, now deleted${check}`);
  const isWork = (line: string): boolean => isWorkFile(line.slice(2));
  const busy = since.commits.filter(({ changes }) => changes.some(isWork)).length;
  if (gone.length > 0 || busy < MANY_COMMITS) return gone;
  // An edit not committed yet, or a memory git does not track, means the last commit is not the last save.
  const status = since.git(['status', '--porcelain', '--ignored', '--', file]);
  if (status.status !== 0 || status.stdout !== '') return [];
  return [`at least ${String(busy)} commits changed code since the Next step was saved${check}`];
}

/**
 * One line naming what no longer matches the code in the architecture map and the active feature's memory.
 * It goes by the commits after the one that last changed each file, never by age.
 * Undefined when nothing is stale, or when git cannot say within a second.
 */
export function staleLine(projectDir: string, map?: JudgedFile, memory?: JudgedFile): string | undefined {
  if (map === undefined && memory === undefined) return undefined;
  // A session waits for this, so its git calls share one second, and a log over 4 MB counts as no answer.
  const git = gitRunner(projectDir, 1000, 4_000_000);
  // The log of a partial clone could fetch, as status could, so the same check of the config guards it.
  if (git === undefined || unsafeForStatus(git) !== false) return undefined;
  const log = git(LOG.split(' '));
  const commits = log.status === 0 ? commitsOf(log.stdout) : [];
  const since = ({ file }: JudgedFile): Since => {
    const saved = commits.findIndex(({ changes }) => changes.some((line) => line.slice(2) === file));
    const base = commits.at(saved)?.hash ?? '';
    if (saved !== -1) return { projectDir, git, base, commits: commits.slice(0, saved) };
    // Saved before the oldest commit read, or never committed, and then no commit is known to be newer than it.
    const old = git(['ls-tree', '--name-only', base, '--', file]).stdout !== '';
    return { projectDir, git, base, commits: old ? commits : [] };
  };
  const problems = [
    ...(map === undefined ? [] : mapProblem(map, since(map))),
    ...(memory === undefined ? [] : memoryProblem(memory, since(memory))),
  ];
  return problems.length === 0 ? undefined : `${BRAND.displayName} stale check: ${problems.join(' Also, ')}`;
}
