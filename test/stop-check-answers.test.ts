import { existsSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { commandMeaning, isAgreed } from '../src/hooks/runtime/stop/agreement.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { runInit, unfolded } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const COMMAND = ['npm', 'run', 'test'];
const STOPS_QUESTION = 'Run npm run test each time Claude wants to stop?';
const PLAN_QUESTION = 'Write these files?';
const TRUST = 'It runs without asking, with any code in this project. Say yes only if you trust it.';
const BLOCK = 'This would run here without asking you: "npm run test" When each time Claude wants to stop';
const SCRIPT = 'Runs  "vitest run", says package.json';
const FLAGGED = ['--preset', 'full', '--stop-check'];

function isAgreedTo(dir: string): boolean {
  const meaning = commandMeaning(dir, COMMAND);
  return 'id' in meaning && isAgreed(dir, meaning.id, TEST_BRAND);
}

describe('guided setup that is told to run the tests', () => {
  it.each([true, false])(
    'asks about them before the plan, once, and records only a yes: %j',
    async (answer) => {
      const { dir } = fixtureCopy('ts-app');
      const setup = { interactive: true, answers: ['', 'tests', answer, true] };
      const { code, asked, stdout, stderr } = await runInit(dir, ['--guided'], setup);
      expect([code, asked.slice(2)]).toEqual([0, [STOPS_QUESTION, PLAN_QUESTION]]);
      expect(stdout).toContain(SCRIPT);
      expect(unfolded(stdout)).toContain(TRUST);
      expect(stderr).not.toContain('will run');
      expect(isAgreedTo(dir)).toBe(answer);
    },
  );

  it('writes nothing when any of its questions is cancelled', async () => {
    const answers = ['', 'tests', true, true, true];
    for (const [at] of answers.entries()) {
      const { dir } = fixtureCopy('ts-app');
      writeFiles(dir, { 'GEMINI.md': '# Mine\n' });
      const before = projectText(dir);
      const cancelled = [...answers.slice(0, at), undefined];
      const { code, asked, stderr } = await runInit(dir, ['--guided'], {
        interactive: true,
        answers: cancelled,
      });
      expect([code, asked.length]).toEqual([1, at + 1]);
      expect(stderr).not.toContain('will run');
      expect(projectText(dir)).toBe(before);
      expect(existsSync(path.join(dir, TEST_BRAND.stateDir))).toBe(false);
    }
  });
});

describe('what --stop-check says it agrees to', () => {
  it('is the block of the question for a person, and the warning as it was for a pipe', async () => {
    const [person, pipe] = [fixtureCopy('ts-app').dir, fixtureCopy('ts-app').dir];
    const shown = await runInit(person, FLAGGED, { interactive: true, answers: [true] });
    expect([shown.code, shown.asked]).toEqual([0, [PLAN_QUESTION]]);
    expect(unfolded(shown.stdout)).toContain(BLOCK);
    expect(shown.stdout).toContain(SCRIPT);
    expect(shown.stderr).not.toContain('the stop check will run');
    const piped = await runInit(pipe, ['--yes', ...FLAGGED]);
    expect(piped.stderr).toContain('the stop check will run "npm run test" (package.json: "vitest run")');
    expect(piped.stdout).not.toContain('This would run here');
    expect([isAgreedTo(person), isAgreedTo(pipe)]).toEqual([true, true]);
  });

  it('comes also where nothing is left to write', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', ...FLAGGED])).code).toBe(0);
    unlinkSync(path.join(dir, TEST_BRAND.stateDir, 'local/stop-agreed'));
    const again = await runInit(dir, ['--stop-check'], { interactive: true });
    expect([again.code, again.asked]).toEqual([0, []]);
    expect(unfolded(again.stdout)).toContain(BLOCK);
    expect(isAgreedTo(dir)).toBe(true);
  });
});
