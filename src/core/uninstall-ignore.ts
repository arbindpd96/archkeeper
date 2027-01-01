import { blockParts, parseBlocks } from './blocks-file.js';
import type { Brand } from './brand.js';
import type { Lock } from './lock.js';
import { GITIGNORE_FILE } from './manifest-schema.js';
import { pathSafetyProblem } from './path-safety.js';
import { foldedPath } from './paths.js';
import type { Snapshot } from './plan-types.js';
import { compareText } from './text.js';

/**
 * One path that a line of a kit `.gitignore` block names.
 * A line with no slash, such as `CLAUDE.local.md`, ignores that name in every folder (`anywhere`).
 */
export interface IgnoreTarget {
  readonly path: string;
  readonly anywhere: boolean;
}

/**
 * The project files that a kit `.gitignore` block names.
 * `unsearched` marks a name that was not found, though the CLI could not search every folder.
 */
export type Ignored = ReadonlyMap<string, 'found' | 'unsearched'>;

// A line that names one path: no glob, negation, comment, escape or folder slash at its end.
const LITERAL = /^\/?[^*?[\]!#\\\s][^*?[\]\\]*$/u;

function literals(body: string): IgnoreTarget[] {
  return body
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => LITERAL.test(line) && !line.endsWith('/'))
    .map((line) => ({ path: line.replace(/^\//u, ''), anywhere: !line.includes('/') }))
    .filter(({ path }) => pathSafetyProblem(path) === undefined);
}

/**
 * The paths the kit's blocks in `.gitignore` name one by one, without the lines that hold a glob.
 * The CLI looks for them in the project before it plans an update or uninstall.
 */
export function ignoreTargets(lock: Lock, snapshot: Snapshot, brand: Brand): IgnoreTarget[] {
  const state = snapshot.get(GITIGNORE_FILE);
  if (!lock.blocks.has(GITIGNORE_FILE) || state?.kind !== 'file') return [];
  const parts = blockParts(parseBlocks(GITIGNORE_FILE, state.content, brand));
  const targets = [...parts.values()].flatMap((part) => literals(part.body));
  return [...new Map(targets.map((target) => [JSON.stringify(target), target])).values()];
}

// Git ignores case on some systems. Elsewhere this at most keeps a block that could go.
function ignores({ path, anywhere }: IgnoreTarget, present: string): boolean {
  const [name, file] = [foldedPath(path), foldedPath(present)];
  return file === name || (anywhere && file.endsWith(`/${name}`));
}

function ignoredFiles(found: string, unsearched: string): string {
  if (found === '') return `${unsearched} in any folder, and the kit could not search every folder for one`;
  if (unsearched === '') return found;
  return `${found}, and may ignore ${unsearched} in a folder the kit could not search`;
}

/**
 * Why a `.gitignore` block stays, or undefined when it names no file the project holds.
 * Without it, files such as local settings with tokens would show in `git status` and could be committed.
 */
export function stillIgnoring(body: string, present: Ignored): string | undefined {
  const all = new Set(
    literals(body).flatMap((target) =>
      [...present.keys()].filter((file) => ignores(target, file)).sort(compareText),
    ),
  );
  if (all.size === 0) return undefined;
  const found = [...all].filter((file) => present.get(file) === 'found').join(' and ');
  const unsearched = [...all].filter((file) => present.get(file) === 'unsearched').join(' and ');
  const them = all.size === 1 ? 'it' : 'them';
  return `it ignores ${ignoredFiles(found, unsearched)}, which would show in git status without it; delete the block once you ignore ${them} elsewhere`;
}

/** {@link stillIgnoring} for a block of `.gitignore`; undefined for a block of any other file. */
export function ignoringBlock(path: string, body: string, present: Ignored): string | undefined {
  return path === GITIGNORE_FILE ? stillIgnoring(body, present) : undefined;
}
