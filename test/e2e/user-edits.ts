import { readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { type ParseError, parse } from 'jsonc-parser';
import { BRAND } from '../../src/core/brand.js';
import { writeFiles } from '../helpers.js';

export const SETTINGS = '.claude/settings.json';
export const EDITED_SKILL = '.claude/skills/start/SKILL.md';
export const DELETED_SKILL = '.claude/skills/save/SKILL.md';
export const TEMPLATE_MEMORY = 'docs/features/_template/MEMORY.md';
export const OWN_MEMORY = 'docs/features/billing/MEMORY.md';

/** The user's text around the kit's blocks, with an accent, trailing spaces and no newline at the end. */
export const AROUND = {
  above: '# Café billing\n\nAsk Ada first.  \n\n',
  below: '\n## Ours\n\nNaïve notes, no newline',
};
/** The user's change inside the kit's `agent-rules` block of AGENTS.md. */
export const BLOCK_EDIT = { from: '## Principles', to: '## Our principles, naïve ones too' };
export const SETTINGS_COMMENT = '// Reviewed in PRs.';
export const USER_SETTINGS = {
  model: 'opus',
  hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo', args: ['café'] }] }] },
};
const NOTE = '\nOur own line, naïve and kept.\n';

/** Every file under `dir` but git's own, by its project path, with its bytes as text. */
export function snapshot(dir: string): Map<string, string> {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
    .filter((file) => !file.startsWith('.git/'));
  return new Map(files.sort().map((file) => [file, readFileSync(path.join(dir, file), 'latin1')]));
}

/** What changed between two snapshots, by path. */
export interface Changes {
  readonly added: string[];
  readonly changed: string[];
  readonly removed: string[];
}

export function changesBetween(before: Map<string, string>, after: Map<string, string>): Changes {
  const both = [...before.keys()].filter((file) => after.has(file));
  return {
    added: [...after.keys()].filter((file) => !before.has(file)),
    changed: both.filter((file) => before.get(file) !== after.get(file)),
    removed: [...before.keys()].filter((file) => !after.has(file)),
  };
}

export function readText(dir: string, file: string): string {
  return readFileSync(path.join(dir, file), 'utf8');
}

/** The settings as Claude Code reads them, comments allowed. */
export function readSettings(dir: string): Record<string, unknown> {
  const errors: ParseError[] = [];
  const settings = parse(readText(dir, SETTINGS), errors, { allowTrailingComma: true }) as unknown;
  if (errors.length > 0) throw new Error(`${SETTINGS} is not valid JSON with comments`);
  return settings as Record<string, unknown>;
}

function edit(dir: string, file: string, change: (text: string) => string): void {
  const before = readText(dir, file);
  const after = change(before);
  if (after === before) throw new Error(`The user's edit of ${file} changed nothing`);
  writeFiles(dir, { [file]: after });
}

function editSettings(dir: string): void {
  const settings = readSettings(dir) as { hooks: Record<string, unknown[]> };
  const Stop = [...(settings.hooks.Stop ?? []), ...USER_SETTINGS.hooks.Stop];
  const edited = { ...settings, model: USER_SETTINGS.model, hooks: { ...settings.hooks, Stop } };
  const [brace, ...rest] = JSON.stringify(edited, null, 2).split('\n');
  writeFiles(dir, { [SETTINGS]: [brace, `  ${SETTINGS_COMMENT}`, ...rest, ''].join('\n') });
}

/**
 * The edits #43 names: around and inside a block, a hook in the settings, a skill, two memories, a deleted file.
 * `skills` names the skill to edit and the one to delete, for a kit that calls them otherwise than this one.
 */
export function applyUserEdits(dir: string, skills = { edited: EDITED_SKILL, deleted: DELETED_SKILL }): void {
  const around = (text: string): string => `${AROUND.above}${text}${AROUND.below}`;
  edit(dir, 'CLAUDE.md', around);
  edit(dir, 'AGENTS.md', (text) => around(text.replace(BLOCK_EDIT.from, BLOCK_EDIT.to)));
  editSettings(dir);
  edit(dir, skills.edited, (text) => `${text}${NOTE}`);
  edit(dir, TEMPLATE_MEMORY, (text) => `${text}${NOTE}`);
  writeFiles(dir, { [OWN_MEMORY]: `# Feature: billing\n\nStatus: in progress | Branch: main\n${NOTE}` });
  rmSync(path.join(dir, skills.deleted));
}

/** The kit's block `id` in a Markdown file, markers included, or undefined when it has none. */
export function blockIn(text: string, id: string): string | undefined {
  const [begin, end] = ['begin', 'end'].map((edge) => `<!-- ${BRAND.markerPrefix}:${edge} ${id}`);
  const from = text.indexOf(begin ?? '');
  const to = text.indexOf(end ?? '', from);
  return from === -1 || to === -1 ? undefined : text.slice(from, text.indexOf('-->', to) + 3);
}
