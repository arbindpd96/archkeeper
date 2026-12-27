import type { Finding } from './errors.js';
import { jsonPath } from './issues.js';
import { reservedProblem } from './manifest-rules.js';
import { GITIGNORE_FILE, type ModuleManifest } from './manifest-schema.js';
import { foldedPath } from './paths.js';

const HINT =
  'remove it from retiredEntries: update removes a retired entry, and a module that writes it would lose it';
const RULE_LISTS = ['ask', 'deny'] as const;

interface Retired {
  readonly location: readonly PropertyKey[];
  readonly key: string;
  readonly what: string;
}

type Clash = { readonly id: string; readonly finding: Finding } | undefined;

function blockKey(file: string, id: string): string {
  return `block ${foldedPath(file)}#${id}`;
}

function retiredOf({ retiredEntries }: ModuleManifest): Retired[] {
  const { blocks, permissions, mcpServers } = retiredEntries;
  const at = (...path: PropertyKey[]): PropertyKey[] => ['retiredEntries', ...path];
  const rules = RULE_LISTS.flatMap((list) =>
    (permissions[list] ?? []).map((rule, index) => ({
      location: at('permissions', list, index),
      key: `${list} ${rule}`,
      what: list === 'ask' ? 'an ask rule' : 'a deny rule',
    })),
  );
  return [
    ...blocks.map(({ file, id }, index) => ({
      location: at('blocks', index),
      key: blockKey(file, id),
      what: 'a block',
    })),
    ...rules,
    ...mcpServers.map((name, index) => ({
      location: at('mcpServers', index),
      key: `server ${name}`,
      what: 'an MCP server',
    })),
  ];
}

// The blocks, rules and servers a module writes, keyed as `retiredOf` keys them; its .gitignore block included.
function writtenBy(manifest: ModuleManifest): Set<string> {
  const ignore = manifest.gitignore.length > 0 ? [blockKey(GITIGNORE_FILE, manifest.id)] : [];
  return new Set([
    ...manifest.blocks.map((block) => blockKey(block.file, block.id)),
    ...ignore,
    ...RULE_LISTS.flatMap((list) => (manifest.permissions[list] ?? []).map((rule) => `${list} ${rule}`)),
    ...manifest.mcpServers.map((server) => `server ${server.name}`),
  ]);
}

function reservedBlock(manifest: ModuleManifest): Clash {
  for (const [index, { file }] of manifest.retiredEntries.blocks.entries()) {
    const reserved = reservedProblem(file);
    if (reserved === undefined) continue;
    const location = jsonPath(['retiredEntries', 'blocks', index, 'file']);
    return { id: manifest.id, finding: { location, ...reserved } };
  }
  return undefined;
}

/**
 * The first retired block, permission rule or MCP server of a module in `manifests` that is in a file no module may
 * write, or that a module, itself included, still writes, with the manifest it is in: update removes a retired entry
 * while it is as the kit wrote it, so no module may still own one.
 */
export function retiredEntryClash(manifests: readonly ModuleManifest[]): Clash {
  const written = new Map(manifests.map((manifest) => [manifest, writtenBy(manifest)]));
  for (const manifest of manifests) {
    const reserved = reservedBlock(manifest);
    if (reserved !== undefined) return reserved;
    for (const { location, key, what } of retiredOf(manifest)) {
      const writer = manifests.find((other) => written.get(other)?.has(key) === true);
      if (writer === undefined) continue;
      const problem = `is ${what} ${writer === manifest ? 'this module' : `module ${writer.id}`} still writes`;
      return { id: manifest.id, finding: { location: jsonPath(location), problem, hint: HINT } };
    }
  }
  return undefined;
}
