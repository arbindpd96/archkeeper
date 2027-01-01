import { BRAND, type Brand, slugNames } from './brand.js';
import { CHECK_RULES, PERMISSIONS } from './check-commands.js';
import { offerKeys, SCHEMA_KEY } from './json-keys.js';
import { manifestPath } from './loader.js';
import {
  GITIGNORE_FILE,
  HOOK_EVENTS,
  MCP_FILE,
  type ModuleManifest,
  SETTINGS_FILE,
} from './manifest-schema.js';
import { GITATTRIBUTES_FILE, STATE_BLOCK } from './plan.js';
import type { Ownership } from './plan-types.js';
import { hookKey, hookScriptPath, PERMISSION_LISTS, permissionKey, serverKey } from './render-json.js';
import { brandScope, renderTemplate } from './template.js';

/** What a catalog could own: whole files by path, the create-only ones among them, and co-owned blocks and keys. */
interface Owned {
  readonly files: Set<string>;
  readonly createOnly: Set<string>;
  readonly entries: Map<string, Set<string>>;
}

function addEntry(owned: Owned, path: string, entry: string): void {
  const entries = owned.entries.get(path) ?? new Set<string>();
  owned.entries.set(path, entries.add(entry));
}

function isBundle(path: string, brand: Brand): boolean {
  return path.startsWith(`${brand.hookDir}/`) && path.endsWith('.mjs');
}

// A bundle may have been registered on another event by an earlier kit, so its registration counts on any event.
function addBundles(owned: Owned, bundles: readonly string[]): void {
  for (const bundle of bundles) {
    owned.files.add(bundle);
    for (const event of HOOK_EVENTS) addEntry(owned, SETTINGS_FILE, hookKey(event, bundle));
  }
}

type Rules = Readonly<Partial<Record<(typeof PERMISSION_LISTS)[number], readonly string[] | undefined>>>;

function addJsonKeys(owned: Owned, rules: Rules, servers: readonly string[]): void {
  for (const list of PERMISSION_LISTS) {
    for (const rule of rules[list] ?? []) addEntry(owned, SETTINGS_FILE, permissionKey(list, rule));
  }
  for (const server of servers) addEntry(owned, MCP_FILE, serverKey(server));
}

function addModule(owned: Owned, manifest: ModuleManifest, brand: Brand): void {
  const scope = { brand: brandScope(brand) };
  const target = (path: string): string => renderTemplate(path, scope, manifestPath(manifest.id));
  // A project file where the plugin has one, such as .claude/agents/reviewer.md, is the user's.
  for (const entry of manifest.files.filter((file) => file.target === 'project')) {
    if (entry.strategy === 'owned' || entry.strategy === 'create-only') owned.files.add(target(entry.to));
    if (entry.strategy === 'create-only') owned.createOnly.add(target(entry.to));
  }
  const { retiredEntries: gone } = manifest;
  for (const block of [...manifest.blocks, ...gone.blocks]) addEntry(owned, target(block.file), block.id);
  if (manifest.gitignore.length > 0) addEntry(owned, GITIGNORE_FILE, manifest.id);
  const servers = manifest.mcpServers.map((server) => server.name);
  addJsonKeys(owned, manifest.permissions, servers);
  if (manifest.id === PERMISSIONS) addJsonKeys(owned, { allow: CHECK_RULES }, []);
  addJsonKeys(owned, gone.permissions, gone.mcpServers);
  const retired = manifest.retired.map(target);
  for (const path of retired) owned.files.add(path);
  const hooks = manifest.hooks.map((hook) => hookScriptPath(hook.script, brand));
  addBundles(owned, [...hooks, ...retired.filter((path) => isBundle(path, brand))]);
}

/**
 * What the kit could own, judged by every module of the catalog, selected or not.
 * The lock is untrusted, so update and uninstall touch nothing else that it lists (ADR-0014).
 */
export function catalogOwnership(manifests: readonly ModuleManifest[], brand: Brand = BRAND): Ownership {
  const { files, entries, createOnly } = catalogOwned(manifests, brand);
  return {
    owns: (path, entry) => (entry === undefined ? files.has(path) : entries.get(path)?.has(entry) === true),
    isCreateOnly: (path) => createOnly.has(path),
  };
}

function catalogOwned(manifests: readonly ModuleManifest[], brand: Brand): Owned {
  const owned: Owned = { files: new Set(), createOnly: new Set(), entries: new Map() };
  const plugin = (slug: string): Partial<Brand> => ({ pluginName: slug, marketplaceName: slug });
  const legacy = brand.legacySlugs.map((slug) => ({ ...brand, ...slugNames(slug), ...plugin(slug) }));
  for (const named of [brand, ...legacy]) {
    for (const manifest of manifests) addModule(owned, manifest, named);
    for (const key of offerKeys(named)) addEntry(owned, SETTINGS_FILE, key);
  }
  addEntry(owned, GITATTRIBUTES_FILE, STATE_BLOCK);
  addEntry(owned, SETTINGS_FILE, SCHEMA_KEY);
  return owned;
}
