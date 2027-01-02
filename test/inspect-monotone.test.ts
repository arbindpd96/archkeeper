import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { inspectView } from '../src/cli/inspect-view.js';
import { BRAND } from '../src/core/brand.js';
import { inspectFolder } from '../src/core/inspect/inspect.js';
import { kitHooksOf } from '../src/core/inspect/kit-hooks.js';
import type { InspectView } from '../src/core/inspect/view.js';
import { realTemp } from './helpers.js';
import { KIT } from './init-helpers.js';

const KIT_HOOKS = kitHooksOf(KIT.modules.values(), BRAND);
const HOOK = '{ "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": "echo a" }] }] } }';
const MATTER = '---\nhooks: x\n---\n!`echo a`\n';

const PATHS = [
  '.claude/settings.json',
  '.claude/settings.local.json',
  '.claude/skills/a/SKILL.md',
  '.claude/skills/a/.claude-plugin/plugin.json',
  '.claude/commands/a.md',
  '.claude/agents/a.md',
  '.claude/launch.json',
  '.claude/later.json',
  '.mcp.json',
  '.cursor/mcp.json',
  'CLAUDE.md',
  'app/.claude/settings.json',
  'app/.mcp.json',
  `${BRAND.stateDir}/config.json`,
  `${BRAND.stateDir}/lock.json`,
  `${BRAND.hookDir}/guard-bash.mjs`,
];
const TEXTS = [HOOK, MATTER, '{}', '{', '', '{ "mcpServers": { "a": { "command": "echo" } } }'];

const files = fc.dictionary(fc.constantFrom(...PATHS), fc.constantFrom(...TEXTS), { noNullPrototype: true });

/** Everything a folder gives, each as one text, so that two folders can be compared. */
function given(folder: Record<string, string>): string[] {
  const { findings, notChecked } = inspectFolder(inspectView(realTemp(folder)), KIT_HOOKS, KIT.agents);
  return [...findings, ...notChecked].map((one) => JSON.stringify(one));
}

describe('inspectFolder', () => {
  it('gives no less when a file is added to the folder', () => {
    fc.assert(
      fc.property(files, fc.constantFrom(...PATHS), fc.constantFrom(...TEXTS), (folder, file, text) => {
        fc.pre(!Object.hasOwn(folder, file));
        const after = given({ ...folder, [file]: text });
        expect(given(folder).filter((one) => !after.includes(one))).toEqual([]);
      }),
      { numRuns: 60 },
    );
  });

  it('gives no report when the view fails', () => {
    const view: InspectView = {
      ...inspectView(realTemp({ '.mcp.json': '{}' })),
      read: () => {
        throw new Error('failed');
      },
    };
    expect(() => inspectFolder(view, KIT_HOOKS, KIT.agents)).toThrow('failed');
  });
});
