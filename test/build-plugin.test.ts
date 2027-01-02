import { readFileSync, renameSync, symlinkSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ICON_FILE,
  MARKETPLACE_FILE,
  PLUGIN_FILE,
  pluginProblems,
  README_FILE,
} from '../scripts/plugin-rules.mjs';
import { BRAND } from '../src/core/brand.js';
import { skillProblems } from '../src/core/skill-rules.js';
import { canSymlink, REPO_ROOT, type RunResult, runScript, tempDir, writeFiles } from './helpers.js';
import { filesUnder } from './install-helpers.js';
import { agentProblems } from './static-rules.js';

const SETUP = 'plugin/skills/setup/SKILL.md';
const AGENTS = ['docs', 'planner', 'reviewer', 'security-reviewer', 'tester'];
const { version: VERSION } = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
  version: string;
};

function build(dir: string, ...args: string[]): RunResult {
  return runScript('scripts/build-plugin.mjs', { args: [...args, dir] });
}

function built(): string {
  const dir = tempDir();
  const result = build(dir);
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  return dir;
}

function textsOf(dir: string): Map<string, string> {
  return new Map(filesUnder(dir).map((file) => [file, readFileSync(path.join(dir, file), 'utf8')]));
}

describe('build-plugin', () => {
  it('writes the manifests, the README, the icon, the setup skill and the five agents, and nothing else', () => {
    const texts = textsOf(built());
    const agents = AGENTS.map((name) => `plugin/agents/${name}.md`);
    expect([...texts.keys()].sort()).toEqual(
      [MARKETPLACE_FILE, PLUGIN_FILE, README_FILE, ICON_FILE, SETUP, ...agents].sort(),
    );
    for (const name of AGENTS) {
      const source = readFileSync(path.join(REPO_ROOT, `scripts/plugin/agents/${name}.md`), 'utf8');
      expect(texts.get(`plugin/agents/${name}.md`)).toBe(source);
    }
  });

  it('names the released version wherever a text runs the program', () => {
    const texts = textsOf(built());
    const run = `npx ${BRAND.npmName}`;
    const running = [...texts].filter(([, text]) => text.includes(`${BRAND.npmName}@${VERSION}`));
    expect(running.map(([file]) => file).sort()).toEqual([README_FILE, SETUP].sort());
    const others = [...texts].flatMap(([file, text]) =>
      [...text.matchAll(new RegExp(`npx (?:-y )?${BRAND.npmName}(?!@${VERSION})[^\`\n]*`, 'g'))].map(
        ([found]) => [file, found],
      ),
    );
    // The person types this one in their own terminal: an older plugin could not bring a project to the newest version.
    expect(others).toEqual([[SETUP, `${run}@latest update`]]);
  });

  it('gives the same bytes on every run, with LF line ends, and a second run changes nothing', () => {
    const [first, second] = [built(), built()];
    const texts = textsOf(first);
    expect(textsOf(second)).toEqual(texts);
    expect(build(first).status).toBe(0);
    expect(textsOf(first)).toEqual(texts);
    texts.delete(ICON_FILE);
    expect([...texts.values()].filter((text) => text.includes('\r') || !text.endsWith('\n'))).toEqual([]);
  });

  it('names its icon in the manifest, a square PNG of 512 to 2048 pixels, copied byte for byte', () => {
    const dir = built();
    const { icon } = JSON.parse(readFileSync(path.join(dir, PLUGIN_FILE), 'utf8')) as { icon: string };
    const png = readFileSync(path.join(dir, 'plugin', icon));
    expect(icon).toBe('./.claude-plugin/icon.png');
    expect(png.equals(readFileSync(path.join(REPO_ROOT, 'scripts/plugin/icon.png')))).toBe(true);
    expect(png.subarray(0, 8).toString('latin1')).toBe('\x89PNG\r\n\x1a\n');
    const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    expect(height).toBe(width);
    expect(width).toBeGreaterThanOrEqual(512);
    expect(width).toBeLessThanOrEqual(2048);
    expect(png.length).toBeLessThan(100_000);
  });

  it('names the plugin and the marketplace after the brand, with the version of the package', () => {
    const texts = textsOf(built());
    expect(JSON.parse(texts.get(PLUGIN_FILE) ?? '')).toMatchObject({
      name: BRAND.pluginName,
      displayName: BRAND.displayName,
      version: VERSION,
    });
    const marketplace = JSON.parse(texts.get(MARKETPLACE_FILE) ?? '') as { plugins: object[] };
    expect(marketplace).toMatchObject({ name: BRAND.marketplaceName });
    expect(marketplace.plugins).toEqual([
      { name: BRAND.pluginName, source: './plugin', description: expect.any(String) as string },
    ]);
  });

  it('removes a file an earlier build wrote and this one does not', () => {
    const dir = built();
    writeFiles(dir, { 'plugin/skills/gone/SKILL.md': '# Gone\n' });
    expect(build(dir).status).toBe(0);
    expect(filesUnder(dir)).not.toContain('plugin/skills/gone/SKILL.md');
  });

  it.each([
    ['no manifest', { 'plugin/index.js': 'mine\n' }],
    ['the manifest of another plugin', { [PLUGIN_FILE]: '{ "name": "other-kit" }\n' }],
  ])('leaves a plugin folder with %s as it is, and says so', (_name, files) => {
    const dir = tempDir();
    writeFiles(dir, files);
    const before = textsOf(dir);
    const result = build(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is no earlier build of this plugin');
    expect(textsOf(dir)).toEqual(before);
  });

  it('refuses more than one folder and an option it does not know', () => {
    for (const args of [['a', 'b'], ['--force']]) {
      const result = runScript('scripts/build-plugin.mjs', { args });
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('Usage: node scripts/build-plugin.mjs');
    }
  });
});

describe('build-plugin --check', () => {
  it('passes the build itself', () => {
    expect(build(built(), '--check').status).toBe(0);
  });

  it.each<[string, (dir: string) => void, string]>([
    [
      'an edited skill',
      (dir) => {
        writeFiles(dir, { 'plugin/skills/setup/SKILL.md': '# Mine\n' });
      },
      'plugin/skills/setup/SKILL.md is missing, is a link or differs',
    ],
    [
      'a missing marketplace file',
      (dir) => {
        unlinkSync(path.join(dir, MARKETPLACE_FILE));
      },
      `${MARKETPLACE_FILE} is missing, is a link or differs`,
    ],
    [
      'a file the build does not have',
      (dir) => {
        writeFiles(dir, { 'plugin/hooks/hooks.json': '{}\n' });
      },
      'plugin/hooks/hooks.json is not in the build',
    ],
  ])('fails on %s, names it and writes nothing', (_name, change, problem) => {
    const dir = built();
    change(dir);
    const before = textsOf(dir);
    const result = build(dir, '--check');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(problem);
    expect(result.stderr).toContain('Run node scripts/build-plugin.mjs');
    expect(textsOf(dir)).toEqual(before);
  });

  it.runIf(canSymlink()).each(['plugin/skills/setup/SKILL.md', 'plugin/skills/setup', 'plugin'])(
    'fails when %s is a link to the same content outside the plugin',
    (linked) => {
      const dir = built();
      const outside = path.join(tempDir(), 'moved');
      renameSync(path.join(dir, linked), outside);
      symlinkSync(outside, path.join(dir, linked));
      const result = build(dir, '--check');
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('plugin/skills/setup/SKILL.md is missing, is a link or differs');
    },
  );
});

describe('the built plugin (ADR-0016)', () => {
  it('has no hook, MCP server or setting, and its skills and agents pass the static rules of the project ones', () => {
    const texts = textsOf(built());
    expect(pluginProblems(texts)).toEqual([]);
    for (const [file, text] of texts) {
      if (file.startsWith('plugin/skills/')) expect(skillProblems(text), file).toEqual([]);
      if (file.startsWith('plugin/agents/')) expect(agentProblems(text), file).toEqual([]);
    }
  });

  it.each([
    'plugin/hooks/hooks.json',
    'plugin/.mcp.json',
    'plugin/.lsp.json',
    'plugin/settings.json',
    'plugin/bin/run',
    'plugin/CLAUDE.md',
    'plugin/skills/setup/run.mjs',
  ])('would fail with %s in it', (file) => {
    const texts = textsOf(built()).set(file, '{}\n');
    expect(pluginProblems(texts).join('\n')).toContain(
      `${file} is no skill, agent, manifest, README or icon`,
    );
  });

  it('would fail without its icon, with one in another place and with a manifest that names another file', () => {
    const without = textsOf(built());
    without.delete(ICON_FILE);
    expect(pluginProblems(without)).toEqual([`${ICON_FILE} is missing`]);
    expect(pluginProblems(textsOf(built()).set('plugin/icon.png', 'png'))).toHaveLength(1);
    const renamed = textsOf(built());
    renamed.set(PLUGIN_FILE, (renamed.get(PLUGIN_FILE) ?? '').replace('/icon.png', '/other.png'));
    expect(pluginProblems(renamed).join('\n')).toContain(`${PLUGIN_FILE} icon: `);
  });

  it.each(['hooks', 'mcpServers', 'lspServers', 'settings', 'userConfig'])(
    'would fail with %s in either manifest',
    (field) => {
      for (const file of [PLUGIN_FILE, MARKETPLACE_FILE]) {
        const texts = textsOf(built());
        const manifest = JSON.parse(texts.get(file) ?? '') as { plugins?: object[] };
        const target = manifest.plugins?.[0] ?? manifest;
        Object.assign(target, { [field]: {} });
        texts.set(file, JSON.stringify(manifest));
        expect(pluginProblems(texts).join('\n'), file).toContain(field);
      }
    },
  );

  it('would fail with a description over 500 characters in either manifest', () => {
    for (const file of [PLUGIN_FILE, MARKETPLACE_FILE]) {
      const texts = textsOf(built());
      const withDescription = (length: number): Map<string, string> => {
        const manifest = JSON.parse(texts.get(file) ?? '') as { plugins?: object[] };
        Object.assign(manifest.plugins?.[0] ?? manifest, { description: 'x'.repeat(length) });
        return new Map(texts).set(file, JSON.stringify(manifest));
      };
      expect(pluginProblems(withDescription(500)), file).toEqual([]);
      const problems = pluginProblems(withDescription(501));
      expect(problems, file).toHaveLength(1);
      expect(problems[0], file).toContain('description: longer than 500 characters');
    }
  });

  it('would fail with a skill that allows itself more', () => {
    const texts = textsOf(built());
    const skill = 'plugin/skills/setup/SKILL.md';
    texts.set(
      skill,
      (texts.get(skill) ?? '').replace('name: setup\n', 'name: setup\nallowed-tools: Bash(sh x)\n'),
    );
    expect(pluginProblems(texts).join('\n')).toContain('lets sh run anything');
  });

  it('would fail with a skill that runs a command at load time', () => {
    const texts = textsOf(built());
    const skill = 'plugin/skills/setup/SKILL.md';
    texts.set(skill, `${texts.get(skill) ?? ''}\n\`\`\`!\nnode --version\n\`\`\`\n`);
    expect(pluginProblems(texts)).toEqual([`${skill}: the skill runs a command at load time`]);
  });

  it('would fail with an agent that breaks the rules for agents, naming each one', () => {
    const agent = 'plugin/agents/planner.md';
    const fields = 'name: planner\ndescription: Plans.\npermissionMode: bypassPermissions\nmcpServers: {}';
    const texts = textsOf(built()).set(agent, `---\n${fields}\n---\n\nPlan.\n`);
    expect(pluginProblems(texts)).toEqual([
      `${agent}: agent key mcpServers`,
      `${agent}: agent permissionMode is bypassPermissions`,
      `${agent}: the agent lists no tools`,
      `${agent}: the agent does not forbid Agent`,
    ]);
  });

  it.each([
    ['a missing manifest', undefined, `${PLUGIN_FILE} is missing`],
    ['a manifest that is no JSON', '{', 'is not valid JSON'],
    ['a reserved name', '{"name":"claude-kit"}', PLUGIN_FILE],
  ])('would fail with %s', (_name, text, problem) => {
    const texts = textsOf(built());
    if (text === undefined) texts.delete(PLUGIN_FILE);
    else texts.set(PLUGIN_FILE, text);
    expect(pluginProblems(texts).join('\n')).toContain(problem);
  });

  it('would fail when the marketplace lists another name than the plugin has', () => {
    const texts = textsOf(built());
    texts.set(PLUGIN_FILE, (texts.get(PLUGIN_FILE) ?? '').replace(`"${BRAND.pluginName}"`, '"other-kit"'));
    expect(pluginProblems(texts).join('\n')).toContain('but the plugin is named "other-kit"');
  });
});
