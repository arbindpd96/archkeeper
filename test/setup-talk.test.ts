import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { extrasHelp } from '../src/cli/setup-ready.js';
import { fixtureCopy, tempDir, writeFiles } from './helpers.js';
import { runInit, unfolded } from './init-helpers.js';
import { projectText } from './install-helpers.js';

const QUESTION = 'Write these files?';

describe('what setup says about git when it only makes new files', () => {
  it.each([
    ['not-a-repo', 'not used here yet; type git init to be able to undo later changes'],
    ['ignored', 'ignores this folder, so it keeps no record of it'],
  ] as const)('says in the plan that git is %s, and asks nothing about it', async (git, row) => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, [], { interactive: true, git, answers: ['medium', true] });
    expect([result.code, result.asked.slice(1)]).toEqual([0, [QUESTION]]);
    expect(unfolded(result.stdout)).toContain(row);
  });

  it.each(['dirty', 'unknown', 'filters'] as const)(
    'still asks, with No picked, when git is %s',
    async (git) => {
      const { dir } = fixtureCopy('ts-app');
      const before = projectText(dir);
      const result = await runInit(dir, [], { interactive: true, git, answers: ['medium', false] });
      expect(result.code).toBe(1);
      expect([result.asked.slice(1), result.defaults.slice(1)]).toEqual([['Go on anyway?'], [false]]);
      expect(projectText(dir)).toBe(before);
    },
  );
});

describe('what the plan says besides its files', () => {
  it('names what setup found, the size, a part it leaves out and its own records', async () => {
    const { dir } = fixtureCopy('ts-app');
    const given = await runInit(dir, ['--preset', 'small'], { interactive: true, answers: [false] });
    expect(given.stdout).toMatch(/For +TypeScript and JavaScript, small\n/);
    expect(given.stdout).toMatch(/Ours +our records in \S+\/\n/);
    const empty = await runInit(tempDir(), [], { interactive: true, answers: ['medium', false] });
    expect(unfolded(empty.stdout)).toContain(
      'For no language we know, medium, without format-on-edit (no formatter found) New',
    );
  });

  it.each([
    [{ 'go.mod': 'module shop\n' }, 'Go (without rules of its own)'],
    [{ 'Cargo.toml': '[package]\nname = "shop"\n' }, 'Rust (without rules of its own)'],
    [
      { 'go.mod': 'module shop\n', 'shop_test.go': 'package shop\n', 'package.json': '{}' },
      'TypeScript and JavaScript, Go (without rules of its own)',
    ],
  ])('names a language that has no rules of its own: %j', async (files, found) => {
    const dir = tempDir();
    writeFiles(dir, files);
    const answers = ['medium', 'every', false];
    const { stdout } = await runInit(dir, [], { interactive: true, answers });
    expect(unfolded(stdout)).toContain(`For ${found}, medium`);
  });

  it('lists every file, what it leaves out and its config, when asked to, and then asks again', async () => {
    const dir = tempDir();
    writeFileSync(path.join(dir, 'CLAUDE.md'), '# Mine\n');
    const answers = ['medium', 'every', false];
    const { asked, stdout } = await runInit(dir, [], { interactive: true, git: 'clean', answers });
    expect(asked.slice(1)).toEqual([QUESTION, QUESTION]);
    const list = stdout.slice(stdout.lastIndexOf('Left out'));
    expect(list).toMatch(/^Left out +format-on-edit: it needs /);
    expect(list).toMatch(/\n +New +\.claude\/hooks\/\S+\/guard-bash\.mjs\n/);
    expect(list).toMatch(/\n +Changed +CLAUDE\.md\n/);
    expect(list).toMatch(/\n +Also +\S+\/config\.json, and what .+ wrote down\n/);
  });

  it('says that only its own records changed, where no other file did', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes']);
    const again = await runInit(dir, [], { version: '1.1.0', interactive: true, answers: [true] });
    expect(again.code).toBe(0);
    expect(again.stdout).toContain('Only our own records change\n');
    expect(again.stdout).toContain('ts-app is ready. Only our own records changed.');
  });

  it("shortens a long folder's name", async () => {
    const dir = path.join(tempDir(), 'w'.repeat(200));
    mkdirSync(dir);
    const result = await runInit(dir, ['--preset', 'small'], { interactive: true, answers: [true] });
    expect(result.stdout).not.toContain('w'.repeat(30));
  });
});

describe('every file of the plan', () => {
  it('has the labels of the short plan, and settings that stay out are shown only with --verbose', async () => {
    const { dir } = fixtureCopy('ts-app');
    const answers = ['medium', 'every', false];
    const short = await runInit(dir, [], { interactive: true, answers });
    expect(short.stdout).toMatch(/New +AGENTS\.md\n/);
    expect(short.stdout).toMatch(/Kept +eslint\.config\.js stays as it is\n/);
    expect(short.stdout).not.toContain('no-explicit-any');
    const long = await runInit(dir, ['--verbose'], { interactive: true, answers: ['medium', false] });
    expect(long.stdout).toContain('no-explicit-any');
  });
});

describe('a screen where nobody can answer', () => {
  it('gets the plan to read, no question, and the flag that is missing', async () => {
    const { dir } = fixtureCopy('ts-app');
    const before = projectText(dir);
    const setup = { interactive: true, keyboard: false } as const;
    const result = await runInit(dir, ['--preset', 'medium'], setup);
    expect([result.code, result.asked]).toEqual([1, []]);
    expect(result.stdout).toMatch(/New +AGENTS\.md/);
    expect(result.stdout).not.toContain('Plan:');
    expect(result.stderr).toContain('--yes');
    expect(projectText(dir)).toBe(before);
  });
});

describe('the help of setup', () => {
  it('names the extras that the last screen points to', () => {
    expect(extrasHelp()).toContain('/sandbox');
    expect(extrasHelp()).toMatch(/\/plugin install typescript-lsp@\S+\n +jumps to definitions in TypeScript/);
    expect(extrasHelp()).toContain('/plugin install pyright-lsp@');
  });
});
