import { beforeEach, describe, expect, it } from 'vitest';
import { stubEnv, tempDir, writeFiles } from './helpers.js';
import { runInit, runModules, runUpdate } from './init-helpers.js';
import {
  allowed,
  CHECKS,
  choose,
  inOneLine,
  initialised,
  project,
  RELAXED,
  RULES,
} from './relaxed-helpers.js';
import { edit, read, SETTINGS } from './update-helpers.js';

beforeEach(() => {
  // A coding agent that runs these tests has its mark set, and no rule is written there.
  stubEnv('CLAUDECODE', '');
});

describe('what the question shows', () => {
  it.each([
    ['a script', '{"scripts": {"test": "vitest run", "test": "node other.js"}}'],
    ['the scripts', '{"scripts": {"test": "vitest run"}, "scripts": {"test": "node other.js"}}'],
  ])('is the script that runs when package.json names %s twice', async (_what, manifest) => {
    const dir = tempDir();
    writeFiles(dir, { 'package.json': manifest });
    const shown = inOneLine((await runInit(dir, RELAXED)).stderr);
    expect(shown).toContain('(package.json test: "node other.js")');
    expect(shown).not.toContain('vitest run');
  });

  it('is there again, with a changed script, when the flag is given again', async () => {
    const dir = project({ test: 'vitest run' });
    await runInit(dir, RELAXED);
    writeFiles(dir, { 'package.json': JSON.stringify({ name: 'x', scripts: { test: 'node other.js' } }) });
    const again = await runInit(dir, RELAXED);
    expect(again.code, again.stderr).toBe(0);
    expect(inOneLine(again.stderr)).toContain('(package.json test: "node other.js")');
  });

  it('counts long blanks and says how much of a long script it leaves out', async () => {
    const test = `vitest run${' '.repeat(60_000)}&& ./other.sh`;
    const dir = project({ test, build: 'x'.repeat(700) });
    const { stderr } = await runInit(dir, RELAXED);
    const shown = inOneLine(stderr);
    expect(shown).toContain('"vitest run[60000 blanks]&& ./other.sh"');
    expect(shown).toContain(`"${'x'.repeat(500)}" and 200 MORE CHARACTERS, read them in the file`);
    expect(stderr.length).toBeLessThan(5000);
  });
});

interface Hooks {
  PreToolUse: { hooks: { args?: string[]; command: string }[] }[];
}

describe('settings that do not run guard-bash', () => {
  const change = (dir: string, by: (settings: { hooks: Hooks; disableAllHooks?: boolean }) => void): void => {
    edit(dir, SETTINGS, (text) => {
      const settings = JSON.parse(text) as { hooks: Hooks };
      by(settings);
      return JSON.stringify(settings, null, 2);
    });
  };
  const isGuard = (group: Hooks['PreToolUse'][number]): boolean =>
    JSON.stringify(group).includes('guard-bash.mjs');

  it.each([
    [
      'lack it',
      (hooks: Hooks) => {
        hooks.PreToolUse = hooks.PreToolUse.filter((group) => !isGuard(group));
      },
    ],
    [
      'have it for another tool',
      (hooks: Hooks) => {
        hooks.PreToolUse = hooks.PreToolUse.map((group) =>
          isGuard(group) ? { ...group, matcher: 'Nothing' } : group,
        );
      },
    ],
  ])('get no rule when they %s', async (_why, by) => {
    const dir = await initialised(['--yes']);
    change(dir, ({ hooks }) => {
      by(hooks);
    });
    const result = await runInit(dir, RELAXED);
    expect(result.code).not.toBe(0);
    expect(inOneLine(result.stderr)).toContain('does not run guard-bash as the kit registers it');
    expect(allowed(dir)).toBeUndefined();
  });

  it('get no rule while disableAllHooks is on, not from update after a yes either', async () => {
    const dir = await initialised(['--yes']);
    change(dir, (settings) => {
      settings.disableAllHooks = true;
    });
    expect((await runInit(dir, RELAXED)).code).not.toBe(0);
    choose(dir, 'relaxed', { checkCommands: ['npm run test'] });
    const updated = await runUpdate(dir, [], { interactive: true, answers: [true, 'yes'] });
    expect(updated.code).not.toBe(0);
    expect(allowed(dir)).toBeUndefined();
  });
});

