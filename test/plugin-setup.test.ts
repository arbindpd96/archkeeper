import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { README_FILE } from '../scripts/plugin-rules.mjs';
import { BRAND } from '../src/core/brand.js';
import { isSkillCopy } from '../src/core/skill-delivery.js';
import { frontmatterOf } from '../src/core/skill-rules.js';
import { fixtureCopy, runScript, tempDir } from './helpers.js';
import { KIT, runInit } from './init-helpers.js';
import { filesUnder } from './install-helpers.js';

const SIZES = KIT.presets.map((preset) => preset.name);
const WRITE_QUESTION = '"Shall I write these files?"';

let texts: ReadonlyMap<string, string> = new Map();
let setup = '';

// One build for all tests of this file; tempDir removes its folder once the first test ends.
beforeEach(() => {
  if (texts.size > 0) return;
  const dir = tempDir();
  expect(runScript('scripts/build-plugin.mjs', { args: [dir] })).toMatchObject({ status: 0, stderr: '' });
  texts = new Map(filesUnder(dir).map((file) => [file, readFileSync(path.join(dir, file), 'utf8')]));
  setup = texts.get('plugin/skills/setup/SKILL.md') ?? '';
});

/** The arguments of each `init` command the skill names, in its order. */
function initCommands(): string[][] {
  return [...setup.matchAll(/`npx -y \S+ init ([^`]+)`/g)].map((match) => (match[1] ?? '').split(' '));
}

describe('the setup skill', () => {
  it('starts only when the person types it', () => {
    expect(frontmatterOf(setup)?.get('disable-model-invocation')).toBe('true');
  });

  it('names two init commands: one that only looks, and after the question for a yes one that writes', () => {
    const [look, write, ...others] = initCommands();
    expect(look).toEqual(['--dry-run', '--preset', KIT.defaultPreset, '--skills', 'plugin']);
    expect(write).toEqual(['--yes', '--preset', KIT.defaultPreset, '--skills', 'plugin']);
    expect(others).toEqual([]);
    expect(setup.split(WRITE_QUESTION)).toHaveLength(2);
    expect(setup.indexOf(WRITE_QUESTION)).toBeLessThan(setup.indexOf('init --yes'));
    expect(setup.indexOf('init --dry-run')).toBeLessThan(setup.indexOf(WRITE_QUESTION));
  });

  it('offers every preset, and looks for the config that says the project is set up', () => {
    for (const size of SIZES) expect(setup).toContain(`- ${size}: `);
    expect(setup).toContain(`\`${BRAND.stateDir}/config.json\``);
  });

  it.each(SIZES)(
    'with %s, its first command writes nothing and its second sets up without skills',
    async (size) => {
      const { dir } = fixtureCopy('ts-app');
      const before = filesUnder(dir);
      const [look = [], write = []] = initCommands().map((args) =>
        args.map((arg) => (arg === KIT.defaultPreset ? size : arg)),
      );
      expect((await runInit(dir, look)).code).toBe(0);
      expect(filesUnder(dir)).toEqual(before);
      expect((await runInit(dir, write)).code).toBe(0);
      expect(filesUnder(dir)).toContain('.claude/settings.json');
      expect(filesUnder(dir).filter(isSkillCopy)).toEqual([]);
    },
  );

  it('never reaches a project, not even one that keeps its skills in its own files', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--preset', 'full'])).code).toBe(0);
    const skills = filesUnder(dir).filter(isSkillCopy);
    expect(skills.length).toBeGreaterThan(0);
    expect(skills).not.toContain('.claude/skills/setup/SKILL.md');
  });
});

describe('the plugin’s README', () => {
  it('has at least 40 words and names every skill that runs the program', () => {
    const readme = texts.get(README_FILE) ?? '';
    expect(readme.split(/\s+/).length).toBeGreaterThanOrEqual(40);
    const running = [...texts].flatMap(([file, text]) => {
      const name = /^plugin\/skills\/([^/]+)\/SKILL\.md$/.exec(file)?.[1];
      return name !== undefined && text.includes('npx ') ? [name] : [];
    });
    expect(running).toContain('setup');
    for (const name of running) expect(readme).toContain(`\`${name}\``);
  });
});
