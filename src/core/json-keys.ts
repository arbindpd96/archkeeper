import type { Brand } from './brand.js';
import { HOOK_EVENTS } from './manifest-schema.js';
import { UNPRINTABLE } from './text.js';

/** The `$schema` entry the json strategy adds to a settings file that has none; the kit owns it like any entry. */
export const SCHEMA_KEY = '$schema';

/** The settings key that names plugin marketplaces for everyone who trusts the project. */
export const MARKETPLACES = 'extraKnownMarketplaces';
/** The settings key that switches plugins on and off, each as `<plugin>@<marketplace>`. */
export const PLUGINS = 'enabledPlugins';
/** The objects of a co-owned JSON file whose entries are found by name. */
export const NAMED_ENTRIES = ['mcpServers', MARKETPLACES, PLUGINS] as const;

const CONTAINER = String.raw`permissions\.(?:allow|ask|deny)|hooks\.(?:${HOOK_EVENTS.join('|')})|${NAMED_ENTRIES.join('|')}`;

/**
 * An owned key of a co-owned JSON file (ADR-0014): `$schema`, a permission rule by list and exact string, a hook
 * by event and installed script path, or an MCP server, a marketplace or a plugin by name, such as
 * `permissions.deny Bash(rm -rf:*)`. Lock keys reach the printed plan, so no key holds a character that could erase
 * or disguise a line there.
 */
export const JSON_KEY = new RegExp(
  String.raw`^(?:\$schema|(?:${CONTAINER}) [^\s${UNPRINTABLE}][^${UNPRINTABLE}]*)$`,
  'u',
);

/** How an owned key finds its entry: the container's JSON path, and whether it matches by value, hook or name. */
export interface EntryKey {
  readonly container: readonly string[];
  readonly match: 'string' | 'hook' | 'property';
  readonly id: string;
}

/** Splits an owned key into its container and the identity of its entry; the key must match {@link JSON_KEY}. */
export function entryKey(key: string): EntryKey {
  if (key === SCHEMA_KEY) return { container: [], match: 'property', id: SCHEMA_KEY };
  const space = key.indexOf(' ');
  const container = key.slice(0, space).split('.');
  const id = key.slice(space + 1);
  if (NAMED_ENTRIES.some((name) => name === container[0])) return { container, match: 'property', id };
  return { container, match: container[0] === 'hooks' ? 'hook' : 'string', id };
}

/** The owned keys that offer the plugin in `.claude/settings.json`: the kit's marketplace and its plugin. */
export function offerKeys({ marketplaceName, pluginName }: Brand): readonly string[] {
  return [`${MARKETPLACES} ${marketplaceName}`, `${PLUGINS} ${pluginName}@${marketplaceName}`];
}
