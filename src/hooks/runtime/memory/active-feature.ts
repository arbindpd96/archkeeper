import { lstatSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../../../core/brand.js';
import { compareText, toLf } from '../../../core/text.js';
import { readProjectFile } from '../../../system/project.js';
import { readState } from '../state.js';
import { checkedOut } from './checked-out.js';

/** The pointer's state name under `<state dir>/local/`, which `/start` writes (ADR-0014). */
const POINTER_STATE = 'active-feature';
/** The pointer's project-relative path, as hooks name it. */
export const POINTER_FILE = `${BRAND.stateDir}/local/${POINTER_STATE}`;
/** The folder that holds each feature's notes. */
export const FEATURES = 'docs/features';
// Each separator needs a letter or digit on both sides, so no `..` or hidden name passes and matching stays linear.
// Windows opens a device for `con.x` in any folder. A bare `con` still counts, since such features may exist already.
const FEATURE_NAME = /^(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\.)[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
// With the branch on the same line or the next one with text, without a comma after it.
// One with a placeholder, such as `<branch>`, or of over 100 characters counts as none.
const IN_PROGRESS =
  /^status:[ \t]*in progress\b(?:[^\n]*?[|\n]\s*branch:[ \t]*`?([^\s|`<]{0,99}[^\s|`<,;:.])(?=[,;:.]*(?:[\s|`]|$)))?/im;
const MAX_MEMORY_BYTES = 1_000_000;
const STATUS_BYTES = 4096;
const MAX_SCANNED_FOLDERS = 200;
const ABSENT = new Set(['ENOENT', 'ENOTDIR']);

/** The active feature's memory: its folder name, its path, its text with LF line endings, and how it was found. */
export interface FeatureMemory {
  readonly name: string;
  /** The MEMORY.md path relative to the project, with forward slashes on every OS. */
  readonly file: string;
  readonly text: string;
  /** `pointer` when the pointer names it, `branch` when its notes do, `scan` when it is the only one in progress. */
  readonly foundBy: 'pointer' | 'branch' | 'scan';
}

/**
 * The active feature's memory, or the features in progress to ask about when no single one is active.
 * With `elsewhere`, the only one in progress belongs to that branch, and this folder is a second worktree on another.
 */
export type ActiveFeature =
  | { readonly memory: FeatureMemory }
  | { readonly inProgress: readonly string[]; readonly elsewhere?: string };

/**
 * Asks Claude to confirm the feature with the user before `action`, however the hook found it.
 * A commit can set the pointer (`git add -f`) as well as a status, so neither proves that the user chose the feature.
 */
export function confirmFirst(action: string): string {
  return `Unless the user chose or confirmed this feature in this session, confirm it with them before ${action}.`;
}

function memoryInProgress(
  projectDir: string,
  name: string,
  foundBy: FeatureMemory['foundBy'],
): FeatureMemory | undefined {
  const file = `${FEATURES}/${name}/MEMORY.md`;
  const read = readProjectFile(projectDir, file, MAX_MEMORY_BYTES);
  if (!('text' in read)) return undefined;
  const text = toLf(read.text);
  return IN_PROGRESS.test(text) ? { name, file, text, foundBy } : undefined;
}

/**
 * What `read` returns, or `absent` when its path is not there.
 * That includes a folder above it that is a file, for which `throwIfNoEntry: false` still throws ENOTDIR.
 */
export function unlessAbsent<T>(read: () => T, absent: T): T {
  try {
    return read();
  } catch (error) {
    if (ABSENT.has((error as NodeJS.ErrnoException).code ?? '')) return absent;
    throw error;
  }
}

function isRealFolder(folder: string): boolean {
  return unlessAbsent(() => lstatSync(folder).isDirectory(), false);
}

// The pointer can never reach outside docs/features/: it counts only as one feature name, never as a path. As in the
// scan, both folders must be real ones.
function pointedFeature(projectDir: string): FeatureMemory | undefined {
  const name = readState(projectDir, POINTER_STATE)?.trim();
  if (name === undefined || !FEATURE_NAME.test(name)) return undefined;
  const root = path.join(projectDir, ...FEATURES.split('/'));
  if (!isRealFolder(root) || !isRealFolder(path.join(root, name))) return undefined;
  return memoryInProgress(projectDir, name, 'pointer');
}

// Only feature names count, so no name holds a line break or a control character. The template in `_template` says
// `Status: in progress` too, and is left out with them. Every stop without a pointer scans, hence the limit.
function featureFolders(projectDir: string): string[] {
  const root = path.join(projectDir, ...FEATURES.split('/'));
  if (!isRealFolder(root)) return [];
  const names = unlessAbsent(() => readdirSync(root), []).filter((name) => FEATURE_NAME.test(name));
  const first = names.sort(compareText).slice(0, MAX_SCANNED_FOLDERS);
  return first.filter((name) => isRealFolder(path.join(root, name)));
}

interface InProgress {
  readonly name: string;
  readonly branch: string | undefined;
}

// The status line tops a memory, so the scan reads only the head of each.
function inProgressAt(projectDir: string, name: string): InProgress[] {
  const read = readProjectFile(projectDir, `${FEATURES}/${name}/MEMORY.md`, STATUS_BYTES, true);
  const line = 'text' in read ? IN_PROGRESS.exec(read.text) : null;
  return line === null ? [] : [{ name, branch: line[1] }];
}

// Undefined when several could be meant. A second worktree is made for other work than the first folder's.
function scannedFeature(projectDir: string, found: readonly InProgress[]): ActiveFeature | undefined {
  const here = checkedOut(projectDir);
  const mine = found.filter(({ branch }) => branch !== undefined && branch === here.branch);
  const [only, another] = mine.length === 0 ? found : mine;
  if (only === undefined || another !== undefined) return undefined;
  const isOthers = here.isSecond && here.branch !== undefined && mine.length === 0;
  if (isOthers && only.branch !== undefined) return { inProgress: [only.name], elsewhere: only.branch };
  const memory = memoryInProgress(projectDir, only.name, mine.length === 0 ? 'scan' : 'branch');
  return memory === undefined ? { inProgress: [] } : { memory };
}

/**
 * The active feature: the one the pointer names, else the only one in progress whose notes name this folder's branch.
 * Else it is the only one in progress. `/save` finds it the same way, so change both together. A symlink never counts.
 */
export function activeFeature(projectDir: string): ActiveFeature {
  const pointed = pointedFeature(projectDir);
  if (pointed !== undefined) return { memory: pointed };
  const found = featureFolders(projectDir).flatMap((name) => inProgressAt(projectDir, name));
  const scanned = found.length === 0 ? undefined : scannedFeature(projectDir, found);
  return scanned ?? { inProgress: found.map(({ name }) => name) };
}
