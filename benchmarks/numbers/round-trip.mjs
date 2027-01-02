import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, readlink, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BRAND } from '../../src/core/brand.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const BUILT_CLI = path.join(ROOT, 'dist', 'cli.mjs');
// The removal keeps its backup here on purpose, in a folder that git ignores.
const BACKUP = `${BRAND.stateDir}/local/`;
const TIMEOUT_MS = 120_000;
const AT_ONCE = 16;
// All that the kit and the git it starts need; a token or key of the caller is in none of them.
const PASSED_ON = /^(?:PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|TMPDIR)$/i;
// They may hold secrets and the kit never writes them, so they are neither copied nor read.
const ENV_FILE = /^\.env(?:\.|rc$|$)/;

const posix = (file) => file.split(path.sep).join('/');

/** An environment with an empty home folder, so that no setting of the person who measures changes the result. */
function emptyHomeEnv(home) {
  const kept = Object.entries(process.env).filter(([name]) => PASSED_ON.test(name));
  return {
    ...Object.fromEntries(kept),
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: home,
    GIT_CONFIG_NOSYSTEM: '1',
  };
}

/** Calls `action` for every item, a few at once, and returns the results in the order of the items. */
export async function mapSome(items, atOnce, action) {
  const results = [];
  const waiting = [...items.entries()].reverse();
  const worker = async () => {
    for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
      const [index, item] = next;
      results[index] = await action(item);
    }
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
  return results;
}

/** Runs a program and returns what it prints, or throws with its error when it ends with another code than `ok`. */
function run(program, args, { cwd, env, ok = [0] }) {
  return new Promise((resolve, reject) => {
    const printed = { stdout: [], stderr: [] };
    const child = spawn(program, args, {
      cwd,
      env,
      timeout: TIMEOUT_MS,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const [name, chunks] of Object.entries(printed)) {
      child[name].on('data', (chunk) => chunks.push(chunk));
    }
    const text = (name) => Buffer.concat(printed[name]).toString('utf8');
    child.on('error', reject);
    child.on('close', (status, signal) => {
      if (ok.includes(status)) resolve(text('stdout'));
      else {
        reject(
          new Error(
            `${path.basename(program)} ${args.join(' ')} ended with ${status ?? signal}: ${text('stderr')}`,
          ),
        );
      }
    });
  });
}

/** Every file and link below `root`, without the folders named in `leftOut`. */
function walk(root, leftOut, folder = '') {
  return readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return leftOut.includes(entry.name) ? [] : walk(root, leftOut, file);
    return entry.isFile() || entry.isSymbolicLink() ? [file] : [];
  });
}

