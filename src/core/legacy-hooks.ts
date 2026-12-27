import { findNodeAtLocation, type JSONPath } from 'jsonc-parser';
import { editDocument, entryHash, entryValue, findEntry, parseDocument } from './json-entries.js';
import { entryKey } from './json-keys.js';
import { SETTINGS_FILE } from './manifest-schema.js';
import { hookArgument } from './render-json.js';
import { isRecord } from './text.js';

/** The settings a legacy migration rewrites: their text, and each owned key with its base under its new name. */
export interface MigratingSettings {
  text: string | undefined;
  readonly keys: Map<string, string>;
}

/** A kit hook registration a legacy migration moves: its owned key and base, and both under the current names. */
export interface MovingRegistration {
  readonly key: string;
  readonly base: string;
  /** The owned key under the current names. */
  readonly next: string;
  /** The path of the script it runs under the current hook folder. */
  readonly script: string;
}

// The JSON path of each `args` item of a hook entry that runs `argument`.
function argumentPaths(value: unknown, argument: string): JSONPath[] {
  const handlers: unknown[] = isRecord(value) && Array.isArray(value.hooks) ? value.hooks : [];
  return handlers.flatMap((handler, index) => {
    const args: unknown[] = isRecord(handler) && Array.isArray(handler.args) ? handler.args : [];
    return args.flatMap((arg, at): JSONPath[] => (arg === argument ? [['hooks', index, 'args', at]] : []));
  });
}

/**
 * Moves the kit's own registration of a legacy hook bundle to the current hook folder (ADR-0012): of the groups that
 * run the bundle, the one whose hash is the lock's base wins over the first, so a user's own group stays as it is;
 * only the script it runs changes, every other change the user made to it stays, and one still as the kit wrote it
 * takes the hash of its new form, so it still reads as unchanged. Where several groups run the bundle and none is
 * as the kit wrote it, none is surely the kit's, so every group stays and the key keeps its legacy name and base.
 */
export function moveRegistration(settings: MigratingSettings, moving: MovingRegistration): void {
  const { text } = settings;
  const { key, base, next } = moving;
  const root = text === undefined ? undefined : parseDocument(SETTINGS_FILE, text);
  const found = root === undefined ? undefined : findEntry(root, entryKey(key), base);
  if (text === undefined || found === undefined) {
    settings.keys.set(next, base);
    return;
  }
  if (found.ambiguous === true) {
    settings.keys.set(key, base);
    return;
  }
  let edited = text;
  for (const path of argumentPaths(entryValue(text, found.node), hookArgument(entryKey(key).id))) {
    edited = editDocument(edited, [...found.path, ...path], hookArgument(moving.script));
  }
  const moved = findNodeAtLocation(parseDocument(SETTINGS_FILE, edited), [...found.path]);
  settings.text = edited;
  const unchanged = entryHash(found.node) === base && moved !== undefined;
  settings.keys.set(next, unchanged ? entryHash(moved) : base);
}
