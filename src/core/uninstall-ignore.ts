import { blockParts, parseBlocks } from './blocks-file.js';
import type { Brand } from './brand.js';
import type { Lock } from './lock.js';
import { GITIGNORE_FILE } from './manifest-schema.js';
import { pathSafetyProblem } from './path-safety.js';
import { foldedPath } from './paths.js';
import type { Snapshot } from './plan-types.js';
import { compareText } from './text.js';

/**
 * One path a kit `.gitignore` block names line by line: a line with no slash, such as `CLAUDE.local.md`, ignores
 * that name in every folder (`anywhere`), while one with a leading or inner slash names a path from the root.
 */
export interface IgnoreTarget {
  readonly path: string;
  readonly anywhere: boolean;
}

/**
 * The project paths a kit `.gitignore` block names that exist (`found`), and each name the CLI looked for without
 * finding one, though it could not search every folder (`unsearched`).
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
 * The paths the kit's blocks in `.gitignore` name one by one, such as `CLAUDE.local.md` in any folder and
 * `.claude/settings.local.json` at the root; the CLI checks which of them the project holds before update and
 * uninstall plan.
 */
export function ignoreTargets(lock: Lock, snapshot: Snapshot, brand: Brand): IgnoreTarget[] {
  const state = snapshot.get(GITIGNORE_FILE);
  if (!lock.blocks.has(GITIGNORE_FILE) || state?.kind !== 'file') return [];
  const parts = blockParts(parseBlocks(GITIGNORE_FILE, state.content, brand));
  const targets = [...parts.values()].flatMap((part) => literals(part.body));
  return [...new Map(targets.map((target) => [JSON.stringify(target), target])).values()];
}

// In folded case, as git matches names where case does not count; elsewhere that keeps a block it could take out.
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
 * Why a `.gitignore` block whose lines name files the project holds stays, or undefined when it names none: taking
 * it out would put them, such as personal memory or local settings with tokens, in `git status` (#41's security note).
 * `present` holds the project paths found, a nested `src/api/CLAUDE.local.md` among them, and a name whose search was
 * incomplete counts too, and is named beside those found. {@link ignoringBlock} asks it only for `.gitignore`.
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

/**
 * Why a kit block that update or uninstall would take out of `path` stays: in `.gitignore`, while it ignores a file
 * the project holds (#41), so git status never shows that file; undefined otherwise.
 */
export function ignoringBlock(path: string, body: string, present: Ignored): string | undefined {
  return path === GITIGNORE_FILE ? stillIgnoring(body, present) : undefined;
}
