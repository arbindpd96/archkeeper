import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { format, resolveConfig } from 'prettier';
import { isolatedGitEnv } from '../../scripts/lib.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
// What is shipped or decides what is; a change elsewhere, as in this file, moves no number.
const MEASURED = [
  'src',
  'modules',
  'packs',
  'schema',
  'package.json',
  'package-lock.json',
  'tsdown.config.mts',
];
const SYSTEMS = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' };

function git(...args) {
  const run = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', env: isolatedGitEnv() });
  if (run.status !== 0) {
    throw new Error(`git ${args[0]} failed in ${ROOT}: ${run.error?.message ?? run.stderr.trim()}`);
  }
  return run.stdout.trim();
}

/** The commit that is measured, with a remark when the kit's files differ from it. */
function commit() {
  const changed = git('status', '--porcelain', '--', ...MEASURED) !== '';
  return `${git('rev-parse', 'HEAD')}${changed ? ' with changes' : ''}`;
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
  return { kit: version, commit: commit(), date, where: machine(), rows, differences };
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
    if (!comparable || (other.value === row.value && other.of === row.of)) return [];
    return [`${row.id} is ${other.value} here and ${row.value} in the file`];
  });
}
