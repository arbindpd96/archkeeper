import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { fixtureCopy, REPO_ROOT } from './helpers.js';
import { runStart } from './init-helpers.js';
import { rowLimit, SCREEN, typedAndSlept } from './tape-player.js';

// Around the answers stand an empty line, the question, the end and the cursor's line.
const LINES_AROUND = 4;

it('start.tape waits for the last answer of the start screen, which fits its frame', async () => {
  const tape = readFileSync(path.join(REPO_ROOT, 'docs/media/tapes/start.tape'), 'utf8');
  const waits = [...tape.matchAll(/^Wait\+Screen \/(.+)\/$/gmu)].map(([, text]) => text);
  const ran = await runStart(fixtureCopy('ts-app').dir, [], {
    brand: BRAND,
    interactive: true,
    answers: [undefined],
    git: 'clean',
    columns: SCREEN.columns,
  });
  const [page = ''] = ran.stdout.split('Stopped.');
  const answers = (ran.asked[0] ?? '').split(' | ');

  expect(waits).toHaveLength(1);
  expect(answers.at(-1)).toContain(waits[0]);
  expect(page).not.toContain(waits[0]);
  const typedLine = 1;
  const rows = typedLine + page.trimEnd().split('\n').length + 1 + LINES_AROUND + answers.length;
  expect(rows, page).toBeLessThanOrEqual(rowLimit('start'));
  expect(typedAndSlept('start')).toBeLessThanOrEqual(18);
});
