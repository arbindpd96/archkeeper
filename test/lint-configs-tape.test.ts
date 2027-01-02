import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { npxLine } from '../src/core/command-words.js';
import { runInit } from './init-helpers.js';
import {
  MAX_TYPED_AND_SLEPT,
  playTape,
  type Player,
  PROMPT,
  ranOf,
  rowLimit,
  rowsOf,
  SCREEN,
  typedAndSlept,
} from './tape-player.js';
import { read } from './update-helpers.js';

const SETUP = npxLine('setup').replace('npx', 'npx --yes');
const DRY_RUN = new RegExp(`^${SETUP} --dry-run --verbose \\| grep -A (\\d+) '([^']+)'$`, 'u');

const dryRunGrep: Player = async (dir, [command, after = '', text = ''], setup) => {
  const lines = (await runInit(dir, ['--dry-run', '--verbose'], setup)).stdout.split('\n');
  const first = lines.findIndex((line) => line.includes(text));
  return ranOf(command, lines.slice(first, first + 1 + Number(after)));
};

const remove: Player = (dir, [command, file = '']) => {
  rmSync(path.join(dir, file));
  return ranOf(command);
};

const head: Player = (dir, [command, count = '', file = '']) =>
  ranOf(command, read(dir, file).split('\n').slice(0, Number(count)));

describe('lint-configs.tape', () => {
  it('shows the diff, then the created config, each screen within its frame', async () => {
    const { dir, screens, runs, typed, waits } = await playTape('lint-configs', [
      [DRY_RUN, dryRunGrep],
      [/^rm (\S+)$/u, remove],
      [/^head -(\d+) (\S+)$/u, head],
    ]);
    expect(runs.map(({ code }) => code)).toEqual(runs.map(() => 0));
    expect(screens).toHaveLength(3);
    for (const screen of screens) {
      const shown = screen.map(({ text }) => text).join('\n');
      expect(rowsOf(screen), shown).toBeLessThanOrEqual(rowLimit('lint-configs'));
    }
    for (const { pattern, after } of waits) {
      const shown = after.flatMap(({ lines }) => lines).filter((line) => new RegExp(pattern, 'u').test(line));
      expect(shown, pattern).toHaveLength(1);
      expect(shown[0]?.length).toBeLessThanOrEqual(SCREEN.columns);
    }
    for (const line of typed) expect(`${PROMPT}${line}`.length).toBeLessThanOrEqual(SCREEN.columns);
    expect(existsSync(path.join(dir, 'eslint.config.mjs'))).toBe(true);
    expect(typedAndSlept('lint-configs')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
