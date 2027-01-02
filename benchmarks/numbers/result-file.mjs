import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { format, resolveConfig } from 'prettier';
import { isolatedGitEnv } from '../../scripts/lib.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
// What the kit is built from; a change elsewhere, as in this file, moves no number.
const BUILT_FROM = ['src', 'modules', 'packs', 'schema', 'package-lock.json', 'tsdown.config.mts'];
const SYSTEMS = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' };

function git(root, ...args) {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: isolatedGitEnv() });
  if (run.status !== 0) {
    throw new Error(`git ${args[0]} failed in ${root}: ${run.error?.message ?? run.stderr.trim()}`);
  }
  return run.stdout.trim();
}

/**
 * The commit that is measured, with a remark when the kit's files differ from it. While they are those of the
 * version's release it is the release's commit, which everybody can find; one on a branch may never be published.
 */
export function measuredCommit(version, root = ROOT) {
  const head = git(root, 'rev-parse', 'HEAD');
  if (git(root, 'status', '--porcelain', '--', ...BUILT_FROM, 'package.json') !== '') {
    return `${head} with changes`;
  }
  const release = git(root, 'tag', '--list', `v${version}`);
  const same =
    release !== '' && git(root, 'diff', '--name-only', release, 'HEAD', '--', ...BUILT_FROM) === '';
  return same ? git(root, 'rev-parse', `${release}^{commit}`) : head;
}

/** The machine in words, without its name: the system, or GitHub's with the number of its run. */
export function machine(env = process.env) {
  const system = SYSTEMS[process.platform] ?? process.platform;
  const node = `Node.js ${process.versions.node}`;
  if (env.GITHUB_ACTIONS === 'true') return `GitHub's ${system} machine, ${node}, run ${env.GITHUB_RUN_ID}`;
  return `a computer with ${system} (${process.arch}), ${node}`;
}

/** The whole result: the kit's version and commit, the day, the machine, and the rows. */
export function resultOf(rows, differences) {
  const { version } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const date = new Date().toISOString().slice(0, 10);
  return { kit: version, commit: measuredCommit(version), date, where: machine(), rows, differences };
}

/** Writes the result as JSON in this repository's format, which puts each number on a line of its own. */
export async function writeResult(file, result) {
  const style = await resolveConfig(path.join(ROOT, 'numbers.json'));
  writeFileSync(file, await format(JSON.stringify(result), { ...style, parser: 'json' }));
}

/** Reads a result file, or throws saying what it lacks. */
export function readResult(file) {
  const result = JSON.parse(readFileSync(file, 'utf8'));
  const missing = ['kit', 'commit', 'date', 'where', 'rows'].find((field) => result?.[field] === undefined);
  if (missing !== undefined) throw new Error(`${file} has no "${missing}"`);
  const wrong = result.rows.find(({ id, value }) => typeof id !== 'string' || !Number.isFinite(value));
  if (wrong !== undefined) {
    throw new Error(`${file} has a row without an id or a number: ${JSON.stringify(wrong)}`);
  }
  return result;
}

/**
 * Names every number that should be the same on any machine and is not. One that only one side measured, or measured
 * on other projects, is not compared.
 */
export function differencesBetween(stored, measured) {
  const now = new Map(measured.rows.map((row) => [row.id, row]));
  return stored.rows.flatMap((row) => {
    const other = now.get(row.id);
    const comparable = row.exact && other?.exact && other.on === row.on;
    if (!comparable) return [];
    if (other.list !== row.list) return [`${row.id} was counted on another list than the one in the file`];
    if (other.value === row.value && other.of === row.of) return [];
    return [`${row.id} is ${other.value} here and ${row.value} in the file`];
  });
}
