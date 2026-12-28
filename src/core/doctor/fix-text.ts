import { folderOf, resolved } from '../import-blocks.js';
import { memoryImports } from '../memory-imports.js';
import { findSecret } from '../secrets.js';
import { escapeUnprintable } from '../text.js';

const MAX_SHOWN = 200;

/**
 * A path or word as a finding prints it: on one line, with what a terminal could act on or hide escaped, cut when
 * longer than `most`, and never one that looks like a secret.
 */
export function shown(text: string, most = MAX_SHOWN): string {
  if (findSecret(text) !== undefined) return '(a name that looks like a secret)';
  const plain = escapeUnprintable(text);
  return plain.length > most ? `${plain.slice(0, most)}…` : plain;
}

function pathFrom(folder: string, target: string): string {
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
      return read !== undefined && more === undefined && resolved(folder, read) === target;
    });
}

/** What to do to import a file: write its {@link importText}, or rename a file that has none. */
export function importAdvice(importer: string, target: string, before: string, after = ''): string {
  const written = importText(importer, target);
  return written === undefined
    ? `rename ${shown(target)}, whose name no import can spell, and import it by the new name.`
    : `${before}${shown(written, Infinity)}${after}`;
}
