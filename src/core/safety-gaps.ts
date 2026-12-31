import { findNodeAtLocation, type Node, parseTree } from 'jsonc-parser';
import { BRAND, type Brand } from './brand.js';
import { sharedGroup } from './hook-group.js';
import { entryHash, findEntry } from './json-entries.js';
import { lenientRoot } from './json.js';
import { entryKey } from './json-keys.js';
import type { Lock } from './lock.js';
import { type ModuleManifest, SETTINGS_FILE } from './manifest-schema.js';
import { hookName, withoutOptedOut } from './opt-out.js';
import type { ModuleOptions } from './options.js';
import { hookGroup, hookKey, hookScriptPath, permissionKey } from './render-json.js';

/** A safety deny rule or guard registration that a project's settings lack, turn off or change, or that the lock removes. */
export interface SafetyGap {
  /**
   * What the safety module's optOut would list: the deny rule, such as `Bash(rm -rf:*)`, or the guard, such
   * as `guard-bash`.
   */
  readonly name: string;
  /** Its owned key in `.claude/settings.json`. */
  readonly key: string;
  /**
   * `removed` while `removed[]` lists it, so update never adds it back; `missing` while the settings lack what the
   * lock lists; `unlisted` while neither has it, as after an update that found a guard's script gone;
   * `disabled` while they set `disableAllHooks`, so no guard runs; `changed` while the guard's registration is neither
   * the kit's nor the one the lock records, so it may never fire; `vouched` while only the lock says the kit wrote it,
   * as after an upgrade, or after someone changed both, since the lock is committed and untrusted; `shared` while the
   * guard is as the kit writes it, so it runs, but a hook of the user's stands in its group.
   */
  readonly why: 'removed' | 'missing' | 'unlisted' | 'disabled' | 'changed' | 'vouched' | 'shared';
}

/** What {@link safetyGaps} reads: the safety module and its options, the settings as planned, and the next lock. */
export interface SafetyState {
  readonly safety: ModuleManifest;
  readonly options: ModuleOptions;
  /** The hook scripts the kit registers with `onFailure: "block"`, none when not given (ADR-0023). */
  readonly failClosed?: ReadonlySet<string>;
  /** The text of `.claude/settings.json` as a plan leaves it, or undefined when there is none. */
  readonly settings: string | undefined;
  readonly lock: Lock;
}

interface Wanted {
  readonly name: string;
  readonly key: string;
  /** For a guard, the hash of its registration as the kit renders it. */
  readonly kit?: string | undefined;
}

interface Settings {
  readonly root: Node | undefined;
  readonly removed: ReadonlySet<string>;
  readonly owned: ReadonlyMap<string, string> | undefined;
  readonly disabled: boolean;
}

function renderedHash(group: unknown): string | undefined {
  const node = parseTree(JSON.stringify(group));
  return node === undefined ? undefined : entryHash(node);
}

function wantedOf(state: SafetyState, brand: Brand): Wanted[] {
  const kept = withoutOptedOut(state.safety, state.options);
  const failClosed = state.failClosed ?? new Set();
  return [
    ...(kept.permissions.deny ?? []).map((rule) => ({ name: rule, key: permissionKey('deny', rule) })),
    ...kept.hooks.map((hook) => ({
      name: hookName(hook),
      key: hookKey(hook.event, hookScriptPath(hook.script, brand)),
      kit: renderedHash(hookGroup(hook, brand, failClosed)),
    })),
  ];
}

function gapOf({ name, key, kit }: Wanted, settings: Settings): SafetyGap[] {
  if (settings.removed.has(key)) return [{ name, key, why: 'removed' }];
  const base = settings.owned?.get(key);
  const found = settings.root === undefined ? undefined : findEntry(settings.root, entryKey(key), base);
  if (found === undefined) return [{ name, key, why: base === undefined ? 'unlisted' : 'missing' }];
  if (kit === undefined) return [];
  if (settings.disabled) return [{ name, key, why: 'disabled' }];
  const why = registrationGap(found.node, key, { kit, base });
  return why === undefined ? [] : [{ name, key, why }];
}

function registrationGap(
  group: Node,
  key: string,
  { kit, base }: { readonly kit: string; readonly base: string | undefined },
): SafetyGap['why'] | undefined {
  const hash = entryHash(group);
  if (hash === kit) return undefined;
  const shared = sharedGroup(group, entryKey(key));
  if (shared !== undefined && entryHash(shared.kitOnly) === kit) return 'shared';
  return hash === base ? 'vouched' : 'changed';
}

/**
 * Each deny rule and guard registration of the safety module that the settings lack, or that the lock's `removed[]`
 * lists, and each guard that `disableAllHooks` turns off or whose registration is not the running kit's, unless the
 * module's optOut option names it (ADR-0014): update warns about each on every run, but for a `vouched` one, which it
 * writes anew, and doctor reports each, so a committed lock or settings file cannot turn a protection off for a whole
 * team without a word.
 */
export function safetyGaps(state: SafetyState, brand: Brand = BRAND): SafetyGap[] {
  const root = lenientRoot(state.settings);
  const removed = new Set(
    state.lock.removed.flatMap(({ path, key }) => (path === SETTINGS_FILE && key !== undefined ? [key] : [])),
  );
  const disabled = root !== undefined && findNodeAtLocation(root, ['disableAllHooks'])?.value === true;
  const settings = { root, removed, owned: state.lock.json.get(SETTINGS_FILE), disabled };
  return wantedOf(state, brand).flatMap((wanted) => gapOf(wanted, settings));
}
