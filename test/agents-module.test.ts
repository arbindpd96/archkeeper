import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHARS_PER_TOKEN } from '../scripts/context-rules.mjs';
import { type KitModule, templatePath } from '../src/core/loader.js';
import { catalogOwnership } from '../src/core/ownable.js';
import { frontmatterOf } from '../src/core/skill-rules.js';
import { contentHash } from '../src/core/hash.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { KIT, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { agentProblems, agentTools } from './static-rules.js';
import { edit, LOCK, NEXT, read } from './update-helpers.js';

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

const OWN_AGENT = '.claude/agents/reviewer.md';
const OWN_TEXT = '---\nname: reviewer\ndescription: Mine.\ntools: Read\n---\n\nMy own.\n';

async function projectWhoseLockClaimsTheAgent(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, { [OWN_AGENT]: OWN_TEXT });
  await runInit(dir, ['--yes']);
  edit(dir, LOCK, (text) => {
    const lock = JSON.parse(text) as { files: Record<string, object> };
    const claim = { module: 'agents', strategy: 'owned', base: contentHash(OWN_TEXT) };
    return `${JSON.stringify({ ...lock, files: { ...lock.files, [OWN_AGENT]: claim } }, null, 2)}\n`;
  });
  return dir;
}

describe('the agents of the plugin (v0.3 M2)', () => {
  it('are five, for the plugin only and in no preset', () => {
    expect(AGENTS.map(({ name }) => name)).toEqual([...READ_ONLY, 'tester', 'docs']);
    expect(manifest.presets).toEqual([]);
    for (const { name, file } of AGENTS) {
      expect(file).toMatchObject({ to: `.claude/agents/${name}.md`, target: 'plugin', strategy: 'owned' });
    }
  });

  it.each(AGENTS.map((agent) => [agent.name, agent] as const))(
    '%s keeps the static rules, under its own name, with no memory and no template variable',
    (name, { text, fields }) => {
      expect(agentProblems(text)).toEqual([]);
      expect(fields.has('memory')).toBe(false);
      expect(fields.get('name')).toBe(name);
      expect(text).not.toContain('{{');
    },
  );

  it.each(READ_ONLY)('%s can only read, since a shell would let it change files', (name) => {
    const fields = AGENTS.find((agent) => agent.name === name)?.fields ?? NO_FIELDS;
    expect(agentTools(fields, 'tools')).toEqual(['Read', 'Grep', 'Glob']);
    expect(agentTools(fields, 'disallowedTools')).toEqual(expect.arrayContaining(WRITES));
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
    expect(stdout).toContain('agents (comes with the Claude Code plugin, not with setup)');
    expect(existsSync(path.join(dir, '.claude/agents'))).toBe(false);
  });

  it("are not the kit's in a project, so an agent of the same name there is the user's", () => {
    const manifests = [...KIT.modules.values()].map((kit) => kit.manifest);
    expect(catalogOwnership(manifests, TEST_BRAND).owns(OWN_AGENT)).toBe(false);
  });

  it.each([
    ['update', async (dir: string) => runUpdate(dir, ['--yes'], NEXT)],
    ['uninstall', async (dir: string) => runUninstall(dir, ['--yes'])],
  ])("%s keeps the user's own agent though the lock claims it", async (_command, run) => {
    const dir = await projectWhoseLockClaimsTheAgent();
    const { stdout } = await run(dir);
    expect(stdout).toContain(`${OWN_AGENT}: no module of this kit could have written it`);
    expect(read(dir, OWN_AGENT)).toBe(OWN_TEXT);
  });
});
