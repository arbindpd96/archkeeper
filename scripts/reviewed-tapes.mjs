import { createHash, randomBytes } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { exitWith, git } from './lib.mjs';
import { SETTINGS, TAPES } from './tape-rules.mjs';

const RECORD = 'render-tapes-reviewed.json';

const sha256 = (...parts) => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest('hex');
};

/** Shows a name a contributor chose without letting it write control or invisible characters to the terminal. */
const printable = (name) =>
  name.replaceAll(/[^\x20-\x7e]/gu, (character) => `\\u{${character.codePointAt(0).toString(16)}}`);

/** Hashes a file's bytes and whether it can be run. A link is refused: what it points at could change unseen. */
function fileHash(copy, relative, stats) {
  if (!stats.isFile()) {
    return exitWith(`render-tapes: ${printable(relative)} is a link or no file. Put a plain file there.`, 1);
  }
  return sha256(stats.mode & 0o111 ? 'program\0' : 'file\0', readFileSync(path.join(copy, relative)));
}

/** Lists `[path, hash]` for a file or for all in a folder. */
function hashesOf(copy, relative) {
  const stats = lstatSync(path.join(copy, relative));
  if (!stats.isDirectory()) return [[relative, fileHash(copy, relative, stats)]];
  return readdirSync(path.join(copy, relative))
    .sort()
    .flatMap((name) => hashesOf(copy, `${relative}/${name}`));
}

/** The file in the clone's .git folder that remembers what was reviewed; no commit or pull request can change it. */
function recordFile(root) {
  const folder = git(['rev-parse', '--git-common-dir'], {
    cwd: root,
    action: 'find the .git folder',
    nextStep: 'Run it from the root of your clone.',
  });
  return path.join(path.resolve(root, folder.trim()), RECORD);
}

/** Reads the clone's own random key and the hash of each reviewed file. */
function readRecord(file) {
  if (!existsSync(file)) return { key: randomBytes(32).toString('hex'), files: {} };
  try {
    const { key, files } = JSON.parse(readFileSync(file, 'utf8'));
    if (!/^[\da-f]{64}$/.test(key) || typeof files !== 'object' || files === null) {
      throw new Error('it holds no key or no files');
    }
    return { key, files };
  } catch (error) {
    return exitWith(`render-tapes: cannot read ${file}: ${error.message}\nDelete it and review again.`, 1);
  }
}

const writeRecord = (file, record) =>
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });

/** Lists `[change, path]` for each file that is new, changed or gone since it was reviewed. */
function changesSince(before, now) {
  const names = [...new Set([...Object.keys(before), ...Object.keys(now)])].sort();
  return names
    .filter((name) => before[name] !== now[name])
    .map((name) => {
      const change = !Object.hasOwn(before, name) ? 'new' : Object.hasOwn(now, name) ? 'changed' : 'gone';
      return [change, name];
    });
}

function refusal({ feature, changes, hash, reviewed }) {
  const reason =
    reviewed === undefined
      ? 'and you have not reviewed these files as they are now'
      : 'and the hash you gave is not one this clone printed for these files as they are now';
  return [
    `render-tapes: --live runs ${feature}.tape in your own shell, ${reason}:`,
    ...changes.map(([change, name]) => `  ${change}: ${printable(name)}`),
    'Read them.',
    ...(changes.some(([change]) => change === 'changed')
      ? ['To see what changed: git log -p -- <file>, and git diff for what is not committed.']
      : []),
    'The code of this checkout runs too. Record only from main or from a commit whose code was reviewed.',
    'If you would run all this yourself, record with:',
    `  node scripts/render-tapes.mjs --live ${feature} --reviewed ${hash}`,
  ].join('\n');
}

/**
 * Exits unless the maintainer has reviewed exactly the files in `copy`, which a live tape is then recorded from: the
 * tape, the settings and its example project. A review is kept per file, so tapes share it. `reviewed`, the hash an
 * earlier refusal in this clone printed, records them as reviewed if they still have it.
 */
export function requireReviewed(root, copy, { feature, fixture }, reviewed) {
  const example = `examples/${fixture}`;
  const paths = [`${TAPES}/${feature}.tape`, `${TAPES}/${SETTINGS}`, example];
  const now = Object.fromEntries(paths.flatMap((relative) => hashesOf(copy, relative)));
  const file = recordFile(root);
  const record = readRecord(file);
  const isOfTape = ([name]) => Object.hasOwn(now, name) || name.startsWith(`${example}/`);
  const known = Object.entries(record.files);
  const changes = changesSince(Object.fromEntries(known.filter(isOfTape)), now);
  if (changes.length === 0) return;
  const hash = sha256(record.key, JSON.stringify(now));
  if (reviewed === hash) {
    const others = known.filter((entry) => !isOfTape(entry));
    writeRecord(file, { key: record.key, files: { ...Object.fromEntries(others), ...now } });
    return;
  }
  writeRecord(file, record);
  exitWith(refusal({ feature, changes, hash, reviewed }), 1);
}
