import { lstatSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { BRAND, type Brand } from '../../../core/brand.js';
import { exactHash } from '../../../core/hash.js';
import { isRecord, withoutBom } from '../../../core/text.js';
import { type ProjectRead, readProjectFile, realOrUndefined } from '../../../system/project.js';
import { prepareLocalState, readState, type StateWrite, writeState } from '../state.js';

const STATE = 'stop-agreed';
const MAX_BYTES = 1_000_000;
/** The first word of a command that npm runs, on Windows too. */
export const NPM = /^npm(?:\.exe)?$/i;

/**
 * What a test command runs as the project's files stand, with a hash to agree to, or why that cannot be read.
 * `settings` are the `.npmrc` files npm reads, the project's own first.
 */
export type CommandMeaning =
  | { readonly id: string; readonly script?: string; readonly settings?: readonly ProjectRead[] }
  | { readonly problem: string };

function scriptsOf(text: string): Readonly<Record<string, unknown>> {
  const manifest: unknown = JSON.parse(withoutBom(text));
  return isRecord(manifest) && isRecord(manifest.scripts) ? manifest.scripts : {};
}

// In a workspace package npm takes the .npmrc of the workspace root above. --no-workspaces would not stop that when a
// script starts npm again. The .npmrc in the home folder is the user's own, not a project's.
function npmSettings(folder: string): ProjectRead[] {
  const parent = path.dirname(folder);
  const last = parent === folder || parent === realOrUndefined(homedir());
  return [readProjectFile(folder, '.npmrc', MAX_BYTES)].concat(last ? [] : npmSettings(parent));
}

/**
 * What agreeing to a test command covers: for npm its scripts and settings too, for any other program the command alone.
 * Scripts of workspace packages are not covered.
 */
export function commandMeaning(projectDir: string, command: readonly string[]): CommandMeaning {
  if (!NPM.test(command[0] ?? '')) return { id: exactHash(JSON.stringify(command)) };
  // Without a package.json here npm would take a parent folder's, so there is nothing to agree to.
  const manifest = readProjectFile(projectDir, 'package.json', MAX_BYTES);
  const settings = npmSettings(realpathSync.native(projectDir));
  if ('text' in manifest && !settings.some((read) => 'problem' in read)) {
    try {
      const scripts = scriptsOf(manifest.text);
      const script = scripts[command[1] === 'test' ? 'test' : (command[2] ?? '')];
      // All scripts, since one runs another. In .npmrc, `script-shell` names the program npm runs them with.
      const id = exactHash(JSON.stringify([command, scripts, settings]));
      return typeof script === 'string' ? { id, settings, script } : { id, settings };
    } catch {
      // A package.json that is no JSON is a problem the user hears of, as below.
    }
  }
  return { problem: 'package.json or .npmrc cannot be read' };
}

// Bound to this folder on this disk by its path and inode. An agreement that arrives with the project's files, in a
// commit or an archive, therefore does not count.
function sealed(projectDir: string, meaning: string, brand: Brand): string {
  const local = path.join(projectDir, brand.stateDir, 'local');
  const place = `${realpathSync.native(projectDir)}\0${String(lstatSync(local, { bigint: true }).ino)}`;
  return exactHash(`${place}\0${meaning}`);
}

/** Whether the user agreed, in this folder on this computer, to exactly what the command now means. */
export function isAgreed(projectDir: string, meaning: string, brand: Brand = BRAND): boolean {
  try {
    return readState(projectDir, STATE, brand)?.trim() === sealed(projectDir, meaning, brand);
  } catch {
    return false;
  }
}

/** Records the user's yes to what a test command means, which init and update do and no hook ever does. */
export function recordAgreement(projectDir: string, meaning: string, brand: Brand = BRAND): StateWrite {
  const prepared = prepareLocalState(projectDir, brand);
  if (!prepared.written) return prepared;
  return writeState(projectDir, STATE, `${sealed(projectDir, meaning, brand)}\n`, brand);
}
