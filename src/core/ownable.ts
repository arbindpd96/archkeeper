import { parseTree } from 'jsonc-parser';
import { BRAND, type Brand, slugNames } from './brand.js';
import { findEntry } from './json-entries.js';
import { entryKey, SCHEMA_KEY } from './json-keys.js';
import type { Lock } from './lock.js';
import { manifestPath } from './loader.js';
import {
  GITIGNORE_FILE,
  HOOK_EVENTS,
  MCP_FILE,
  type ModuleManifest,
  SETTINGS_FILE,
} from './manifest-schema.js';
import { GITATTRIBUTES_FILE, type Plan, type PlanContext, planInstall, STATE_BLOCK } from './plan.js';
import type { Ownable, PathState, Snapshot } from './plan-types.js';
import { hookKey, hookScriptPath, PERMISSION_LISTS, permissionKey } from './render-json.js';
import type { RenderTree } from './render-tree.js';
import { brandScope, renderTemplate } from './template.js';
import { BYTE_ORDER_MARK } from './text.js';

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

function addJsonKeys(owned: Owned, manifest: ModuleManifest): void {
  for (const list of PERMISSION_LISTS) {
    const rules = manifest.permissions[list] ?? [];
    for (const rule of rules) addEntry(owned, SETTINGS_FILE, permissionKey(list, rule));
  }
  for (const server of manifest.mcpServers) addEntry(owned, MCP_FILE, `mcpServers ${server.name}`);
}

function addModule(owned: Owned, manifest: ModuleManifest, brand: Brand): void {
  const scope = { brand: brandScope(brand) };
  const target = (path: string): string => renderTemplate(path, scope, manifestPath(manifest.id));
  for (const entry of manifest.files) {
    if (entry.strategy === 'owned' || entry.strategy === 'create-only') owned.files.add(target(entry.to));
    if (entry.strategy === 'create-only') owned.createOnly.add(target(entry.to));
  }
  for (const block of manifest.blocks) addEntry(owned, target(block.file), block.id);
  if (manifest.gitignore.length > 0) addEntry(owned, GITIGNORE_FILE, manifest.id);
  addJsonKeys(owned, manifest);
  const retired = manifest.retired.map(target);
  for (const path of retired) owned.files.add(path);
  const hooks = manifest.hooks.map((hook) => hookScriptPath(hook.script, brand));
  addBundles(owned, [...hooks, ...retired.filter((path) => isBundle(path, brand))]);
}

/**
 * Whether the kit could own a path, block or JSON entry (ADR-0014: the lock is untrusted), from every module of the
 * catalog, selected or not: its owned and create-only targets, hook bundles, blocks, permission rules, MCP servers
 * and retired files, each bundle's registration on any event, the kit's `$schema` and `base-blobs` block, and the
 * same under each legacy slug's names. update and uninstall delete or change nothing else the lock lists.
 */
export function catalogOwnable(manifests: readonly ModuleManifest[], brand: Brand = BRAND): Ownable {
  const owned = catalogOwned(manifests, brand);
  return (path, entry) =>
    entry === undefined ? owned.files.has(path) : owned.entries.get(path)?.has(entry) === true;
}

/**
 * Whether a path is a create-only target of a module of the catalog, under the current or a legacy slug's names:
 * uninstall never removes one the user changed, whatever strategy the untrusted lock records for it (ADR-0014).
 */
export function catalogCreateOnly(
  manifests: readonly ModuleManifest[],
  brand: Brand = BRAND,
): (path: string) => boolean {
  const { createOnly } = catalogOwned(manifests, brand);
  return (path) => createOnly.has(path);
}

function catalogOwned(manifests: readonly ModuleManifest[], brand: Brand): Owned {
  const owned: Owned = { files: new Set(), createOnly: new Set(), entries: new Map() };
  for (const named of [brand, ...brand.legacySlugs.map((slug) => ({ ...brand, ...slugNames(slug) }))]) {
    for (const manifest of manifests) addModule(owned, manifest, named);
  }
  addEntry(owned, GITATTRIBUTES_FILE, STATE_BLOCK);
  addEntry(owned, SETTINGS_FILE, SCHEMA_KEY);
  return owned;
}

function settingsText(plan: Plan, settings: PathState | undefined): string | undefined {
  const written = plan.writes.get(SETTINGS_FILE);
  if (written === null) return undefined;
  return written ?? (settings?.kind === 'file' ? settings.content : undefined);
}

/**
 * Whether the settings text registers the hook script at a path, on any event, in the kit's exec form; text that
 * is not a JSON object registers nothing.
 */
export function scriptRegistrations(settings: string | undefined): (path: string) => boolean {
  const text = settings?.startsWith(BYTE_ORDER_MARK) === true ? settings.slice(1) : settings;
  const root = text === undefined ? undefined : parseTree(text);
  if (root?.type !== 'object') return () => false;
  return (path) => HOOK_EVENTS.some((event) => findEntry(root, entryKey(hookKey(event, path))) !== undefined);
}

/**
 * The ownable without the hook scripts that `plan` deletes while a registration in the settings it leaves still
 * runs one, on any event, such as a kit registration the user changed: without its script, `node` would fail before
 * every matching tool call. The same ownable when the plan deletes no such script.
 */
export function keepingRegisteredScripts(
  ownable: Ownable,
  plan: Plan,
  settings: PathState | undefined,
): Ownable {
  const deleted = [...plan.writes].flatMap(([path, content]) => (content === null ? [path] : []));
  if (deleted.length === 0) return ownable;
  const kept = new Set(deleted.filter(scriptRegistrations(settingsText(plan, settings))));
  if (kept.size === 0) return ownable;
  return (path, entry) => !(entry === undefined && kept.has(path)) && ownable(path, entry);
}

/**
 * Plans an install, then plans it again without deleting a hook script that a registration the first plan kept
 * still runs (`keepingRegisteredScripts`): what init and update plan with their `Ownable`.
 */
export function planKeepingRegistered(
  tree: RenderTree,
  snapshot: Snapshot,
  lock: Lock | undefined,
  context: PlanContext,
): Plan {
  const first = planInstall(tree, snapshot, lock, context);
  const { ownable } = context;
  if (ownable === undefined) return first;
  const kept = keepingRegisteredScripts(ownable, first, snapshot.get(SETTINGS_FILE));
  return kept === ownable ? first : planInstall(tree, snapshot, lock, { ...context, ownable: kept });
}
