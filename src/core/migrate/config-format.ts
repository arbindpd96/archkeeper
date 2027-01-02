import { findNodeAtLocation, parseTree } from 'jsonc-parser';
import { CONFIG_VERSION, WRITTEN_CONFIG_VERSION } from '../config-schema.js';
import { editDocument, repeatedKeyFinding, withoutNode } from '../json-entries.js';
import { splitBom } from '../text.js';
import { type Migrated, migrateText } from './chain.js';
import { CONFIG_STEPS } from './steps.js';

/** The keys of version 2, which said whether the plugin brings the commands; the project has them now (ADR-0024). */
const GONE_KEYS = ['skills', 'offerPlugin'] as const;

function withoutKey(text: string, key: string): string {
  const root = parseTree(text);
  const property = root === undefined ? undefined : findNodeAtLocation(root, [key])?.parent;
  return property === undefined ? text : (withoutNode(text, property) ?? text);
}

function withoutGoneKeys(text: string, version: unknown): Migrated {
  const { bom, body } = splitBom(text);
  const finding = repeatedKeyFinding(body, parseTree(body));
  if (finding !== undefined) return { ok: false, finding };
  const kept = GONE_KEYS.reduce(withoutKey, body);
  const isNewer = version === CONFIG_VERSION;
  return { ok: true, text: bom + (isNewer ? editDocument(kept, ['version'], WRITTEN_CONFIG_VERSION) : kept) };
}

/**
 * A config's text in the format the kit writes (`WRITTEN_CONFIG_VERSION`).
 * It loses the keys of version 2, whatever they hold, and goes back to version 1, which every kit reads.
 */
export function inConfigFormat(text: string, raw: Readonly<Record<string, unknown>>): Migrated {
  const { version = 1 } = raw;
  // Never true while version 2 is the newest.
  if (WRITTEN_CONFIG_VERSION === CONFIG_VERSION) {
    return migrateText(text, version, { versionKey: 'version', steps: CONFIG_STEPS });
  }
  const isCurrent = version !== CONFIG_VERSION && !GONE_KEYS.some((key) => Object.hasOwn(raw, key));
  return isCurrent ? { ok: true, text } : withoutGoneKeys(text, version);
}
