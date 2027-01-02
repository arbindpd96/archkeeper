import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { REPO_ROOT } from './helpers.js';
import { MAX_TYPED_AND_SLEPT, typedAndSlept } from './tape-player.js';

const TAPES = path.join(REPO_ROOT, 'docs/media/tapes');
// The hero's GIF may take 30 s in place of 20 s.
const HERO_TYPED_AND_SLEPT = 28;

const tapes = readdirSync(TAPES)
  .filter((file) => /^[^_].*\.tape$/u.test(file))
  .map((file) => ({
    name: file.replace('.tape', ''),
    text: readFileSync(path.join(TAPES, file), 'utf8'),
  }));
const rendered = tapes.filter(({ text }) => !/^# live$/mu.test(text));

it.each(rendered)('$name.tape types and sleeps within the cap of its GIF', ({ name, text }) => {
  const most = /^# hero$/mu.test(text) ? HERO_TYPED_AND_SLEPT : MAX_TYPED_AND_SLEPT;
  expect(typedAndSlept(name)).toBeLessThanOrEqual(most);
});

const HIDES_A_QUESTION = /^Type.*\bnpx (?!--yes )(?:2>&1|[^|&;])*\|(?!\|)/mu;

it.each([
  ['Type "npx kit setup | grep a"', true],
  ['Type "clear && npx kit setup 2>&1 | tail -n 8"', true],
  ['Type@30ms "npx --yes kit setup | grep a"', false],
  ['Type "npx kit setup && cat a | head -2"', false],
])('a pipe would hide the question of npx in %s: %s', (line, hides) => {
  expect(HIDES_A_QUESTION.test(line)).toBe(hides);
});

it('no tape hides the question npx asks before a first download', () => {
  expect(tapes.filter(({ text }) => HIDES_A_QUESTION.test(text)).map(({ name }) => name)).toEqual([]);
});
