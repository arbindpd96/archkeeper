import { WORDS } from '../command-words.js';
import { baseName, folderOf } from '../paths.js';
import {
  type CheckContext,
  type Draft,
  errorIf,
  filesWithImports,
  LOCAL_MEMORY,
  type ReadFile,
  surelyLoads,
  type Unplaced,
} from './check-context.js';
import { importAdvice, shown } from './fix-text.js';
import { danglingAt, looksLikeFile, type Target, upToExtension } from './import-target.js';
import { withoutTail } from './line-map.js';
import type { FoundImport } from './memory-file.js';

const PLACEHOLDER = /[<>{}$]/;
const MARKDOWN_ESCAPE = /\\([!-/:-@[-`{-~])/g;
const GUARDED = /^\/(?:\/|\?\?\/|(?:net|network|\.vol|\.file|\.nofollow|\.resolve)(?:\/|$)|home\/?$)/;
// How far past a word the next words of its line are looked at, and how many of them.
const NEAR = 400;
const MAX_WORDS = 8;

/** An import being checked, with the file that holds it. */
export interface CheckedImport extends FoundImport {
  readonly context: CheckContext;
  readonly file: ReadFile;
}

type Checked = CheckedImport;

/** A check of one import that comes before those of this file, which only have their say where it finds nothing. */
export type ImportCheck = (checked: CheckedImport) => Unplaced | undefined;

function outsideFinding({ import: { path }, file }: Checked): Unplaced | undefined {
  const mayBeAlias = /^\/[^/]/.test(path);
  if (mayBeAlias && !looksLikeFile(path)) return undefined;
  const personal = baseName(file.path) === LOCAL_MEMORY;
  const dropped = GUARDED.test(path)
    ? ' Claude Code may also refuse this kind of path without saying so.'
    : '';
  return {
    id: 'MEM-07',
    severity: 'info',
    problem: `@${shown(path)} is outside the project, so ${WORDS.check} did not check it.`,
    why: `Claude Code loads it only on machines that have this file, once the person approves outside imports.${dropped}`,
    fix: personal
      ? 'nothing is required; delete the line if you no longer need the file.'
      : `${mayBeAlias ? 'if it is a path alias in code, put it in backticks; ' : ''}if teammates need it, copy it into the project and import it from there; if it is personal, move the import to ${LOCAL_MEMORY}.`,
  };
}

const UNCHECKED: Partial<Record<Target['kind'], readonly [reason: string, fix: string]>> = {
  private: [
    `its name is one that holds secrets or personal settings, which ${WORDS.check} never reads`,
    'remove the import if the file holds secrets.',
  ],
  'linked-out': [
    'it goes through a link that leaves the project',
    'nothing is required; copy the file into the project if every teammate needs it.',
  ],
  unreadable: ['the system refuses to look it up', 'check the permissions of the folders on its path.'],
};

function uncheckedFinding({ import: { path }, target }: Checked): Unplaced | undefined {
  const words = UNCHECKED[target.kind];
  if (words === undefined) return undefined;
  return {
    id: 'MEM-19',
    severity: 'info',
    problem: `${WORDS.check} could not check the file @${shown(path)} names: ${words[0]}.`,
    why: 'its imports are not checked, and Claude Code may still load it.',
    fix: words[1],
  };
}

function wordsAfter({ context, file, import: { offset } }: Checked): string[] {
  if (offset === undefined) return [];
  const near = context.graph.memoryFile(file.path).lfText.slice(offset + 1, offset + NEAR);
  const [line = ''] = near.split('\n', 1);
  return line.split(/[ \t]+/).slice(0, MAX_WORDS);
}

// What the writer may have meant by a word Claude Code reads as another path, the closest reading first.
function rewrites(checked: Checked): string[] {
  const word = checked.import.raw.slice(1).split('#', 1)[0] ?? '';
  const words = wordsAfter(checked);
  const joined = words.slice(1).map((_, index) => words.slice(0, index + 2).join(' '));
  const readings = [
    checked.import.path,
    ...joined,
    word.replaceAll('\\', '/'),
    word.replace(MARKDOWN_ESCAPE, '$1'),
  ].flatMap((reading) => {
    const plain = reading.replaceAll(String.raw`\ `, ' ');
    return [plain, plain.replace(/[.,;:!?)\]*'"]$/, ''), withoutTail(plain), upToExtension(plain)];
  });
  if (checked.target.kind === 'missing') readings.push(`${checked.import.path}.md`);
  return [...new Set(readings)].filter((reading) => reading !== '' && reading !== checked.import.path);
}

/** MEM-02 for an import that Claude Code reads as another path than the file it was written for. */
export function rewrittenFinding(checked: CheckedImport): Unplaced | undefined {
  const { context, file, import: found } = checked;
  const meant = rewrites(checked)
    .map((path) => context.graph.targetOf(file.path, path))
    .find(({ kind }) => kind === 'file');
  if (meant === undefined) return undefined;
  const loaded = surelyLoads(context, meant.path);
  const name = shown(meant.named);
  const advice = meant.named.includes(' ') ? 'write ' : 'end the import with a space or a line break: ';
  // A word that only lacks an extension, such as a person's name, may not mean the file.
  const isGuess = baseName(meant.named) === `${baseName(found.path)}.md`;
  return {
    id: 'MEM-02',
    severity: loaded ? 'info' : errorIf(file.certain && !isGuess),
    problem: `Claude Code reads this import as ${shown(found.path)}, which is not a file, so it does not load ${name}.`,
    why: loaded
      ? 'another import loads that file, so only this line does nothing.'
      : 'an import path ends only at white space or at a backslash, so punctuation after it counts and a space cuts it.',
    fix: importAdvice(file.path, meant.named, advice),
  };
}

function spelledFinding({ file, import: { path }, target }: Checked): Unplaced {
  return {
    id: 'MEM-06',
    severity: 'warn',
    problem: `@${shown(path)} names ${shown(target.named)} only on a file system that takes other letter cases and Unicode forms for the same name.`,
    why: 'it loads there, such as on macOS by default, but not on a stricter one, as in Linux CI.',
    fix: importAdvice(file.path, target.named, 'write '),
  };
}

function fragmentFinding({ import: { raw, path }, target }: Checked): Unplaced | undefined {
  // The # of a link's address comes after its text's import, as in [@a.md](a.md#b).
  const [written = '', ...rest] = raw.replaceAll(String.raw`\ `, ' ').split('#');
  const fragment = withoutTail(rest.join('#'));
  if (written !== `@${path}` || fragment === '') return undefined;
  return {
    id: 'MEM-02',
    severity: 'info',
    problem: `the whole of ${shown(target.named)} loads here, not only its section #${shown(fragment)}.`,
    why: 'Claude Code cuts an import path at the first #.',
    fix: `write @${shown(path)} without the section, or move that section to a file of its own.`,
  };
}

// The file the writer may have meant: the same path from the project's root, or the one file with that name.
function suggestion({ context, file, import: { path } }: Checked): string | undefined {
  const fromRoot = folderOf(file.path) === '' ? undefined : context.graph.targetOf('', path);
  if (fromRoot?.kind === 'file') return fromRoot.named;
  const [only, other] = context.filesNamed(baseName(path));
  return other === undefined && only !== file.path ? only : undefined;
}

function missingFinding(checked: Checked): Unplaced | undefined {
  const { context, file, import: found, target } = checked;
  const { path } = found;
  if (PLACEHOLDER.test(path) || !looksLikeFile(path)) return undefined;
  const dependency = context.isDependency(path, file.path);
  if (dependency === true) return undefined;
  const meant = suggestion(checked);
  return {
    id: 'MEM-01',
    severity: dependency === 'unknown' ? 'info' : errorIf(file.certain),
    problem: `@${shown(path)} names a file that does not exist, so Claude Code loads nothing for this import.`,
    why:
      dependency === 'unknown'
        ? `the word may name a package instead: ${WORDS.check} could not read a package.json, or another one of this workspace may list it.`
        : 'an import is looked up from the folder of the file that holds it, and a missing one is skipped without a message.',
    fix:
      meant === undefined
        ? 'correct the path, or delete the line.'
        : importAdvice(file.path, meant, 'change it to ', ' (a file with that name), or delete the line.'),
    missing: danglingAt(context.view, target.path) ?? target.path,
  };
}

function findingOf(checked: Checked): Unplaced | undefined {
  const { target } = checked;
  if (target.kind === 'outside') return outsideFinding(checked);
  if (target.kind === 'missing') return rewrittenFinding(checked) ?? missingFinding(checked);
  if (target.kind === 'not-text') return rewrittenFinding(checked);
  if (target.kind !== 'file') return uncheckedFinding(checked);
  return target.misspelled ? spelledFinding(checked) : fragmentFinding(checked);
}

/** MEM-01, MEM-02, MEM-06, MEM-07 and MEM-19 for each import Claude Code reads and may follow. */
export function importFindings(context: CheckContext, first?: ImportCheck): Draft[] {
  return filesWithImports(context).flatMap((file) =>
    context.graph.memoryFile(file.path).imports.flatMap((found) => {
      const checked = { ...found, context, file };
      const finding = first?.(checked) ?? findingOf(checked);
      return finding === undefined ? [] : [{ ...finding, file: file.path, line: found.import.line }];
    }),
  );
}
