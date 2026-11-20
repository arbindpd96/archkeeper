import fc from 'fast-check';
import { parse } from 'jsonc-parser';
import { parseBlocks } from '../src/core/blocks-file.js';
import { SETTINGS_FILE, MCP_FILE } from '../src/core/manifest-schema.js';
import type { Ownable, PathState } from '../src/core/plan-types.js';
import type { RenderedEntry, RenderTree } from '../src/core/render-tree.js';
import { blockEntry, denyEntry, fileEntry, snapshotOf, TEST_BRAND, textAt, treeOf } from './plan-fixtures.js';

/** The kit rules a version may write, each owned by its list and exact string. */
export const RULES = ['Read(**/.env)', 'Bash(rm -rf:*)', 'Bash(git push --force:*)', 'Read(**/.env.*)'];
/** The blocks of AGENTS.md: `gamma` belongs to a module the next version's config leaves out, `delta` is new. */
export const BLOCKS = ['alpha', 'beta', 'gamma'] as const;
/** A user file in a kit folder, which no manifest could own. */
export const USER_FILE = `${TEST_BRAND.rulesDir}/mine.md`;
/** The sidecar of the owned rule file. */
export const RULE_SIDECAR = `rule.md${TEST_BRAND.sidecarSuffix}`;

const kitLine = fc.stringMatching(/^kit [a-z]{1,8}$/);

/** A kit change from one version to the next: which pieces change, and which JSON entries come and go. */
export const kitChange = fc.record({
  blocks: fc.record({ alpha: fc.boolean(), beta: fc.boolean(), gamma: fc.boolean() }),
  rule: fc.boolean(),
  delta: fc.boolean(),
  v1Rules: fc.subarray(RULES),
  v2Rules: fc.subarray(RULES),
  server: fc.boolean(),
  notes: fc.boolean(),
  words: fc.tuple(kitLine, kitLine),
});
/** One drawn kit change. */
export type KitChange = typeof kitChange extends fc.Arbitrary<infer T> ? T : never;

function serverEntry(url: string): RenderedEntry {
  const content = `${JSON.stringify({ mcpServers: { docs: { type: 'http', url } } }, null, 2)}\n`;
  return { strategy: 'json', module: 'mcp', content, keys: ['mcpServers docs'] };
}

/** The body the kit writes in a block in one version. */
export function blockBody(change: KitChange, id: string, version: 1 | 2): string {
  const changed = id === 'delta' || (change.blocks as Record<string, boolean>)[id] === true;
  return `\n${change.words[0]} ${id} ${version === 2 && changed ? 'v2' : 'v1'}\n\n`;
}

/** The rule file's text in one version. */
export function ruleText(change: KitChange, version: 1 | 2): string {
  return `${change.words[1]} rule ${version === 2 && change.rule ? 'v2' : 'v1'}\n`;
}

/** The server URL the kit writes in one version. */
export function serverUrl(change: KitChange, version: 1 | 2): string {
  return `https://${version === 2 && change.server ? 'b' : 'a'}.example.com/mcp`;
}

/** The create-only doc's text in one version. */
export function notesText(change: KitChange, version: 1 | 2): string {
  return `${change.words[1]} notes ${version === 2 && change.notes ? 'v2' : 'v1'}\n`;
}

/** The kit's tree in one version: v1 also writes the module that v2's config leaves out, and a file v2 retires. */
export function kitTree(change: KitChange, version: 1 | 2): RenderTree {
  const blocks: string[] =
    version === 1 ? [...BLOCKS] : ['alpha', 'beta', ...(change.delta ? ['delta'] : [])];
  const rules = version === 1 ? change.v1Rules : change.v2Rules;
  return treeOf(
    ['rule.md', fileEntry(ruleText(change, version))],
    ['notes.md', fileEntry(notesText(change, version), 'create-only')],
    ...(version === 1
      ? ([
          ['gone.md', fileEntry('kit gone\n', 'owned', 'gone')],
          ['old.md', fileEntry('kit old\n')],
        ] as const)
      : ([['new.md', fileEntry('kit new\n')]] as const)),
    ...blocks.map((id) => ['AGENTS.md', blockEntry(id, blockBody(change, id, version))] as const),
    ...(rules.length > 0 ? [[SETTINGS_FILE, denyEntry(rules)] as const] : []),
    [MCP_FILE, serverEntry(serverUrl(change, version))],
  );
}

