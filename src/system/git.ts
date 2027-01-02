import { existsSync } from 'node:fs';
import path from 'node:path';
import { isInside, realOrUndefined } from './project.js';
import { absoluteFolders, findProgram, runProgram, type ToolRun } from './tools.js';

/** Runs git with an argument array in one project folder, with no shell and no network (ADR-0015, ADR-0018). */
export type Git = (args: readonly string[]) => ToolRun;

// No fsmonitor, so a repository's config cannot start its fsmonitor hook; no optional locks, so git writes nothing.
const SAFE_ARGS = '--no-optional-locks -c core.fsmonitor=false';
const SAFE = SAFE_ARGS.split(' ');
const CALLER_VARIABLES = /^(?:GIT_(?!CEILING_DIRECTORIES$)|PATH$)/i;

/** Whether a built hook can start git: only one with {@link gitRunner} in it holds the arguments each call begins with. */
export function startsGit(bundle: string): boolean {
  return bundle.includes(SAFE_ARGS);
}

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
 * git for one project folder, or undefined when none is found outside that project (ADR-0015, ADR-0018).
 * With `budgetMs`, all its calls share one deadline, and a call after it fails at once.
 * With `maxBuffer`, a call that prints more bytes fails.
 */
export function gitRunner(root: string, budgetMs?: number, maxBuffer?: number): Git | undefined {
  const real = realOrUndefined(root) ?? root;
  const repository = repositoryRoot(real) ?? real;
  const folders = trustedPath(repository);
  const git = findProgram('git', repository, folders);
  if (git === undefined) return undefined;
  // A git hook or `rebase --exec` exports GIT_DIR and friends, which point git at another repository. Only the ceiling
  // stays, since it just stops git from looking further up. No lazy fetch (git 2.44 and later), and English messages.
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
 * Whether the repository's own config names something `git status` would run or fetch from; undefined if git cannot say.
 * A repository that arrives with its .git folder, as in a zip, can do that. Global and system config are the user's.
 */
export function unsafeForStatus(git: Git): boolean | undefined {
  // Status runs a filter program on a changed file. From a partial clone's promisor remote, which either of two keys
  // makes, git before 2.44 fetches despite GIT_NO_LAZY_FETCH. Git matches the names in lowercase.
  const hazards = String.raw`^(filter\..*\.(clean|process)|remote\..*\.promisor|.*\.partialclone(filter)?)$`;
  const config = git([...'config --show-scope --get-regexp'.split(' '), hazards]);
  if (config.status === 1) return false;
  const own = /^(?:local|worktree)\t/m;
  return config.status === 0 ? own.test(config.stdout) : undefined;
}
