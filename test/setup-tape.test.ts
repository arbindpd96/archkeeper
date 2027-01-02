import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { fixtureCopy, REPO_ROOT } from './helpers.js';
import { runInit } from './init-helpers.js';
import { ON_SCREEN, rowLimit, SCREEN, typedAndSlept } from './tape-player.js';

// A question stands under an empty line, and the keys it takes and the cursor's line stand below its answers.
const LINES_AROUND = 4;

it('setup.tape waits for each question and the end, and a question fits the frame with its plan', async () => {
  const tape = readFileSync(path.join(REPO_ROOT, 'docs/media/tapes/setup.tape'), 'utf8');
  const waits = [...tape.matchAll(/^Wait\+Screen \/(.+)\/$/gmu)].map(([, text]) => text ?? '');
  const shown: string[] = [];
  const ran = await runInit(fixtureCopy('ts-app').dir, [], {
    ...ON_SCREEN,
    brand: BRAND,
    columns: SCREEN.columns,
    answers: ['medium', true],
    whileAsking: () => shown.push(''),
    onOutput: (text) => shown.push(text),
  });
  const asked = shown.lastIndexOf('');
  const plan = shown.slice(shown.indexOf('') + 1, asked).join('');
  const answers = ['Yes', 'No', 'Show every file'];

  expect([ran.code, ran.asked.length, waits.length]).toEqual([0, 2, 3]);
  expect(ran.asked[0]?.split(' | ').at(-1)).toContain(waits[0]);
  expect(answers.at(-1)).toBe(waits[1]);
  expect(ran.stdout.trimEnd().split('\n').at(-1)).toContain(waits[2]);
  const rows = plan.trimEnd().split('\n').length + LINES_AROUND + answers.length;
  expect(rows, plan).toBeLessThanOrEqual(rowLimit('setup'));
  expect(typedAndSlept('setup')).toBeLessThanOrEqual(18);
});
