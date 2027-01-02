import type { Brand } from './brand.js';
import { HOOK_EVENTS, type ModuleManifest } from './manifest-schema.js';
import { baseName } from './paths.js';
import { compareText } from './text.js';

/** A JSON value built in code, never from a text template. */
export type JsonValue =
  string | number | boolean | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/** One module's entries in a co-owned JSON file, with the key that owns each entry (ADR-0014). */
export interface JsonPart {
  readonly value: Readonly<Record<string, JsonValue>>;
  readonly keys: readonly string[];
}

type Hook = ModuleManifest['hooks'][number];
type Server = ModuleManifest['mcpServers'][number];

// Claude Code substitutes this placeholder in exec-form args, so a project path with spaces needs no quoting.
const PROJECT_DIR = '${CLAUDE_PROJECT_DIR}';
/** The permission lists of `.claude/settings.json`, in the order the kit writes them. */
export const PERMISSION_LISTS = ['allow', 'ask', 'deny'] as const;

/** Where a hook bundle such as `dist/hooks/guard-bash.mjs` is installed in the project (ADR-0015). */
export function hookScriptPath(script: string, brand: Brand): string {
  return `${brand.hookDir}/${baseName(script)}`;
}

/** The exec-form argument that runs an installed hook script, which also identifies the hook's entry (ADR-0014). */
export function hookArgument(installedPath: string): string {
  return `${PROJECT_DIR}/${installedPath}`;
}

/** The owned key of a hook registration in `.claude/settings.json`: its event and installed script (ADR-0014). */
export function hookKey(event: string, installedPath: string): string {
  return `hooks.${event} ${installedPath}`;
}

/** The owned key of a permission rule in `.claude/settings.json`: its list and exact string (ADR-0014). */
export function permissionKey(list: string, rule: string): string {
  return `permissions.${list} ${rule}`;
}

/** The owned key of an MCP server in `.mcp.json`: its name (ADR-0014). */
export function serverKey(name: string): string {
  return `mcpServers ${name}`;
}

/** Serialises a JSON value with two-space indentation and a trailing newline. */
export function toJson(value: JsonValue): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function sortedRecord(
  record: Readonly<Record<string, string>> | undefined,
): Record<string, string> | undefined {
  if (record === undefined) return undefined;
  return Object.fromEntries(Object.entries(record).sort(([left], [right]) => compareText(left, right)));
}

function withoutUndefined(entries: Record<string, JsonValue | undefined>): Record<string, JsonValue> {
  return Object.fromEntries(
    Object.entries(entries).filter((entry): entry is [string, JsonValue] => entry[1] !== undefined),
  );
}

/**
 * The group that registers one hook in `.claude/settings.json` (ADR-0015).
 * A hook whose script is in `failClosed` gets `onFailure: "block"` (ADR-0023).
 */
export function hookGroup(hook: Hook, brand: Brand, failClosed: ReadonlySet<string>): JsonValue {
  const handler = withoutUndefined({
    type: 'command',
    command: 'node',
    args: [hookArgument(hookScriptPath(hook.script, brand))],
    timeout: hook.timeout,
    if: hook.if,
    async: 'async' in hook ? hook.async : undefined,
    onFailure: failClosed.has(hook.script) ? 'block' : undefined,
  });
  return withoutUndefined({ matcher: hook.matcher, hooks: [handler] });
}

/** The `.claude/settings.json` entries of one module: exec-form hook registrations and permission rules. */
export function settingsPart(
  manifest: ModuleManifest,
  brand: Brand,
  failClosed: ReadonlySet<string>,
): JsonPart {
  const keys: string[] = [];
  const hooks: Record<string, JsonValue[]> = {};
  for (const event of HOOK_EVENTS) {
    const registered = manifest.hooks.filter((hook) => hook.event === event);
    if (registered.length === 0) continue;
    hooks[event] = registered.map((hook) => hookGroup(hook, brand, failClosed));
    keys.push(...registered.map((hook) => hookKey(event, hookScriptPath(hook.script, brand))));
  }
  const permissions: Record<string, readonly string[]> = {};
  for (const list of PERMISSION_LISTS) {
    const rules = manifest.permissions[list] ?? [];
    if (rules.length === 0) continue;
    permissions[list] = rules;
    keys.push(...rules.map((rule) => permissionKey(list, rule)));
  }
  const value = withoutUndefined({
    hooks: Object.keys(hooks).length > 0 ? hooks : undefined,
    permissions: Object.keys(permissions).length > 0 ? permissions : undefined,
  });
  return { value, keys };
}

function serverEntry(server: Server): JsonValue {
  if (server.type === 'stdio') {
    return withoutUndefined({
      type: server.type,
      command: server.command,
      args: server.args,
      env: sortedRecord(server.env),
    });
  }
  return withoutUndefined({
    type: server.type,
    url: server.url,
    headers: sortedRecord(server.headers),
    headersHelper: server.headersHelper,
  });
}

/** The `.mcp.json` entries of one module: its MCP servers by name, configure-only (ADR-0007). */
export function mcpPart(manifest: ModuleManifest): JsonPart {
  const servers = Object.fromEntries(manifest.mcpServers.map((server) => [server.name, serverEntry(server)]));
  return {
    value: { mcpServers: servers },
    keys: manifest.mcpServers.map((server) => serverKey(server.name)),
  };
}
