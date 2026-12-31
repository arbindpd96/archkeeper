import { BRAND } from '../brand.js';
import { kitLabel } from './conflict-text.js';
import type { PathMerge } from './merge-step.js';
import type { PlacedConflict } from './merged-text.js';

/** One conflict that `--conflict rej` keeps out of a file, where the user's lines stay. */
export interface Rejected extends PlacedConflict {
  /** The managed block it is in; absent for a whole file. */
  readonly block?: string;
}

/** The file that holds the kit changes a merge kept out of `path`; it never ends in `.md`, so no agent loads it. */
export function rejectPath(path: string): string {
  return `${path}.rej`;
}

function hunk({ line, block, conflict: { base, kit } }: Rejected): string[] {
  const range = (lines: readonly string[]): string => `${String(line)},${String(lines.length)}`;
  const where = block === undefined ? '' : ` ${block}`;
  return [
    `@@ -${range(base)} +${range(kit)} @@${where}`,
    ...base.map((text) => `-${text}`),
    ...kit.map((text) => `+${text}`),
  ];
}

const secondLine = (path: string, label: string): string => `+++ ${path} (${label}`;

/**
 * The text of a `.rej` file: a unified diff of what the kit changed at each conflict, whose lines start with `-` or
 * `+`, so none reads as a conflict marker. Each hunk names the line the user's own text is on, and its block. This
 * is the only place that decides the format.
 */
export function rejectText(path: string, rejected: readonly Rejected[], kitVersion: string): string {
  const lines = [`--- ${path}`, `${secondLine(path, kitLabel(kitVersion))})`, ...rejected.flatMap(hunk)];
  return `${lines.join('\n')}\n`;
}

/** The `.rej` file a plan writes for the conflicts of a path, as a part of its outcome; nothing without any. */
export function rejectChange(
  merge: Pick<PathMerge, 'path' | 'kitVersion'> | undefined,
  rejected: readonly Rejected[],
): { reject?: string } {
  if (merge === undefined || rejected.length === 0) return {};
  return { reject: rejectText(merge.path, rejected, merge.kitVersion) };
}

/** Whether a `.rej` file beside `path` is one the kit wrote, by its first lines: other tools write such files too. */
export function isKitReject(path: string, text: string): boolean {
  const [first, second] = text.split(/\r?\n/, 2);
  return first === `--- ${path}` && second?.startsWith(secondLine(path, `${BRAND.displayName}@`)) === true;
}
