import { lstatSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../../../core/brand.js';
import { compareText, toLf } from '../../../core/text.js';
import { readProjectFile } from '../../../system/project.js';
import { readState } from '../state.js';

/** The pointer's state name under `<state dir>/local/`, which `/new-feature` writes (ADR-0014). */
const POINTER_STATE = 'active-feature';
/** The pointer's project-relative path, as hooks name it. */
export const POINTER_FILE = `${BRAND.stateDir}/local/${POINTER_STATE}`;
const FEATURES = 'docs/features';
// Each separator needs a letter or digit on both sides, so no `..` or hidden name passes and matching stays linear.
// Windows opens a device for `con.x` in any folder; a bare `con` counted before dots did, so it still does.
const FEATURE_NAME = /^(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\.)[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const IN_PROGRESS = /^status:[ \t]*in progress\b/im;
const MAX_MEMORY_BYTES = 1_000_000;
const STATUS_BYTES = 4096;
const MAX_SCANNED_FOLDERS = 200;
const ABSENT = new Set(['ENOENT', 'ENOTDIR']);

/** The active feature's memory: its folder name, its path, its text with LF line endings, and how it was found. */
export interface FeatureMemory {
  readonly name: string;
  /** The MEMORY.md path relative to the project, with forward slashes on every OS (6d2d423). */
  readonly file: string;
  readonly text: string;
  /** `pointer` when the pointer names the feature, `scan` when its MEMORY.md is the only one in progress. */
  readonly foundBy: 'pointer' | 'scan';
}

/** The active feature's memory, or the features in progress to ask about when no single one is active. */
export type ActiveFeature = { readonly memory: FeatureMemory } | { readonly inProgress: readonly string[] };

/**
 * What both memory hooks ask before Claude acts on, or edits, the active memory however they found it: a commit can
 * set the pointer (`git add -f`) as well as a status, so neither proves that the user chose the feature.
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

// A path is absent too when a folder above it is a file, for which `throwIfNoEntry: false` still throws ENOTDIR.
function unlessAbsent<T>(read: () => T, absent: T): T {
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

// The pointer counts only as one feature name, never a path, and only for a real folder in a real docs/features, as
// in the scan, so it can never reach outside docs/features/.
function pointedFeature(projectDir: string): FeatureMemory | undefined {
  const name = readState(projectDir, POINTER_STATE)?.trim();
  if (name === undefined || !FEATURE_NAME.test(name)) return undefined;
  const root = path.join(projectDir, ...FEATURES.split('/'));
  if (!isRealFolder(root) || !isRealFolder(path.join(root, name))) return undefined;
  return memoryInProgress(projectDir, name, 'pointer');
}

// Only feature names count, as for the pointer: no name holds a line break or a control character, and the template
// in `_template`, which says `Status: in progress` too, never counts. A Stop with no pointer scans, so at most 200.
function featureFolders(projectDir: string): string[] {
  const root = path.join(projectDir, ...FEATURES.split('/'));
  if (!isRealFolder(root)) return [];
  const names = unlessAbsent(() => readdirSync(root), []).filter((name) => FEATURE_NAME.test(name));
  const first = names.sort(compareText).slice(0, MAX_SCANNED_FOLDERS);
  return first.filter((name) => isRealFolder(path.join(root, name)));
}

// The status line tops a memory, so the scan reads only the head of each.
function saysInProgress(projectDir: string, name: string): boolean {
  const read = readProjectFile(projectDir, `${FEATURES}/${name}/MEMORY.md`, STATUS_BYTES, true);
  return 'text' in read && IN_PROGRESS.test(read.text);
}

/**
 * The active feature, found as `/handoff` finds it (the v0.1-m5-memory decision of 2026-10-17): the folder the
 * pointer names, when it holds one feature name whose MEMORY.md says `Status: in progress`; else the only MEMORY.md
 * in a folder of `docs/features/` with such a name that says so in its first 4 KB, among the first 200 folders. A
 * feature name is lowercase letters and digits joined by single hyphens or single dots, such as `v0.1-login` (the
 * decision of 2026-12-28). A MEMORY.md, a feature folder or a `docs/features` that is a symlink never counts, and
 * neither does a file outside the project.
 */
export function activeFeature(projectDir: string): ActiveFeature {
  const pointed = pointedFeature(projectDir);
  if (pointed !== undefined) return { memory: pointed };
  const inProgress = featureFolders(projectDir).filter((name) => saysInProgress(projectDir, name));
  const [only] = inProgress;
  if (inProgress.length !== 1 || only === undefined) return { inProgress };
  const memory = memoryInProgress(projectDir, only, 'scan');
  return memory === undefined ? { inProgress: [] } : { memory };
}
