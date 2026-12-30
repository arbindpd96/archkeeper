import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { isolatedGitEnv } from './lib.mjs';

const BYTES_PER_MB = 1_000_000;
const WATCH_MS = 200;
const LISTING_BYTES = 64 * BYTES_PER_MB;

/**
 * No config but these lines reaches git, so no hook, filter program, credential helper or submodule can run. Only
 * the one protocol is allowed, and a redirect is refused. GitHub serves a renamed repository under its old address
 * without one; that is accepted, since the full commit pins the content.
 */
const settingsFor = (protocol) =>
  [
    'protocol.allow=never',
    `protocol.${protocol}.allow=always`,
    'http.followRedirects=false',
    // Only read behind a proxy that asks for a password; some close the connection on git's first try without one.
    'http.proxyAuthMethod=basic',
    'core.fsmonitor=false',
    'submodule.recurse=false',
    'fetch.recurseSubmodules=false',
    // Always one pack, never loose objects, so that the watcher sees all that arrives.
    'fetch.unpackLimit=1',
    'gc.auto=0',
    'maintenance.auto=false',
    'advice.detachedHead=false',
  ].flatMap((setting) => ['-c', setting]);

/**
 * The environment for a git that never asks for a password, reads no home folder and fetches nothing later. The empty
 * GIT_ASKPASS keeps git from the helper that the user's SSH_ASKPASS names.
 */
const gitEnv = (home) => ({
  ...isolatedGitEnv(),
  HOME: home,
  USERPROFILE: home,
  XDG_CONFIG_HOME: home,
  GIT_TERMINAL_PROMPT: '0',
  GIT_ASKPASS: '',
  GIT_NO_LAZY_FETCH: '1',
  GIT_ATTR_NOSYSTEM: '1',
});

function packBytes(project) {
  const folder = path.join(project, '.git', 'objects', 'pack');
  const sizes = readdirSync(folder).map(
    (name) => statSync(path.join(folder, name), { throwIfNoEntry: false })?.size ?? 0,
  );
  return sizes.reduce((sum, size) => sum + size, 0);
}

/** Fetches the one commit, stopping git at the time limit or once more than the size limit has arrived. */
function fetchCommit({ address, commit }, { project, git, env, limits }) {
  const maxBytes = limits.fetchMb * BYTES_PER_MB;
  const tooLarge = `the download is over ${limits.fetchMb} MB`;
  const args = ['fetch', '--quiet', '--depth=1', '--no-tags', '--no-recurse-submodules', address, commit];
  return new Promise((resolve) => {
    let stopped;
    const child = spawn('git', [...git, ...args], { cwd: project, env, stdio: 'ignore' });
    const stop = (reason) => {
      stopped ??= reason;
      child.kill();
    };
    const watcher = setInterval(() => {
      if (packBytes(project) > maxBytes) stop(tooLarge);
    }, WATCH_MS);
    const timer = setTimeout(
      () => stop(`the download took over ${limits.fetchSeconds} s`),
      limits.fetchSeconds * 1000,
    );
    const settle = (problem) => {
      clearInterval(watcher);
      clearTimeout(timer);
      resolve(stopped ?? problem);
    };
    child.on('error', (error) => settle(`git did not start (${error.code})`));
    child.on('close', (status) => {
      if (status !== 0) settle('git could not fetch the commit from the address');
      else settle(packBytes(project) > maxBytes ? tooLarge : undefined);
    });
  });
}

/** Why the files of a commit may not be written out: more of them, or more bytes, than the limits; else undefined. */
function sizeProblem(listing, limits) {
  const sizes = listing.split('\0').flatMap((entry) => /^\d+ blob \S+ +(\d+)\t/.exec(entry)?.[1] ?? []);
  if (sizes.length > limits.files) return `it has over ${limits.files} files`;
  const bytes = sizes.reduce((sum, size) => sum + Number(size), 0);
  return bytes > limits.checkoutMb * BYTES_PER_MB ? `its files are over ${limits.checkoutMb} MB` : undefined;
}

/**
 * Writes the pinned commit of a repository into the new folder `project` and returns undefined, or returns why it
 * could not. Nothing of the repository runs: no hook, no filter, no submodule. Its size is known before a file is
 * written.
 */
export async function fetchRepository(repository, { project, home, limits }) {
  const { protocol } = new URL(repository.address);
  const git = settingsFor(protocol.slice(0, -1));
  const env = gitEnv(home);
  const run = (args) =>
    spawnSync('git', [...git, ...args], {
      cwd: project,
      env,
      encoding: 'utf8',
      maxBuffer: LISTING_BYTES,
      timeout: limits.fetchSeconds * 1000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  mkdirSync(project);
  if (run(['init', '--quiet', '--template=']).status !== 0) return 'git could not make a repository';
  mkdirSync(path.join(project, '.git', 'objects', 'pack'), { recursive: true });
  const problem = await fetchCommit(repository, { project, git, env, limits });
  if (problem !== undefined) return problem;
  const listing = run(['ls-tree', '-r', '-l', '-z', repository.commit]);
  if (listing.status !== 0) return 'git could not list its files within the limits';
  const oversize = sizeProblem(listing.stdout, limits);
  if (oversize !== undefined) return oversize;
  const checkout = run(['checkout', '--quiet', '--detach', repository.commit]);
  return checkout.status === 0 ? undefined : 'git could not write its files';
}
