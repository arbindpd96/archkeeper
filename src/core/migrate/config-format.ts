import { findNodeAtLocation, parseTree } from 'jsonc-parser';
import { CONFIG_VERSION, configVersionFor } from '../config-schema.js';
import { editDocument, repeatedKeyFinding, withoutNode } from '../json-entries.js';
import { BYTE_ORDER_MARK } from '../text.js';
import { type Migrated, migrateText } from './chain.js';
import { CONFIG_STEPS } from './steps.js';

function withoutKey(text: string, key: string): string {
  const root = parseTree(text);
  const property = root === undefined ? undefined : findNodeAtLocation(root, [key])?.parent;
  return property === undefined ? text : (withoutNode(text, property) ?? text);
}

function inLocalFormat(text: string, version: unknown): Migrated {
  const bom = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  const body = text.slice(bom.length);
  const finding = repeatedKeyFinding(body, parseTree(body));
  if (finding !== undefined) return { ok: false, finding };
  const kept = ['skills', 'offerPlugin'].reduce(withoutKey, body);
  const wanted = configVersionFor('local');
  return {
    ok: true,
    text: bom + (version === CONFIG_VERSION ? editDocument(kept, ['version'], wanted) : kept),
  };
}

/**
 * A config's text in the format its skills ask for (`configVersionFor`): migrated, or, where the skills are files of the
 * project, without the keys of version 2 and back in the format older kits read. A value of `skills` that is none goes to the
 * newest format as it is, for the schema to refuse.
 */
export function inConfigFormat(text: string, raw: Readonly<Record<string, unknown>>): Migrated {
  const { version = 1, skills = 'local' } = raw;
  if (skills !== 'local' || configVersionFor('local') === CONFIG_VERSION) {
    return migrateText(text, version, { versionKey: 'version', steps: CONFIG_STEPS });
  }
  if (raw.skills === undefined && version !== CONFIG_VERSION) return { ok: true, text };
  return inLocalFormat(text, version);
}
