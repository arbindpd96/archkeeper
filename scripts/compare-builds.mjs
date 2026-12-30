#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { exitWith } from './lib.mjs';

const USAGE =
  'Usage: node scripts/compare-builds.mjs <folder or .tgz> <folder or .tgz>, two of the same kind';

/** Maps each file under `root` to its sha256; anything but a file or folder, such as a symlink, is an error. */
function folderSums(root, folder = '') {
  return readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const name = path.posix.join(folder, entry.name);
    if (entry.isDirectory()) return folderSums(root, name);
    if (!entry.isFile()) throw new Error(`${JSON.stringify(name)} is neither a file nor a folder`);
    const sum = createHash('sha256')
      .update(readFileSync(path.join(root, name)))
      .digest('hex');
    return [[name, sum]];
  });
}

/** The sums of a tarball's files, each name with the tarball's own top folder, which npm drops on install. */
function tarballSums(tarball) {
  const unpacked = mkdtempSync(path.join(tmpdir(), 'compare-builds-'));
  try {
    execFileSync('tar', ['-xzf', '-'], { cwd: unpacked, input: readFileSync(tarball) });
    return folderSums(unpacked);
  } finally {
    rmSync(unpacked, { recursive: true, force: true });
  }
}

function sumsOf(place) {
  try {
    const sums = new Map(statSync(place).isDirectory() ? folderSums(place) : tarballSums(place));
    if (sums.size === 0) throw new Error('it holds no files');
    return sums;
  } catch (error) {
    return exitWith(`compare-builds: cannot read ${place}: ${error.message}`, 1);
  }
}

const [first, second, ...extra] = process.argv.slice(2);
if (second === undefined || extra.length > 0) exitWith(USAGE, 2);
const [before, after] = [sumsOf(first), sumsOf(second)];
const names = [...new Set([...before.keys(), ...after.keys()])].sort();
const differences = names
  .filter((name) => before.get(name) !== after.get(name))
  .map((name) => {
    const quoted = JSON.stringify(name);
    if (!after.has(name)) return `only in ${first}: ${quoted}`;
    if (!before.has(name)) return `only in ${second}: ${quoted}`;
    return `changed: ${quoted} (${before.get(name)} and ${after.get(name)})`;
  });
if (differences.length > 0) {
  exitWith(`compare-builds: ${first} and ${second} differ:\n${differences.join('\n')}`, 1);
}
process.stdout.write(`${names.map((name) => `${before.get(name)}  ${name}`).join('\n')}\n`);
process.stdout.write(`compare-builds: ${names.length} files are the same in both.\n`);