/** The project's own files: what git does not ignore, or, without git, all but installed packages. */
async function ownFiles(folder, env) {
  const args = ['-c', 'core.fsmonitor=false', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'];
  const files = existsSync(path.join(folder, '.git'))
    ? (await run('git', args, { cwd: folder, env })).split('\0').filter(Boolean)
    : walk(folder, ['.git', 'node_modules']);
  return [...new Set(files)].filter((file) => !ENV_FILE.test(path.basename(file)));
}

/** Whether a link leads out of the project, so that the kit, writing through its copy, would reach the original. */
function leadsOutside(folder, file, target) {
  const reached = path.relative(folder, path.resolve(folder, path.dirname(file), target));
  return path.isAbsolute(target) || path.isAbsolute(reached) || reached.split(path.sep)[0] === '..';
}

/** The file's `lstat`, or undefined for one that git still lists although it was deleted. */
async function statOf(file) {
  try {
    return await lstat(file);
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

async function copyOne(folder, copy, file) {
  const source = path.join(folder, file);
  const stats = await statOf(source);
  if (stats === undefined || stats.isDirectory()) return;
  const target = path.join(copy, file);
  await mkdir(path.dirname(target), { recursive: true });
  if (!stats.isSymbolicLink()) {
    await copyFile(source, target, constants.COPYFILE_FICLONE);
    return;
  }
  const link = await readlink(source);
  if (!leadsOutside(folder, file, link)) await symlink(link, target);
}

async function contentOf(root, file) {
  const full = path.join(root, file);
  let link;
  try {
    link = await readlink(full);
  } catch {
    // Systems name the error for "not a link" differently. Any other fault shows again here.
    return readFile(full);
  }
  return Buffer.from(`link to ${link}`);
}

async function fingerprint(copy, file, known) {
  const stats = await lstat(path.join(copy, file), { bigint: true });
  // No program can set the change time, so a file that still has it was not written since.
  const written = [stats.ino, stats.size, stats.ctimeNs].join(' ');
  if (known?.written === written) return known;
  return {
    written,
    print: createHash('sha256')
      .update(await contentOf(copy, file))
      .digest('hex'),
  };
}

/**
 * The SHA-256 of every file and link in the copy, outside `.git/`. A file that was not written since `known` was
 * taken keeps its fingerprint from there; without `known`, every file is read.
 */
async function fingerprints(copy, known = new Map()) {
  const entries = await mapSome(walk(copy, ['.git']), AT_ONCE, async (file) => {
    const name = posix(file);
    return [name, await fingerprint(copy, file, known.get(name))];
  });
  return new Map(entries);
}

const differing = (before, after) =>
  [...before.keys()].filter((file) => after.has(file) && after.get(file).print !== before.get(file).print);
const missingFrom = (files, others) => [...files.keys()].filter((file) => !others.has(file));

/** How many bytes differ once what two texts share at their start and at their end is taken away. */
export function differingBytes(before, after) {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return Math.max(before.length, after.length) - start - end;
}

async function changeOf(folder, copy, file) {
  const [before, after] = await Promise.all([contentOf(folder, file), contentOf(copy, file)]);
  return { file, before: before.length, after: after.length, bytes: differingBytes(before, after) };
}

async function setUpAndRemove(folder, work, cli) {
  const copy = path.join(work, 'project');
  const home = path.join(work, 'home');
  const env = emptyHomeEnv(home);
  mkdirSync(copy);
  mkdirSync(home);
  await mapSome(await ownFiles(folder, env), AT_ONCE, (file) => copyOne(folder, copy, file));
  await run('git', ['init', '--quiet', '--template='], { cwd: copy, env });
  // 2 means done with something to review, such as a file the kit wrote beside the project's own.
  const kit = (...args) =>
    run(process.execPath, [...cli, ...args, '--yes', '--cwd', copy], { cwd: home, env, ok: [0, 2] });
  const before = await fingerprints(copy);
  await kit('init', '--preset', 'medium');
  const setUp = await fingerprints(copy, before);
  await kit('init', '--preset', 'medium');
  const again = await fingerprints(copy, setUp);
  await kit('uninstall');
  const after = await fingerprints(copy);
  const stayed = missingFrom(after, before);
  return {
    files: before.size,
    added: missingFrom(setUp, before).filter((file) => !file.startsWith(BACKUP)),
    edited: differing(before, setUp),
    writtenAgain: [...differing(setUp, again), ...missingFrom(again, setUp)],
    changed: await Promise.all(differing(before, after).map((file) => changeOf(folder, copy, file))),
    left: stayed.filter((file) => !file.startsWith(BACKUP)),
    backup: stayed.filter((file) => file.startsWith(BACKUP)).length,
    gone: missingFrom(before, after),
  };
}

/**
 * Sets a copy of the project up, sets it up again, removes the kit and says what then differs from the project.
 * The folder itself is only read. `cli` is what Node.js gets to start the kit, the built one unless given.
 */
export async function roundTrip(folder, { cli = [BUILT_CLI] } = {}) {
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'round-trip-')));
  try {
    return await setUpAndRemove(path.resolve(folder), work, cli);
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 5 });
  }
}
