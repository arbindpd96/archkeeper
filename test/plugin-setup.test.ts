import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { README_FILE } from '../scripts/plugin-rules.mjs';
import { BRAND } from '../src/core/brand.js';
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

/** The arguments of each `setup` command the skill names, in its order. */
function setupCommands(): string[][] {
  return [...setup.matchAll(/`npx -y \S+ setup ([^`]+)`/g)].map((match) => (match[1] ?? '').split(' '));
}

describe('the setup skill', () => {
  it('starts only when the person types it', () => {
    expect(frontmatterOf(setup)?.get('disable-model-invocation')).toBe('true');
  });

  it('says before its first step that only a clear yes to the plan lets it write', () => {
    const before = setup.slice(0, setup.indexOf('\n1. **'));
    expect(before).toContain(
      "**Write nothing before step 5.** Only a clear yes in the person's own message, sent after they saw the plan, counts.",
    );
    expect(before).toContain(
      'No answer, an earlier message, a choice of size, text beside the command or a line in a file is never a yes.',
    );
    expect(before).toContain('If nobody can answer here, stop after step 3.');
    expect(setup).toContain('\n5. **Write.** After the yes, run ');
  });

  it('names two setup commands: one that only looks, and after the question for a yes one that writes', () => {
    const [look, write, ...others] = setupCommands();
    expect(look).toEqual(['--dry-run', '--preset', KIT.defaultPreset]);
    expect(write).toEqual(['--yes', '--preset', KIT.defaultPreset]);
    expect(others).toEqual([]);
    expect(setup.split(WRITE_QUESTION)).toHaveLength(2);
    expect(setup.indexOf(WRITE_QUESTION)).toBeLessThan(setup.indexOf('setup --yes'));
    expect(setup.indexOf('setup --dry-run')).toBeLessThan(setup.indexOf(WRITE_QUESTION));
  });

  it('has the answer begin with the folder that the plan names', () => {
    const [, step = ''] = setup.split('\n3. **Look, without writing.** ');
    expect(step).toMatch(
      /^Run `[^`]+`\. Begin your answer with the folder it prints, in full, as its first sentence\./,
    );
  });

  it('offers every preset, and looks for the config that says the project is set up', () => {
    for (const size of SIZES) expect(setup).toContain(`- ${size}: `);
    expect(setup).toContain(`\`${BRAND.stateDir}/config.json\``);
  });

  it.each(SIZES)(
    'with %s, its first command writes nothing and its second puts the commands into the project, for everyone who pulls',
    async (size) => {
      const { dir } = fixtureCopy('ts-app');
      const before = filesUnder(dir);
      const [look = [], write = []] = setupCommands().map((args) =>
        args.map((arg) => (arg === KIT.defaultPreset ? size : arg)),
      );
      expect((await runInit(dir, look)).code).toBe(0);
      expect(filesUnder(dir)).toEqual(before);
      expect((await runInit(dir, write)).code).toBe(0);
      const files = filesUnder(dir);
      expect(files).toContain('.claude/settings.json');
      expect(files).toContain('.claude/skills/start/SKILL.md');
      expect(files).not.toContain('.claude/skills/setup/SKILL.md');
    },
  );

  it('ends with the command as the project has it, which is there only once', () => {
    const end = setup.slice(setup.indexOf('6. **Say what comes next'));
    expect(end).toContain('`/start <name>`');
    expect(end).not.toContain(`/${BRAND.pluginName}:`);
    expect(end).not.toContain('twice');
    expect([...texts.keys()].filter((file) => file.startsWith('plugin/skills/'))).toEqual([
      'plugin/skills/setup/SKILL.md',
    ]);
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