describe('the folders besides the project', () => {
  it.each([
    '/',
    '../other',
    'packages/../../other',
    String.raw`packages\..\..\other`,
    '~/other',
    '$HOME/other',
    '$(pwd)/..',
    'C:/other',
    'node_modules/x',
    'packages/api/NODE_MODULES/x',
    'packages/node_modules./x',
    'packages/node_modules',
  ])('stop update, init and modules when one is %s', async (folder) => {
    const dir = await initialised(RELAXED);
    choose(dir, 'relaxed', { checkCommands: ['npm run test'], checkFolders: ['packages/api', folder] });
    const results = [
      await runUpdate(dir, ['--yes']),
      await runInit(dir, RELAXED),
      await runModules(dir, ['disable', 'knowledge', '--yes']),
    ];
    for (const { code, stderr } of results) {
      expect(code).not.toBe(0);
      expect(stderr).toContain('options.safety.checkFolders[1]');
    }
    expect(allowed(dir)).toEqual(RULES);
  });

  it.each(['packages/*', 'packages/ap?', 'packages/[ab]pi'])('are no patterns such as %s', async (folder) => {
    const dir = await initialised(RELAXED);
    choose(dir, 'relaxed', { checkCommands: ['npm run test'], checkFolders: [folder] });
    for (const { code, stderr } of [await runUpdate(dir, ['--yes']), await runInit(dir, RELAXED)]) {
      expect(code).not.toBe(0);
      expect(inOneLine(stderr)).toContain(`"${folder}", a pattern, and only the path of one folder counts`);
    }
    expect(allowed(dir)).toEqual(RULES);
  });

  it('are named on every run, also when no command is new', async () => {
    const dir = await initialised(RELAXED);
    choose(dir, 'relaxed', { checkCommands: CHECKS, checkFolders: ['packages/api', 'node_modules2/x..y'] });
    for (const { code, stderr } of [await runUpdate(dir, ['--yes']), await runInit(dir, ['--yes'])]) {
      expect(code, stderr).toBe(0);
      expect(inOneLine(stderr)).toContain('without asking in "packages/api", "node_modules2/x..y" too');
    }
  });
});

describe('a shell that belongs to a coding agent', () => {
  it('gets no rule from init, by the flag or on a terminal', async () => {
    stubEnv('CLAUDECODE', '1');
    const dir = project({ test: 'vitest run' });
    const terminal = { interactive: true, answers: ['no', true, true] };
    const results = [
      await runInit(dir, RELAXED),
      await runInit(dir, ['--preset', 'small', '--permissions', 'relaxed'], terminal),
    ];
    for (const { code, stderr, asked } of results) {
      expect(code).not.toBe(0);
      expect(inOneLine(stderr)).toContain('this shell belongs to a coding agent; nothing was changed');
      expect(inOneLine(stderr)).toContain('setup --permissions relaxed in your own terminal');
      expect(asked.filter((question) => question.startsWith('Let Claude run'))).toEqual([]);
      expect(() => read(dir, SETTINGS)).toThrow();
    }
  });

  it('gets no rule from update on a terminal, and keeps those a person allowed', async () => {
    const dir = await initialised(['--yes']);
    const agreed = await initialised(RELAXED);
    choose(dir, 'relaxed', { checkCommands: ['npm run test'] });
    stubEnv('CLAUDECODE', '1');
    const { code, stderr } = await runUpdate(dir, [], { interactive: true, answers: [true, 'yes'] });
    expect(code).not.toBe(0);
    expect(inOneLine(stderr)).toContain('update in your own terminal');
    expect(allowed(dir)).toBeUndefined();
    expect((await runUpdate(agreed, ['--yes'])).code).toBe(0);
    expect(allowed(agreed)).toEqual(RULES);
  });
});
