import { inspectView } from '../src/cli/inspect-view.js';
import { BRAND } from '../src/core/brand.js';
import { kitHooksOf } from '../src/core/inspect/kit-hooks.js';
import { findingTally, type ListedFinding, type Listing } from '../src/core/inspect/listing.js';
import { addMcpFindings } from '../src/core/inspect/mcp-findings.js';
import { addSettingsFindings } from '../src/core/inspect/settings-findings.js';
import type { InspectView } from '../src/core/inspect/view.js';
import { realTemp } from './helpers.js';
import { KIT } from './init-helpers.js';

/** The settings file that the tests write. */
export const SETTINGS = '.claude/settings.json';

const KIT_HOOKS = kitHooksOf(KIT.modules.values(), BRAND);

/** What the settings files and the `.mcp.json` files of a folder give. */
export function inspected(root: string, view: InspectView = inspectView(root)): Listing {
  const tally = findingTally();
  addSettingsFindings(view, tally, KIT_HOOKS);
  addMcpFindings(view, tally);
  return tally.listing();
}

/** The findings of a project of one JSON file. */
export function found(file: string, value: unknown): readonly ListedFinding[] {
  return inspected(realTemp({ [file]: JSON.stringify(value) })).findings;
}

/** Each finding as its kind, id and text. */
export function brief(findings: readonly ListedFinding[]): string[] {
  return findings.map(({ id, kind, text }) => `${kind} ${id} ${text ?? ''}`);
}

/** What an `.mcp.json` with one server gives. */
export function servers(server: unknown): string[] {
  return brief(found('.mcp.json', { mcpServers: { one: server } }));
}
