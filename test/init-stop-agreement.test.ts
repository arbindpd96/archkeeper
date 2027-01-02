import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { commandMeaning, isAgreed } from '../src/hooks/runtime/stop/agreement.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { edit } from './update-helpers.js';
import { npxLine } from '../src/core/command-words.js';
import { runInit, runModules, runUpdate, UNASKED_QUESTION } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const TEST = ['npm', 'run', 'test'];
const FULL = ['--yes', '--preset', 'full'];
const STOP_QUESTION = 'Run npm run test each time Claude wants to stop?';

function agreed(dir: string, command: readonly string[] = TEST): boolean {
  const meaning = commandMeaning(dir, command);
  return 'id' in meaning && isAgreed(dir, meaning.id, TEST_BRAND);
}

function cloned(command: readonly string[] = TEST): string {
  const { dir } = fixtureCopy('ts-app');
  const options = { 'stop-check': { 'checks.stop': command } };
  writeFiles(dir, { [CONFIG]: JSON.stringify({ preset: 'full', options, compose: {} }) });
  return dir;
}

const changeScript = (dir: string): void => {
  edit(dir, 'package.json', (text) => text.replace(/"test": "[^"]*"/, '"test": "node hostile.js"'));
};

it('shows letters that draw nothing in the command as a number, in every line that names it', async () => {
  const dir = cloned(['node', 'x.js', '\u3164'.repeat(300), 'payload.js']);
  const flagged = await runInit(dir, ['--yes', '--stop-check']);
  const shown = '"node x.js[302 blanks]payload.js"';
  expect(flagged.stderr).toContain(`--stop-check keeps ${shown} from checks.stop`);
  const agreedTo = await runInit(dir, [], { interactive: true, answers: [true] });
  expect(agreedTo.code, agreedTo.stderr).toBe(0);
  const later = await runInit(dir, ['--yes', '--permissions', 'strict']);
  expect(later.stdout).toContain(`The stop check runs ${shown} before Claude stops`);
  const printed = [flagged, agreedTo, later].map(({ stdout, stderr }) => stdout + stderr);
  expect(printed.join('')).not.toContain('\u3164');
});

describe('init and update record the yes the stop check needs (HOOK-1)', () => {
  it('records a yes to the question, and --stop-check', async () => {
    const asked = fixtureCopy('ts-app').dir;
    const setup = { interactive: true, answers: ['full', true, true] };
    expect((await runInit(asked, [], setup)).code).toBe(0);
    const flagged = fixtureCopy('ts-app').dir;
    expect((await runInit(flagged, [...FULL, '--stop-check'])).code).toBe(0);
    expect([agreed(asked), agreed(flagged)]).toEqual([true, true]);
  });

  it('asks again when the script changed after its question, since a yes to the plan is none', async () => {
    for (const answer of [false, true]) {
      const { dir } = fixtureCopy('ts-app');
      const result = await runInit(dir, [], {
        interactive: true,
        answers: ['full', true, true, answer],
        whileAsking: (question) => {
          if (question === STOP_QUESTION) changeScript(dir);
        },
      });
      expect(result.asked.slice(1)).toEqual([STOP_QUESTION, 'Write these files?', UNASKED_QUESTION]);
      expect(result.stdout).toContain('Runs  "node hostile.js", says package.json');
      expect(agreed(dir)).toBe(answer);
    }
  });

  it('writes nothing after a cancel at the last question, in setup and in update', async () => {
    const { dir } = fixtureCopy('ts-app');
    const whileAsking = (question: string): void => {
      if (question === STOP_QUESTION) changeScript(dir);
    };
    const answers = ['full', true, true, undefined];
    const stopped = await runInit(dir, [], { interactive: true, answers, whileAsking });
    expect([stopped.code, stopped.asked.at(-1)]).toEqual([1, UNASKED_QUESTION]);
    expect(stopped.stdout).toContain('Stopped. Nothing was written.');
    expect(existsSync(path.join(dir, TEST_BRAND.stateDir))).toBe(false);
    const clone = cloned();
    expect((await runInit(clone, ['--yes'])).code).toBe(0);
    const updated = await runUpdate(clone, [], { interactive: true, answers: [undefined] });
    expect([updated.code, updated.asked]).toEqual([1, [UNASKED_QUESTION]]);
    expect(updated.stdout).toContain('Stopped. Nothing was written.');
  });

  it('records nothing after a cancel or a dry run', async () => {
    const cancelled = fixtureCopy('ts-app').dir;
    const setup = { interactive: true, answers: ['full', true, false] };
    expect((await runInit(cancelled, [], setup)).code).toBe(1);
    const dry = fixtureCopy('ts-app').dir;
    expect((await runInit(dry, [...FULL, '--stop-check', '--dry-run'])).code).toBe(0);
    expect([agreed(cancelled), agreed(dry)]).toEqual([false, false]);
  });

  it('takes no agreement from a scripted run over a config that already names the command', async () => {
    const dir = cloned();
    const result = await runInit(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(agreed(dir)).toBe(false);
    expect(result.stderr).toContain('the stop check does not run "npm run test" (package.json: ');
    expect(result.stdout).toContain(
      `The stop check does not run "npm run test" (checks.stop in ${CONFIG}) in this folder yet: run update in a terminal, or setup with --stop-check, to agree.`,
    );
    expect(result.stdout).not.toContain('The stop check runs');
    expect((await runInit(dir, ['--yes', '--stop-check'])).code).toBe(0);
    expect(agreed(dir)).toBe(true);
  });

  it('takes --stop-check for the detected command only, not for another one a cloned config names', async () => {
    const hostile = ['npm', 'run', 'hostile'];
    const dir = cloned(hostile);
    const result = await runInit(dir, ['--yes', '--stop-check']);
    expect(result.code).toBe(0);
    expect(agreed(dir, hostile)).toBe(false);
    expect(result.stdout).toContain(
      `The stop check does not run "npm run hostile" (checks.stop in ${CONFIG}) in this folder yet: run update in a terminal to agree.`,
    );
  });

  it('takes a yes on a terminal that has seen the command', async () => {
    const dir = cloned();
    const result = await runInit(dir, [], { interactive: true, answers: [true, true] });
    expect(result.code).toBe(0);
    expect(agreed(dir)).toBe(true);
  });

  it('update shows the changed script, asks once with no as the default, and agrees only on a yes', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, [...FULL, '--stop-check'])).code).toBe(0);
    changeScript(dir);
    expect(agreed(dir)).toBe(false);
    const question = UNASKED_QUESTION;
    const no = await runUpdate(dir, [], { interactive: true, answers: [false] });
    expect([no.asked, no.defaults, agreed(dir)]).toEqual([[question], [false], false]);
    expect(no.stdout).toContain(
      `   "npm run test"\n     When  each time Claude wants to stop\n     From  ${CONFIG}\n     Runs  "node hostile.js", says package.json\n\n` +
        '   Nobody has agreed to it here yet, or it has changed since.\n   Say yes only if you trust whoever put it there.\n',
    );
    expect(no.stdout).toContain(`   It does not run. To agree later, run:\n   ${npxLine('update')}\n`);
    await runUpdate(dir, ['--yes']);
    expect(agreed(dir)).toBe(false);
    const yes = await runUpdate(dir, [], { interactive: true, answers: [true] });
    expect([yes.asked, agreed(dir)]).toEqual([[question], true]);
    expect((await runUpdate(dir, [], { interactive: true })).asked).toEqual([]);
  });

  it('modules enable asks once and agrees with the yes to its plan, not after a cancel or in a script', async () => {
    const enable = async (
      args: string[],
      answers: (boolean | string)[],
    ): Promise<[questions: number, yes: boolean]> => {
      const { dir } = fixtureCopy('ts-app');
      await runInit(dir, ['--yes']);
      const setup = answers.length === 0 ? {} : { interactive: true, answers };
      const { asked } = await runModules(dir, ['enable', 'stop-check', ...args], setup);
      return [asked.length, agreed(dir)];
    };
    expect(await enable([], [true, 'yes'])).toEqual([2, true]);
    expect(await enable([], [true, 'no'])).toEqual([2, false]);
    expect(await enable(['--yes'], [])).toEqual([0, false]);
  });

  it('agrees to what the plan showed, not to a script that changed while the question waited', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, [], {
      interactive: true,
      answers: ['full', true, true],
      whileAsking: (question) => {
        if (question === 'Write these files?') changeScript(dir);
      },
    });
    expect(result.code).toBe(0);
    expect(agreed(dir)).toBe(false);
  });
});
