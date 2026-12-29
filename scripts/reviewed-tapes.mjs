import { createHash } from 'node:crypto';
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
function fileHash(file, stats) {
  if (!stats.isFile()) {
    return exitWith(`render-tapes: ${printable(file)} is a link or no file. Put a plain file there.`, 1);
  }
  return sha256(stats.mode & 0o111 ? 'program\0' : 'file\0', readFileSync(file));
}

/** Lists `[path, hash]` for a file or for all in a folder, ignored and untracked files too, since a tape's copy has them. */
function hashesOf(root, relative) {
  const file = path.join(root, relative);
  const stats = lstatSync(file);
  if (!stats.isDirectory()) return [[relative, fileHash(file, stats)]];
  return readdirSync(file)
    .sort()
    .flatMap((name) => hashesOf(root, `${relative}/${name}`));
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

function readRecord(file) {
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return exitWith(`render-tapes: cannot read ${file}: ${error.message}\nDelete it and review again.`, 1);
  }
}

/** One line for each file that is new, changed or gone since the last review. */
function changesSince(before, now) {
  const names = [...new Set([...Object.keys(before), ...Object.keys(now)])].sort();
  return names
    .filter((name) => before[name] !== now[name])
    .map((name) => {
      const change = !Object.hasOwn(before, name) ? 'new' : Object.hasOwn(now, name) ? 'changed' : 'gone';
      return `  ${change}: ${printable(name)}`;
    });
}

/**
 * Exits unless the maintainer has reviewed exactly the files a live tape runs with: the tape, the settings and its
 * example project. `reviewed`, the hash an earlier refusal printed, records them as reviewed if they still have it.
 */
export function requireReviewed(root, { feature, fixture }, reviewed) {
  const paths = [`${TAPES}/${feature}.tape`, `${TAPES}/${SETTINGS}`, `examples/${fixture}`];
  const files = Object.fromEntries(paths.flatMap((relative) => hashesOf(root, relative)));
  const hash = sha256(JSON.stringify(files));
  const file = recordFile(root);
  const record = readRecord(file);
  if (reviewed === hash) {
    writeFileSync(file, `${JSON.stringify({ ...record, [feature]: files }, null, 2)}\n`);
    return;
  }
  const changes = changesSince(record[feature] ?? {}, files);
  if (reviewed === undefined && changes.length === 0) return;
  exitWith(
    [
      `render-tapes: --live runs ${feature}.tape in your own shell, and you have not reviewed ` +
        `${reviewed === undefined ? 'these files as they are now' : 'the files with that hash; they are other ones now'}:`,
      ...changes,
      'Read them. If you would run them yourself, record with:',
      `  node scripts/render-tapes.mjs --live ${feature} --reviewed ${hash}`,
    ].join('\n'),
    1,
  );
}
