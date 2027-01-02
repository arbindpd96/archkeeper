import { describe, expect, it } from 'vitest';
import { extrasHelp } from '../src/cli/setup-ready.js';
import { fixtureCopy } from './helpers.js';
import { runInit, unfolded } from './init-helpers.js';
import { projectText } from './install-helpers.js';

const QUESTION = 'Write these files?';

describe('what setup says about git when it only makes new files', () => {
  it.each([
    ['not-a-repo', 'not used here yet; the first step afterwards shows how'],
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
    const setup = { interactive: true, env: { TERM: 'dumb' } };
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