const KIT_FILES = new Set(['rule.md', 'notes.md', 'gone.md', 'old.md', 'new.md']);
const KIT_BLOCKS = new Set([...BLOCKS, 'delta', 'base-blobs']);

/** What the catalog of both versions could own, as `catalogOwnable` would build it. */
export const OWNABLE: Ownable = (path, entry) => {
  if (entry === undefined) return KIT_FILES.has(path);
  if (path === 'AGENTS.md' || path === '.gitattributes') return KIT_BLOCKS.has(entry);
  if (path === MCP_FILE) return entry === 'mcpServers docs';
  return (
    path === SETTINGS_FILE &&
    (entry === '$schema' || RULES.some((rule) => entry === `permissions.deny ${rule}`))
  );
};

const userLine = fc
  .tuple(fc.nat(9999), fc.stringMatching(/^[a-z ]{0,12}$/))
  .map(([n, words]) => `user-${String(n)}: ${words}`);

// What the user writes between blocks: their lines, blank lines, and Markdown such as a list item or a heading.
const insertLine = fc.oneof(userLine, fc.constant(''), fc.stringMatching(/^[#>*-] [a-z ]{0,12}$/));

/** The user's edits once v1 is installed, each drawn on its own. */
export const userEdits = fc.record({
  inserts: fc.array(fc.tuple(fc.nat(), insertLine), { maxLength: 4 }),
  blocks: fc.record({
    alpha: fc.constantFrom('keep', 'edit', 'delete'),
    beta: fc.constantFrom('keep', 'edit', 'delete'),
    gamma: fc.constantFrom('keep', 'edit', 'delete'),
  }),
  blockText: userLine,
  rule: fc.constantFrom('keep', 'edit', 'delete'),
  gone: fc.constantFrom('keep', 'edit', 'delete'),
  old: fc.constantFrom('keep', 'edit', 'delete'),
  notes: fc.constantFrom('keep', 'edit', 'delete'),
  fileText: userLine,
  userRule: fc.option(userLine.map((line) => `Read(${line})`)),
  deleteRule: fc.boolean(),
  comments: fc.boolean(),
  divergeServer: fc.boolean(),
  userServer: fc.option(fc.nat(9999)),
  userFile: fc.boolean(),
  sidecar: fc.boolean(),
});
/** One drawn set of user edits. */
export type UserEdits = typeof userEdits extends fc.Arbitrary<infer T> ? T : never;

/** The user-authored lines of a text, in order. */
export function userLines(text: string): string[] {
  return text.split('\n').filter((line) => line.startsWith('user-'));
}

/** The lines of a blocks file outside its blocks, blank ones included, in order. */
export function outsideLines(text: string): string[] {
  return parseBlocks('AGENTS.md', text, TEST_BRAND).parts.flatMap((part) =>
    part.kind === 'text' && part.text !== '' ? part.text.replace(/\n$/u, '').split('\n') : [],
  );
}

/** The comment lines of a JSON text, trimmed, in order. */
export function commentLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('//'));
}

/** The blocks of AGENTS.md by id with their bodies. */
export function bodies(text: string): Map<string, string> {
  return new Map(
    parseBlocks('AGENTS.md', text, TEST_BRAND).parts.flatMap((part) =>
      part.kind === 'block' ? [[part.id, part.body] as const] : [],
    ),
  );
}

/** A snapshot from a record of files. */
export function project(files: Readonly<Record<string, string>>): Map<string, PathState> {
  return snapshotOf(files);
}

/** The URL a user who changes the kit's MCP server points it at. */
export const USER_URL = 'https://user.example.com/mcp';
/** The kit's owned files the user may keep, edit or delete, by the edit that says which. */
export const OWNED = [
  ['rule.md', 'rule'],
  ['gone.md', 'gone'],
  ['old.md', 'old'],
] as const;

interface Settings {
  permissions: { deny: string[] };
}
/** The MCP servers of `.mcp.json` by name. */
export type Servers = Record<string, { url?: string }>;

function file(content: string): PathState {
  return { kind: 'file', content };
}

/** The deny rules of the settings in a snapshot, none without settings; the settings may hold comments. */
export function denyOf(snapshot: ReadonlyMap<string, PathState>): string[] {
  return snapshot.has(SETTINGS_FILE)
    ? (parse(textAt(snapshot, SETTINGS_FILE)) as Settings).permissions.deny
    : [];
}

/** The MCP servers of `.mcp.json` in a snapshot. */
export function serversOf(snapshot: ReadonlyMap<string, PathState>): Servers {
  return (JSON.parse(textAt(snapshot, MCP_FILE)) as { mcpServers: Servers }).mcpServers;
}

// Lines the user adds between the parts of AGENTS.md, which is always outside every block.
function withUserLines(text: string, inserts: UserEdits['inserts']): string {
  const pieces = parseBlocks('AGENTS.md', text, TEST_BRAND).parts.map((part) =>
    part.kind === 'text' ? part.text : `${part.begin}${part.body}${part.end}`,
  );
  for (const [at, line] of inserts) pieces.splice(at % (pieces.length + 1), 0, `${line}\n`);
  return pieces.join('');
}

function editedAgents(text: string, edits: UserEdits): string {
  let agents = text;
  for (const id of BLOCKS) {
    const block = new RegExp(`(<!-- acmekit:begin ${id} -->\\n)[\\s\\S]*?(<!-- acmekit:end ${id} -->\\n)`);
    if (edits.blocks[id] === 'edit') agents = agents.replace(block, `$1${edits.blockText}\n$2`);
    if (edits.blocks[id] === 'delete') agents = agents.replace(block, '');
  }
  return withUserLines(agents, edits.inserts);
}

// The settings as the user lays them out, with a comment above their permissions and each rule when they comment.
function settingsText(deny: readonly string[], comments: boolean): string {
  if (!comments) return `${JSON.stringify({ permissions: { deny } }, null, 2)}\n`;
  const items = deny.map((rule, index) => `      // note ${String(index)}\n      ${JSON.stringify(rule)}`);
  return `{\n  // our rules\n  "permissions": {\n    "deny": [\n${items.join(',\n')}\n    ]\n  }\n}\n`;
}

function editedJson(next: Map<string, PathState>, edits: UserEdits): void {
  const deny = denyOf(next).filter((rule, index) => !(edits.deleteRule && index === 0));
  if (edits.userRule !== null) deny.push(edits.userRule);
  if (next.has(SETTINGS_FILE) || edits.userRule !== null) {
    next.set(SETTINGS_FILE, file(settingsText(deny, edits.comments)));
  }
  const servers = serversOf(next);
  if (edits.divergeServer && servers.docs !== undefined) servers.docs = { ...servers.docs, url: USER_URL };
  if (edits.userServer !== null) {
    servers[`user-${String(edits.userServer)}`] = { url: 'https://mine.example.com' };
  }
  next.set(MCP_FILE, file(`${JSON.stringify({ mcpServers: servers }, null, 2)}\n`));
}

/**
 * The project once the user edits text outside the blocks, edits and deletes blocks, kit files, the create-only doc
 * and JSON entries, comments the settings, adds JSON entries and a file in a kit folder, and writes a file of their
 * own where the rule file's sidecar would go.
 */
export function edited(installed: ReadonlyMap<string, PathState>, edits: UserEdits): Map<string, PathState> {
  const next = new Map(installed);
  next.set('AGENTS.md', file(editedAgents(textAt(next, 'AGENTS.md'), edits)));
  for (const [path, key] of OWNED) {
    if (edits[key] === 'edit') next.set(path, file(`${edits.fileText}\n`));
    if (edits[key] === 'delete') next.delete(path);
  }
  if (edits.notes === 'edit') next.set('notes.md', file(`${edits.fileText} notes\n`));
  if (edits.notes === 'delete') next.delete('notes.md');
  editedJson(next, edits);
  if (edits.userFile) next.set(USER_FILE, file(`${edits.fileText}\n`));
  if (edits.sidecar) next.set(RULE_SIDECAR, file(`${edits.fileText} notes\n`));
  return next;
}
