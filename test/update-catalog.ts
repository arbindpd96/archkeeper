import { type ModuleManifest, moduleManifestSchema } from '../src/core/manifest-schema.js';
import { catalogOwnable } from '../src/core/ownable.js';
import type { Ownable } from '../src/core/plan-types.js';
import { type ManifestData, plainManifest } from './kit-fixtures.js';
import { TEST_BRAND } from './plan-fixtures.js';
import { hookTimeout, type KitChange, serverUrl } from './update-fixtures.js';

const owned = (to: string): object => ({ from: 'kit.md', to, strategy: 'owned', target: 'project' });
const blocks = (ids: readonly string[]): object[] =>
  ids.map((id) => ({ file: 'AGENTS.md', id, template: `${id}.md` }));
const AGENTS = { to: 'AGENTS.md', strategy: 'blocks', target: 'project' };
const JSON_FILES = ['.claude/settings.json', '.mcp.json'].map((to) => ({
  to,
  strategy: 'json',
  target: 'project',
}));

function parsed(data: ManifestData): ModuleManifest {
  return moduleManifestSchema.parse(data);
}

/** Whether a rule the first version writes stays through the change: the next one drops it without retiring it. */
export function leftRule(change: KitChange, rule: string): boolean {
  return change.v1Rules.includes(rule) && !change.v2Rules.includes(rule) && !change.retire;
}

// The next version's module m, which retires old.md and, when the change says so, the rules it no longer writes.
function nextModule(change: KitChange): ModuleManifest {
  const dropped = change.v1Rules.filter((rule) => !change.v2Rules.includes(rule));
  const script = { event: 'PreToolUse', script: 'dist/hooks/guard.mjs', timeout: hookTimeout(change, 2) };
  return parsed(
    plainManifest('m', {
      files: [
        owned('rule.md'),
        { from: 'notes.md', to: 'notes.md', strategy: 'create-only', target: 'project' },
        owned('new.md'),
        AGENTS,
        ...JSON_FILES,
      ],
      blocks: blocks(['alpha', 'beta', ...(change.delta ? ['delta'] : [])]),
      hooks: change.hook === 'none' ? [] : [script],
      permissions: { deny: change.v2Rules },
      mcpServers: [{ name: 'docs', type: 'http', url: serverUrl(change, 2) }],
      retired: ['old.md'],
      retiredEntries: change.retire ? { permissions: { deny: dropped } } : {},
    }),
  );
}

/**
 * What the next kit version's catalog could own, as `catalogOwnable` builds it from its manifests: module m, and
 * module gone, which wrote gone.md and the gamma block and which the config leaves out.
 */
export function ownableOf(change: KitChange): Ownable {
  const gone = parsed(
    plainManifest('gone', { files: [owned('gone.md'), AGENTS], blocks: blocks(['gamma']) }),
  );
  return catalogOwnable([nextModule(change), gone], TEST_BRAND);
}
