import { blockParts, parseBlocks } from './blocks-file.js';
import type { Brand } from './brand.js';
import type { Lock } from './lock.js';
import { GITIGNORE_FILE } from './manifest-schema.js';
import { pathSafetyProblem } from './path-safety.js';
import type { Snapshot } from './plan-types.js';

// A line that names one path: no glob, negation, comment, escape or folder slash at its end.
const LITERAL = /^\/?[^*?[\]!#\\\s][^*?[\]\\]*$/u;

function literals(body: string): string[] {
  return body
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => LITERAL.test(line) && !line.endsWith('/'))
    .map((line) => line.replace(/^\//u, ''))
    .filter((path) => pathSafetyProblem(path) === undefined);
}

/**
 * The project paths the kit's blocks in `.gitignore` name one by one, such as `CLAUDE.local.md` and
 * `.claude/settings.local.json`; the CLI checks which of them exist before uninstall plans.
 */
export function ignoreTargets(lock: Lock, snapshot: Snapshot, brand: Brand): string[] {
  const state = snapshot.get(GITIGNORE_FILE);
  if (!lock.blocks.has(GITIGNORE_FILE) || state?.kind !== 'file') return [];
  const parts = blockParts(parseBlocks(GITIGNORE_FILE, state.content, brand));
  return [...new Set([...parts.values()].flatMap((part) => literals(part.body)))];
}

/**
 * Why a `.gitignore` block whose lines name files the project holds stays, or undefined when it names none: taking
 * it out would put them, such as personal memory or local settings with tokens, in `git status` (#41's security note).
 * {@link ignoringBlock} asks it only for `.gitignore`.
 */
export function stillIgnoring(body: string, present: ReadonlySet<string>): string | undefined {
  const named = literals(body).filter((path) => present.has(path));
  if (named.length === 0) return undefined;
  const them = named.length === 1 ? 'it' : 'them';
  return `it ignores ${named.join(' and ')}, which would show in git status without it; delete the block once you ignore ${them} elsewhere`;
}

/**
 * Why a kit block that update or uninstall would take out of `path` stays: in `.gitignore`, while it ignores a file
 * the project holds (#41), so git status never shows that file; undefined otherwise.
 */
export function ignoringBlock(path: string, body: string, present: ReadonlySet<string>): string | undefined {
  return path === GITIGNORE_FILE ? stillIgnoring(body, present) : undefined;
}
