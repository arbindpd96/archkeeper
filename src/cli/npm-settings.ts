import { existsSync } from 'node:fs';
import path from 'node:path';
import { PACKAGE_JSON } from '../core/detect-node.js';
import { escapeUnseen, shownPath } from '../core/shown.js';
import { countedBlanks, quoted } from '../core/text.js';
import { NPM } from '../hooks/runtime/stop/agreement.js';
import type { ProjectRead } from '../system/project.js';

const FILE = '.npmrc';
/** What npm starts for `npm run start` where package.json has no such script. */
const SERVER = 'server.js';
/** The settings that decide what npm runs; any other value stays unshown, since it may be a token. */
const DECIDES_WHAT_RUNS = /^(?:script-shell|node-options|workspaces?)$/;
const VARIABLE = /\\*\$\{[^${}?]+\??\}/g;
const ENTRY = /^([^=]+)(?:=(.*))?$/;
const COMMENT_OR_SECTION = /^\s*[;#]|^\[[^\]]*\]\s*$/;

/** A script or a value in quotes as a person must see it: nothing in it can move, hide or push away the rest. */
export function saidInFull(text: string): string {
  return escapeUnseen(quoted(countedBlanks(text)));
}

function unquoted(text: string): string {
  const inner = text.startsWith("'") ? text.slice(1, -1) : text;
  try {
    const value: unknown = JSON.parse(inner);
    return typeof value === 'string' ? value : inner;
  } catch {
    return inner;
  }
}

// As npm's own parser reads a key or a value, so that no spelling hides a setting from a person that npm follows.
function asNpmReads(raw: string): string {
  const text = raw.trim();
  if (/^(?:"[^]*"|'[^]*')$/.test(text)) return unquoted(text);
  const beforeComment = /^(?:\\[^]|[^\\;#])*\\?/.exec(text)?.[0] ?? '';
  return beforeComment.replace(/\\([\\;#])/g, '$1').trim();
}

function settingsOf(text: string): string[] {
  const said = text.split(/[\r\n]+/).flatMap((line) => {
    const [, rawKey, rawValue] = (COMMENT_OR_SECTION.test(line) ? null : ENTRY.exec(line)) ?? [];
    const key = asNpmReads(rawKey ?? '').replace(/(?<=[^])\[\]$/, '');
    if (key === '') return [];
    const decides = DECIDES_WHAT_RUNS.test(key.replace(VARIABLE, ''));
    return [decides ? `${shownPath(key)} ${saidInFull(asNpmReads(rawValue ?? 'true'))}` : shownPath(key)];
  });
  return [...new Set(said)];
}

/** What npm would run for a command, in words: its script in full, or the file npm starts where there is none. */
export function npmRunsSaid(
  rootReal: string,
  command: readonly string[],
  script: string | undefined,
): string | undefined {
  if (script !== undefined) return `${saidInFull(script)}, says ${PACKAGE_JSON}`;
  const [program = '', run, name] = command;
  const startsServer = NPM.test(program) && run === 'run' && name === 'start';
  if (!startsServer || !existsSync(path.join(rootReal, SERVER))) return undefined;
  return `no script of ${PACKAGE_JSON}; npm starts ${SERVER}`;
}

/** What each `.npmrc` that npm reads for a project sets, the project's own first, then those of the folders above. */
export function npmSettingsSaid(files: readonly ProjectRead[] = []): string[] {
  return files.flatMap((file, above) => {
    const settings = 'text' in file ? settingsOf(file.text) : [];
    return settings.length === 0 ? [] : [`${'../'.repeat(above)}${FILE} sets ${settings.join(', ')}`];
  });
}
