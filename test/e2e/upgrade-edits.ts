import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { BRAND } from '../../src/core/brand.js';
import { writeFiles } from '../helpers.js';
import {
  applyUserEdits,
  changesBetween,
  DELETED_SKILL,
  EDITED_SKILL,
  readText,
  SETTINGS,
} from './user-edits.js';

/** The kit's hook that the user changed; every kit keeps it and puts its own beside it. */
export const EDITED_HOOK = `${BRAND.hookDir}/guard-bash.mjs`;
/** Three skills as releases before 0.4.0 call them: one the user edits, one they delete, one with Windows line endings. */
export const OLD_SKILLS = {
  edited: '.claude/skills/new-feature/SKILL.md',
  deleted: '.claude/skills/handoff/SKILL.md',
  windows: '.claude/skills/adr/SKILL.md',
};
const SHORT_SKILLS = {
  edited: EDITED_SKILL,
  deleted: DELETED_SKILL,
  windows: '.claude/skills/decide/SKILL.md',
};
export const MAP = 'docs/architecture.md';
/** The user's words for a line of the kit's feature-memory block, which a later kit may reword too. */
export const REWORDED = '- Ours: write **Done** down each evening.';

const KIT_LINE = /^- Before ending a session.*$/m;
const CONFLICT = /<{7} yours\n([\s\S]*?)\|{7} base\n[\s\S]*?\n?={7}\n[\s\S]*?>{7} [^\n]*\n/g;
const BACKUPS = `${BRAND.stateDir}/local/backup`;
const BASES = `${BRAND.stateDir}/base/`;

function changed(dir: string, file: string, change: (text: string) => string): void {
  const before = readText(dir, file);
  const after = change(before);
  if (after === before) throw new Error(`The user's edit of ${file} changed nothing`);
  writeFiles(dir, { [file]: after });
}

/** The three skills under the names that the release which set up these files gave them. */
export function skillsIn(files: Map<string, string>): typeof OLD_SKILLS {
  return files.has(OLD_SKILLS.edited) ? OLD_SKILLS : SHORT_SKILLS;
}

/** The edits of the lifecycle test, and a hook, the map, a skill with Windows line endings and a reworded line. */
export function applyUpgradeEdits(dir: string, skills: typeof OLD_SKILLS): void {
  applyUserEdits(dir, skills);
  changed(dir, 'AGENTS.md', (text) => text.replace(KIT_LINE, REWORDED));
  changed(dir, EDITED_HOOK, (text) => `${text}// Ours: keep.\n`);
  changed(dir, MAP, (text) => `${text}\nOurs: the ledger.\n`);
  changed(dir, skills.windows, (text) => `${text}\nOurs, on Windows.\n`.replaceAll('\n', '\r\n'));
}

const bare = (line: string): string => line.replace(/\r$/, '');

const linesIn = (files: Map<string, string>, file: string): string[] => (files.get(file) ?? '').split('\n');

/**
 * Returns the lines of each file that the user wrote, before `init` or after it.
 * Blank lines are left out, since the kit's blocks have them too.
 * So are the settings, where a comma moves with every entry; those are compared as JSON.
 */
export function ownLines(
  original: Map<string, string>,
  written: Map<string, string>,
  edited: Map<string, string>,
): Map<string, string[]> {
  const files = [...edited.keys()].filter((file) => file !== SETTINGS && !file.startsWith(BRAND.stateDir));
  const own = files.map((file): [string, string[]] => {
    const before = new Set(linesIn(original, file).map(bare));
    const kit = new Set(linesIn(written, file).map(bare));
    const isKits = (line: string): boolean => kit.has(line) && !(original.has(file) && before.has(line));
    return [file, linesIn(edited, file).filter((line) => bare(line) !== '' && !isKits(bare(line)))];
  });
  return new Map(own.filter(([, lines]) => lines.length > 0));
}

/** The user's lines that `after` no longer holds to the byte and in their order, each with its file. */
export function lostLines(own: Map<string, string[]>, after: Map<string, string>): string[] {
  return [...own].flatMap(([file, lines]) => {
    let rest = (after.get(file) ?? '').split('\n');
    return lines.flatMap((line) => {
      const at = rest.indexOf(line);
      if (at === -1) return [`${file}: ${line}`];
      rest = rest.slice(at + 1);
      return [];
    });
  });
}

/** The files from before `init` whose text `after` does not hold in one piece; the settings are compared as JSON. */
export function brokenFiles(original: Map<string, string>, after: Map<string, string>): string[] {
  const files = [...original].filter(([file]) => file !== SETTINGS);
  return files.filter(([file, text]) => after.get(file)?.includes(text) !== true).map(([file]) => file);
}

/** How many conflicts are marked in a text. */
export const conflictsIn = (text: string): number => [...text.matchAll(CONFLICT)].length;

/** What waits for the user on disk: sidecars, and files with a conflict marked in them. */
export function waitingIn(files: Map<string, string>): { sidecars: string[]; conflicts: string[] } {
  return {
    sidecars: [...files.keys()].filter((file) => file.endsWith(BRAND.sidecarSuffix)),
    conflicts: [...files].filter(([, text]) => text.includes('<<<<<<< yours\n')).map(([file]) => file),
  };
}

/** Finishes as docs/update-and-uninstall.md says: keeps the user's side of each conflict. */
export function keepYours(dir: string, conflicts: readonly string[]): void {
  for (const file of conflicts) changed(dir, file, (text) => text.replaceAll(CONFLICT, '$1'));
}

type Saved = Readonly<Record<string, { readonly type: string; readonly blob?: string }>>;

/**
 * Lists the files an apply changed or removed whose bytes from before are not in the project's newest backup.
 * An apply also tidies up its base copies and old backups, which no backup holds and which are left out.
 */
export function notBackedUp(dir: string, before: Map<string, string>, after: Map<string, string>): string[] {
  const folder = path.join(dir, newestBackup(dir));
  const { paths } = JSON.parse(readFileSync(path.join(folder, 'manifest.json'), 'utf8')) as { paths: Saved };
  const saved = (file: string): string | undefined => {
    const blob = paths[file]?.blob;
    return blob === undefined
      ? undefined
      : gunzipSync(readFileSync(path.join(folder, blob))).toString('latin1');
  };
  const { changed: rewritten, removed } = changesBetween(before, after);
  const touched = [...rewritten, ...removed].filter(
    (file) => !file.startsWith(BASES) && !file.startsWith(`${BACKUPS}/`),
  );
  return touched.filter((file) => saved(file) !== before.get(file));
}

function newestBackup(dir: string): string {
  const newest = readdirSync(path.join(dir, BACKUPS)).sort().at(-1);
  if (newest === undefined) throw new Error(`${BACKUPS} is empty`);
  return `${BACKUPS}/${newest}`;
}

/** The project's files after `uninstall`: the user's, those the user changed, and no other. */
export function filesLeft(original: Map<string, string>, more: readonly string[]): string[] {
  return [...new Set([...original.keys(), SETTINGS, ...more])].sort();
}

/** Whether two snapshots hold the same files with the same bytes. */
export function isSame(before: Map<string, string>, after: Map<string, string>): boolean {
  return Object.values(changesBetween(before, after)).every((files: string[]) => files.length === 0);
}
