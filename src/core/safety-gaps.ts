import { parseTree } from 'jsonc-parser';
import { BRAND, type Brand } from './brand.js';
import { findEntry } from './json-entries.js';
import { entryKey } from './json-keys.js';
import type { Lock } from './lock.js';
import { type ModuleManifest, SETTINGS_FILE } from './manifest-schema.js';
import { hookName, withoutOptedOut } from './opt-out.js';
import type { ModuleOptions } from './options.js';
import { hookKey, hookScriptPath, permissionKey } from './render-json.js';
import { BYTE_ORDER_MARK } from './text.js';

/** A safety deny rule or guard registration that a project's settings lack, or that its lock lists as removed. */
export interface SafetyGap {
  /** What the safety module's optOut would list: the deny rule, such as `Bash(rm -rf:*)`, or the guard, such as `guard-bash`. */
  readonly name: string;
  /** Its owned key in `.claude/settings.json`. */
  readonly key: string;
  /** `removed` while `removed[]` lists it, so update never adds it back; `missing` while the settings lack it. */
  readonly why: 'removed' | 'missing';
}

function settingsRoot(settings: string | undefined): ReturnType<typeof parseTree> {
  const text = settings?.startsWith(BYTE_ORDER_MARK) === true ? settings.slice(1) : settings;
  const root = text === undefined ? undefined : parseTree(text);
  return root?.type === 'object' ? root : undefined;
}

/** What {@link safetyGaps} reads: the safety module and its options, the settings as planned, and the next lock. */
export interface SafetyState {
  readonly safety: ModuleManifest;
  readonly options: ModuleOptions;
  /** The text of `.claude/settings.json` as a plan leaves it, or undefined when there is none. */
  readonly settings: string | undefined;
  readonly lock: Lock;
}

/**
 * Each deny rule and guard registration of the safety module that the planned settings lack, or that the lock's
 * `removed[]` lists, unless the module's optOut option names it (ADR-0014): update warns about each on every run
 * and doctor reuses it, so a committed lock cannot turn a protection off for a whole team without a word.
 */
export function safetyGaps(state: SafetyState, brand: Brand = BRAND): SafetyGap[] {
  const { lock } = state;
  const kept = withoutOptedOut(state.safety, state.options);
  const root = settingsRoot(state.settings);
  const removed = new Set(
    lock.removed.flatMap(({ path, key }) => (path === SETTINGS_FILE && key !== undefined ? [key] : [])),
  );
  const wanted = [
    ...(kept.permissions.deny ?? []).map((rule) => ({ name: rule, key: permissionKey('deny', rule) })),
    ...kept.hooks.map((hook) => ({
      name: hookName(hook),
      key: hookKey(hook.event, hookScriptPath(hook.script, brand)),
    })),
  ];
  return wanted.flatMap(({ name, key }): SafetyGap[] => {
    if (removed.has(key)) return [{ name, key, why: 'removed' }];
    const present = root !== undefined && findEntry(root, entryKey(key)) !== undefined;
    return present ? [] : [{ name, key, why: 'missing' }];
  });
}
