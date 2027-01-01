import { resolvedImport } from '../imports.js';
import { memoryImports } from '../memory-imports.js';
import { folderOf } from '../paths.js';
import { findSecret } from '../secrets.js';
import { escapeUnprintable } from '../text.js';

const MAX_SHOWN = 200;
const MAX_NAMED = 3;

function safe(text: string): string {
  return findSecret(text) === undefined ? escapeUnprintable(text) : '(a name that looks like a secret)';
}

/**
 * A path or word as a finding prints it: on one line, with what a terminal could act on or hide escaped, cut when
 * long, and never one that looks like a secret.
 */
export function shown(text: string): string {
  const plain = safe(text);
  return plain.length > MAX_SHOWN ? `${plain.slice(0, MAX_SHOWN)}…` : plain;
}

/** The first names of a list as a finding prints them, each {@link shown}, with the number of the rest. */
export function named(entries: readonly string[]): string {
  const more = entries.length > MAX_NAMED ? ` and ${String(entries.length - MAX_NAMED)} more` : '';
  return entries.slice(0, MAX_NAMED).map(shown).join(', ') + more;
}

/** The path of a project file as seen from a folder of the project. */
export function pathFrom(folder: string, target: string): string {
  const from = folder === '' ? [] : folder.split('/');
  const to = target.split('/');
  let same = 0;
  while (same < from.length && same < to.length - 1 && from[same] === to[same]) same += 1;
  return [...from.slice(same).map(() => '..'), ...to.slice(same)].join('/');
}

/**
 * The import to write in `importer` for the project file `target`: relative to its folder, a `..` allowed, each space
 * escaped (#42). Undefined for a name no import can spell, such as one with a `#`, as Claude Code's own grammar says.
 */
export function importText(importer: string, target: string): string | undefined {
  const folder = folderOf(importer);
  const relative = pathFrom(folder, target);
  return [relative, `./${relative}`]
    .map((path) => `@${path.replaceAll(' ', String.raw`\ `)}`)
    .find((written) => {
      const [read, more] = memoryImports(written);
      return read !== undefined && more === undefined && resolvedImport(folder, read) === target;
    });
}

/** What to do to import a file: write its {@link importText}, or rename a file that has none. */
export function importAdvice(importer: string, target: string, before: string, after = ''): string {
  const written = importText(importer, target);
  return written === undefined
    ? `rename ${shown(target)}, whose name no import can spell, and import it by the new name.`
    : `${before}${safe(written)}${after}`;
}
