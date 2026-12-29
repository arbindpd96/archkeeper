import { existsSync } from 'node:fs';
import path from 'node:path';
import { isInside, realOrUndefined } from './project.js';
import { absoluteFolders, findProgram, runProgram, type ToolRun } from './tools.js';

/** Runs git with an argument array in one project folder, hardened as {@link gitRunner} describes. */
export type Git = (args: readonly string[]) => ToolRun;

// No fsmonitor, so a repository's config cannot start its fsmonitor hook; no optional locks, so git writes nothing.
const SAFE = '--no-optional-locks -c core.fsmonitor=false'.split(' ');
const STATUS_HAZARDS = String.raw`^(filter\..*\.(clean|process)|extensions\.partialclone|remote\..*\.(promisor|partialclonefilter))$`;
const CALLER_VARIABLES = /^(?:GIT_(?!CEILING_DIRECTORIES$)|PATH$)/i;

/** The nearest folder from `folder` up that holds a `.git`, found without git; undefined when there is none. */
export function repositoryRoot(folder: string): string | undefined {
  if (existsSync(path.join(folder, '.git'))) return folder;
  const parent = path.dirname(folder);
  return parent === folder ? undefined : repositoryRoot(parent);
}

/** The PATH for a program such as git, which starts others: only absolute folders outside the repository `root`. */
export function trustedPath(root: string): string {
  return absoluteFolders(process.env.PATH ?? '')
    .filter((entry) => {
      const real = realOrUndefined(entry) ?? root;
      return !isInside(root, real) && absoluteFolders(real).length > 0;
    })
    .join(path.delimiter);
}

/**
 * git for one project folder, with no shell and no network (ADR-0015, ADR-0018): found only in absolute PATH folders
 * outside the project, its repository and every `node_modules`, which are also the only PATH it gets, with no `GIT_*`
 * variable from a caller but the ceiling, no fsmonitor, no optional locks and no lazy fetch. With `budgetMs`, all its
 * calls share one deadline that many milliseconds away, and a call after it fails at once; with `maxBuffer`, a call
 * that prints more bytes fails. Undefined when no such folder holds git.
 */
export function gitRunner(root: string, budgetMs?: number, maxBuffer?: number): Git | undefined {
  const real = realOrUndefined(root) ?? root;
  const repository = repositoryRoot(real) ?? real;
  const folders = trustedPath(repository);
  const git = findProgram('git', repository, folders);
  if (git === undefined) return undefined;
  // A git hook or `rebase --exec` exports GIT_DIR and friends, which point git at another repository; only the ceiling,
  // which just stops git looking further up, stays. No lazy fetch (git 2.44+), and English messages in every locale.
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !CALLER_VARIABLES.test(name))),
    PATH: folders,
    LC_ALL: 'C',
    GIT_NO_LAZY_FETCH: '1',
  };
  const deadline = Date.now() + (budgetMs ?? Infinity);
  return (args) => {
    const timeoutMs = Math.min(deadline - Date.now(), 10_000);
    if (timeoutMs <= 0) return { status: null, stdout: '', stderr: '' };
    return runProgram(git, [...SAFE, ...args], { cwd: root, env, timeoutMs, maxBuffer });
  };
}

/**
 * Whether the repository's own config sets something `git status` would run or fetch from: a filter program, run on
 * a changed file, or a partial clone's promisor remote, which either of two keys makes and git before 2.44 fetches
 * missing objects from despite GIT_NO_LAZY_FETCH (git matches the names in lowercase). A repository that arrives with
 * its .git folder (a zip) can set these in its own or a submodule's config, which status never enters; global and
 * system config are the user's. Undefined when git cannot say.
 */
export function unsafeForStatus(git: Git): boolean | undefined {
  const config = git([...'config --show-scope --get-regexp'.split(' '), STATUS_HAZARDS]);
  if (config.status === 1) return false;
  const own = /^(?:local|worktree)\t/m;
  return config.status === 0 ? own.test(config.stdout) : undefined;
}
