import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { bySha256 } from './lists.mjs';

const MAX_OUTPUT = 1024 * 1024 * 1024;
const SESSION_FILE = /(^|\/)full\.jsonl(\.\d+)?$/;

function git(folder, args, input = '') {
  // The caller's own git settings stay, since a proxy may be named there.
  const run = spawnSync('git', [`--git-dir=${folder}`, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    input,
    maxBuffer: MAX_OUTPUT,
  });
  if (run.status !== 0) {
    throw new Error(`git ${args[0]} failed in ${folder}: ${run.error?.message ?? run.stderr.trim()}`);
  }
  return run.stdout;
}

/** A bare repository without files: git fetches a file only when it is read. */
function emptyRepository(folder, repo) {
  if (existsSync(path.join(folder, 'HEAD'))) return;
  mkdirSync(folder, { recursive: true });
  git(folder, ['init', '-q', '--bare']);
  git(folder, ['remote', 'add', 'origin', `https://github.com/${repo}.git`]);
  git(folder, ['config', 'remote.origin.promisor', 'true']);
  git(folder, ['config', 'remote.origin.partialclonefilter', 'blob:none']);
}

const fetchObjects = (folder, ids, ...options) =>
  git(folder, ['fetch', '-q', '--no-tags', ...options, '--stdin', 'origin'], ids.join('\n'));

function filesOf(folder, { commit, ref }, only) {
  const listed = git(folder, ['ls-tree', '-r', '-z', commit, ...(only === undefined ? [] : [only])]);
  return listed
    .split('\0')
    .filter(Boolean)
    .map((row) => row.split('\t'))
    .filter(([, file]) => (only === undefined ? SESSION_FILE.test(file) : file.endsWith('.jsonl')))
    .map(([meta, file]) => ({ commit, ref, file, blob: meta.split(' ')[2] }));
}

/**
 * Fetches the first `limit` session files of a project, in the order that the rule gives, from its pinned commits.
 * Returns their number in all, and a function that reads one. Nothing of the project is run or checked out.
 */
export function sessionFiles({ repo, records, folder: only }, { repositories, limit }) {
  const folder = path.join(repositories, repo.replace('/', '__'));
  const pinned = records.map((record) => record.split(' ')).map(([commit, ref]) => ({ commit, ref }));
  const commits = pinned.map(({ commit }) => commit);
  emptyRepository(folder, repo);
  fetchObjects(folder, commits, '--depth=1', '--filter=blob:none');
  const all = pinned.flatMap((record) => filesOf(folder, record, only));
  const files = bySha256(all, ({ ref, file }) => `${repo} ${ref} ${file}`).slice(0, limit);
  fetchObjects(folder, [...new Set(files.map(({ blob }) => blob))]);
  return { all: all.length, files, read: ({ blob }) => git(folder, ['cat-file', 'blob', blob]) };
}
