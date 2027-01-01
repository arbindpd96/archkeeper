import { findNodeAtLocation, type Node } from 'jsonc-parser';
import { BRAND, type Brand, slugNames } from './brand.js';
import { CHECK_RULES, PERMISSIONS } from './check-commands.js';
import { findEntry } from './json-entries.js';
import { lenientRoot } from './json.js';
import { entryKey, offerKeys, SCHEMA_KEY } from './json-keys.js';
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
import { LOCAL_SETTINGS_FILE } from './targets.js';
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
  for (const server of servers) addEntry(owned, MCP_FILE, `mcpServers ${server}`);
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
 * Whether the kit could own a path, block or JSON entry (ADR-0014: the lock is untrusted), from every module of the
 * catalog, selected or not: its owned and create-only targets, hook bundles, blocks, permission rules, MCP servers,
 * retired files and retired entries, each bundle's registration on any event, the offer of the plugin, the kit's
 * `$schema` and `base-blobs` block, and the same under each legacy slug's names. update and uninstall delete or change
 * nothing else the lock lists.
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

// Every hook handler's `command` and `args` strings, on every event, with backslashes as slashes.
function handlerWords(root: Node): string[] {
  const events = findNodeAtLocation(root, ['hooks']);
  if (events?.type !== 'object') return [];
  const groups = (events.children ?? []).flatMap((event) => event.children?.[1]?.children ?? []);
  return groups.flatMap((group) =>
    (findNodeAtLocation(group, ['hooks'])?.children ?? []).flatMap((handler) => {
      const args = findNodeAtLocation(handler, ['args'])?.children ?? [];
      return [findNodeAtLocation(handler, ['command']), ...args].flatMap((node) => {
        const word: unknown = node?.value;
        return typeof word === 'string' ? [word.replaceAll('\\', '/')] : [];
      });
    }),
  );
}

/**
 * Whether the settings text registers the hook script at a path, on any event: in the kit's exec form, or in a
 * handler of the user's whose `command` or one of whose `args` names the script's project path, such as
 * `node "$CLAUDE_PROJECT_DIR/<path>"`. Text that is not a JSON object registers nothing.
 */
export function scriptRegistrations(settings: string | undefined): (path: string) => boolean {
  const root = lenientRoot(settings);
  if (root === undefined) return () => false;
  const words = handlerWords(root);
  return (path) =>
    HOOK_EVENTS.some((event) => findEntry(root, entryKey(hookKey(event, path))) !== undefined) ||
    words.some((word) => word.includes(path));
}

/** Why a hook bundle stays where a plan would delete it, in update and uninstall alike, so no hook runs a missing file. */
export const HELD_REASONS = {
  registered: `a hook registration in ${SETTINGS_FILE} still runs it`,
  unread: `${SETTINGS_FILE} is not a file the kit reads, so a registration there may still run it`,
  registeredLocally: `a hook registration in ${LOCAL_SETTINGS_FILE} still runs it`,
  unreadLocally: `${LOCAL_SETTINGS_FILE} is not a file the kit reads, so a registration there may still run it`,
} as const;

/** Why a hook bundle stays, or undefined where nothing may still run it. */
export type Held = (script: string) => string | undefined;

function runs(registered: (path: string) => boolean, reason: string): Held {
  return (script) => (registered(script) ? reason : undefined);
}

function anyBundle(brand: Brand, reason: string): Held {
  return (script) => (script.startsWith(`${brand.hookDir}/`) ? reason : undefined);
}

function heldInProject(planned: string | null | undefined, state: PathState | undefined, brand: Brand): Held {
  if (planned !== undefined) return runs(scriptRegistrations(planned ?? undefined), HELD_REASONS.registered);
  if (state === undefined || state.kind === 'file') {
    return runs(scriptRegistrations(state?.content), HELD_REASONS.registered);
  }
  return anyBundle(brand, HELD_REASONS.unread);
}

// The local settings, which the kit never writes, may register a kit bundle as well (reference §1).
function heldLocally(local: PathState | undefined, brand: Brand): Held {
  if (local === undefined) return () => undefined;
  if (local.kind !== 'file') return anyBundle(brand, HELD_REASONS.unreadLocally);
  return runs(scriptRegistrations(local.content), HELD_REASONS.registeredLocally);
}

/**
 * Why each hook bundle stays: a registration in the settings a plan leaves still runs it, on any event, where
 * `planned` is their new text, null when the plan deletes them and undefined when it leaves `state` as it is, or a
 * registration in the local settings does; settings that are not a regular file may register any bundle in the hook
 * folder, so every one there stays.
 */
export function heldBundles(
  planned: string | null | undefined,
  state: PathState | undefined,
  local: PathState | undefined,
  brand: Brand,
): Held {
  const project = heldInProject(planned, state, brand);
  const locally = heldLocally(local, brand);
  return (script) => project(script) ?? locally(script);
}

/**
 * The hook scripts that `plan` deletes while the settings it leaves, or the local settings of the `snapshot` it was
 * planned from, may still run one (`heldBundles`), each with why, such as a kit registration the user changed or a
 * symlinked settings file: without its script, `node` would fail before every matching tool call. Empty when the
 * plan deletes no such script.
 */
export function keepingRegisteredScripts(
  plan: Plan,
  snapshot: Snapshot,
  brand: Brand,
): ReadonlyMap<string, string> {
  const local = snapshot.get(LOCAL_SETTINGS_FILE);
  const held = heldBundles(plan.writes.get(SETTINGS_FILE), snapshot.get(SETTINGS_FILE), local, brand);
  return new Map(
    [...plan.writes].flatMap(([path, content]) => {
      const why = content === null ? held(path) : undefined;
      return why === undefined ? [] : [[path, why] as const];
    }),
  );
}

/**
 * Plans an install, then plans it again without deleting a hook script that the settings the first plan leaves may
 * still run (`keepingRegisteredScripts`), each kept with why: what init and update plan with their `Ownable`.
 */
export function planKeepingRegistered(
  tree: RenderTree,
  snapshot: Snapshot,
  lock: Lock | undefined,
  context: PlanContext,
): Plan {
  const first = planInstall(tree, snapshot, lock, context);
  if (context.ownable === undefined) return first;
  const held = keepingRegisteredScripts(first, snapshot, context.brand ?? BRAND);
  return held.size === 0 ? first : planInstall(tree, snapshot, lock, { ...context, held });
}
