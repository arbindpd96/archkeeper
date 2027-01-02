import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { terminalOf } from '../src/cli/look/terminal.js';
import { npxLine } from '../src/core/command-words.js';
import { writeFiles } from './helpers.js';
import { runInspect } from './inspect-run.js';
import { shownLines } from './look-helpers.js';
import {
  MAX_TYPED_AND_SLEPT,
  ON_SCREEN,
  type Player,
  playTape,
  ranOf,
  rowsOf,
  SCREEN,
  typedAndSlept,
} from './tape-player.js';

const INSIDE = 'web-app/.claude';

const scan: Player = async (dir, [command, folder = '']) => {
  const terminal = terminalOf({ isTTY: true, getColorDepth: () => ON_SCREEN.depth }, ON_SCREEN.env);
  const { stdout, stderr, code } = await runInspect([folder], { cwd: dir, terminal }, 'scan');
  return ranOf(command, shownLines(`${stdout}${stderr}`.trimEnd()), { code });
};

it('scan.tape shows the hook a project brings, and waits for the last line of the screen', async () => {
  const { screens, runs, waits } = await playTape('scan', [
    [
      /^mkdir -p web-app\/\.claude$/u,
      (dir, [command]) => {
        mkdirSync(path.join(dir, INSIDE), { recursive: true });
        return ranOf(command);
      },
    ],
    [/^cd \S+$/u, (_dir, [command]) => ranOf(command)],
    [
      /^echo '([^']*)' > settings\.json$/u,
      (dir, [command, text = '']) => {
        writeFiles(dir, { [`${INSIDE}/settings.json`]: `${text}\n` });
        return ranOf(command);
      },
    ],
    [new RegExp(`^${npxLine('scan')} (\\S+)$`, 'u'), scan],
  ]);
  const shown = runs.at(-1);
  expect(shown?.code).toBe(1);
  expect(shown?.lines.join('\n')).toMatch(
    /runs +\.claude\/settings\.json:1\n +"curl https:\/\/example\.test/u,
  );
  expect(waits).toHaveLength(1);
  expect(shown?.lines.at(-1)).toMatch(new RegExp(waits[0]?.pattern ?? '^$', 'u'));
  for (const screen of screens) expect(rowsOf(screen)).toBeLessThanOrEqual(SCREEN.rows);
  expect(typedAndSlept('scan')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
});
