import { beforeEach, describe, expect, it } from 'vitest';
import { stubEnv, tempDir, writeFiles } from './helpers.js';
import { runInit, runUpdate } from './init-helpers.js';
import { allowed, choose, inOneLine, initialised, project, RELAXED, RULES } from './relaxed-helpers.js';
import { read, SETTINGS } from './update-helpers.js';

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
      expect(inOneLine(stderr)).toContain('init --permissions relaxed in your own terminal');
      expect(asked.filter((question) => question.startsWith('Let Claude run'))).toEqual([]);
      expect(() => read(dir, SETTINGS)).toThrow();
    }
  });

  it('gets no rule from update on a terminal, and keeps those a person allowed', async () => {
    const dir = await initialised(['--yes']);
    const agreed = await initialised(RELAXED);
    choose(dir, 'relaxed', { checkCommands: ['npm run test'] });
    stubEnv('CLAUDECODE', '1');
    const { code, stderr } = await runUpdate(dir, [], { interactive: true, answers: [true, true] });
    expect(code).not.toBe(0);
    expect(inOneLine(stderr)).toContain('update in your own terminal');
    expect(allowed(dir)).toBeUndefined();
    expect((await runUpdate(agreed, ['--yes'])).code).toBe(0);
    expect(allowed(agreed)).toEqual(RULES);
  });
});
