import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHARS_PER_TOKEN } from '../scripts/context-rules.mjs';
import { type KitModule, templatePath } from '../src/core/loader.js';
import { catalogOwnable } from '../src/core/ownable.js';
import { frontmatterOf } from '../src/core/skill-rules.js';
import { fixtureCopy } from './helpers.js';
import { KIT, runInit } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { agentProblems, agentTools } from './static-rules.js';

const MAX_DESCRIPTION_TOKENS = 150;
const READ_ONLY = ['reviewer', 'security-reviewer', 'planner'];
const WRITES = ['Write', 'Edit', 'NotebookEdit', 'Bash'];

function agentsModule(): KitModule {
  const kit = KIT.modules.get('agents');
  if (kit === undefined) throw new Error('modules/agents is missing');
  return kit;
}

const NO_FIELDS = new Map<string, string | string[]>();
const { manifest, sources } = agentsModule();
const AGENTS = manifest.files.map((file) => {
  const text = sources.get(templatePath('agents', file.from ?? '')) ?? '';
  return { name: path.posix.basename(file.to, '.md'), file, text, fields: frontmatterOf(text) ?? NO_FIELDS };
});

describe('the agents of the plugin (v0.3 M2)', () => {
  it('are five, for the plugin only and in no preset', () => {
    expect(AGENTS.map(({ name }) => name)).toEqual([...READ_ONLY, 'tester', 'docs']);
    expect(manifest.presets).toEqual([]);
    for (const { name, file } of AGENTS) {
      expect(file).toMatchObject({ to: `.claude/agents/${name}.md`, target: 'plugin', strategy: 'owned' });
    }
  });

  it.each(AGENTS.map((agent) => [agent.name, agent] as const))(
    '%s keeps the static rules, under its own name, with no template variable',
    (name, { text, fields }) => {
      expect(agentProblems(text)).toEqual([]);
      expect(fields.get('name')).toBe(name);
      expect(text).not.toContain('{{');
    },
  );

  it.each(READ_ONLY)('%s can only read, since a shell or memory would let it change files', (name) => {
    const fields = AGENTS.find((agent) => agent.name === name)?.fields ?? NO_FIELDS;
    expect(agentTools(fields, 'tools')).toEqual(['Read', 'Grep', 'Glob']);
    expect(agentTools(fields, 'disallowedTools')).toEqual(expect.arrayContaining(WRITES));
    expect(fields.has('memory')).toBe(false);
  });

  it('docs has no shell', () => {
    const fields = AGENTS.find((agent) => agent.name === 'docs')?.fields ?? NO_FIELDS;
    expect(agentTools(fields, 'tools')).not.toContain('Bash');
    expect(agentTools(fields, 'disallowedTools')).toContain('Bash');
  });

  it('cost under 150 tokens of descriptions in every session, as the context budget counts them', () => {
    const chars = AGENTS.reduce((sum, { fields }) => sum + String(fields.get('description')).length, 0);
    expect(chars / CHARS_PER_TOKEN).toBeLessThan(MAX_DESCRIPTION_TOKENS);
  });

  it('are never written by init, which says where they come from', async () => {
    const { dir } = fixtureCopy('ts-app');
    const { code, stdout } = await runInit(dir, ['--yes', '--modules', '+agents']);
    expect(code).toBe(0);
    expect(stdout).toContain('agents (comes with the Claude Code plugin, not with init)');
    expect(existsSync(path.join(dir, '.claude/agents'))).toBe(false);
  });

  it("leave a project's own agent of the same name to the user, whatever the lock says", () => {
    const manifests = [...KIT.modules.values()].map((kit) => kit.manifest);
    expect(catalogOwnable(manifests, TEST_BRAND)('.claude/agents/reviewer.md')).toBe(false);
  });
});
