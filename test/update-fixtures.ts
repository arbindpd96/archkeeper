import fc from 'fast-check';
import { parseBlocks } from '../src/core/blocks-file.js';
import { SETTINGS_FILE, MCP_FILE } from '../src/core/manifest-schema.js';
import type { Ownable, PathState } from '../src/core/plan-types.js';
import type { RenderedEntry, RenderTree } from '../src/core/render-tree.js';
import { blockEntry, denyEntry, fileEntry, snapshotOf, TEST_BRAND, treeOf } from './plan-fixtures.js';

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

/** The kit's tree in one version: v1 also writes the module that v2's config leaves out, and a file v2 retires. */
export function kitTree(change: KitChange, version: 1 | 2): RenderTree {
  const blocks: string[] =
    version === 1 ? [...BLOCKS] : ['alpha', 'beta', ...(change.delta ? ['delta'] : [])];
  const rules = version === 1 ? change.v1Rules : change.v2Rules;
  return treeOf(
    ['rule.md', fileEntry(ruleText(change, version))],
    ['notes.md', fileEntry(`${change.words[1]} notes\n`, 'create-only')],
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

/** The user's edits once v1 is installed, each drawn on its own. */
export const userEdits = fc.record({
  inserts: fc.array(fc.tuple(fc.nat(), userLine), { maxLength: 4 }),
  blocks: fc.record({
    alpha: fc.constantFrom('keep', 'edit', 'delete'),
    beta: fc.constantFrom('keep', 'edit', 'delete'),
    gamma: fc.constantFrom('keep', 'edit', 'delete'),
  }),
  blockText: userLine,
  rule: fc.constantFrom('keep', 'edit', 'delete'),
  gone: fc.constantFrom('keep', 'edit', 'delete'),
  old: fc.constantFrom('keep', 'edit', 'delete'),
  fileText: userLine,
  userRule: fc.option(userLine.map((line) => `Read(${line})`)),
  deleteRule: fc.boolean(),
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
