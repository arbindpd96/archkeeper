import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { runInit } from './init-helpers.js';
import {
  MAX_TYPED_AND_SLEPT,
  playTape,
  type Player,
  PROMPT,
  ranOf,
  rowsOf,
  SCREEN,
  typedAndSlept,
} from './tape-player.js';
import { read } from './update-helpers.js';

const INIT = new RegExp(
  `^${BRAND.binName} init (.+) \\| grep -A (\\d+) '([^']+)' \\| fold -s -w (\\d+)$`,
  'u',
);

function grepAfter(text: string, wanted: string, after: string): string[] {
  const lines = text.split('\n');
  const first = lines.findIndex((line) => line.includes(wanted));
  return first === -1 ? [] : lines.slice(first, first + 1 + Number(after));
}

/** Wraps a line as `fold -s` does: after the last space that fits. */
function folded(line: string, width: number): string[] {
  if (line.length <= width) return [line];
  const space = line.lastIndexOf(' ', width - 1);
  const at = space === -1 ? width : space + 1;
  return [line.slice(0, at), ...folded(line.slice(at), width)];
}

const initSteps: Player = async (dir, [command, args = '', after = '', wanted = '', width = ''], setup) => {
  const { stdout, stderr, code } = await runInit(dir, args.split(' '), setup);
  expect({ stderr, code }).toEqual({ stderr: '', code: 0 });
  return ranOf(
    command,
    grepAfter(stdout, wanted, after).flatMap((line) => folded(line, Number(width))),
  );
};

const grepFile: Player = (dir, [command, after = '', wanted = '', file = '']) =>
  ranOf(command, grepAfter(read(dir, file), wanted, after));

describe('team-settings.tape', () => {
  it('says what a teammate gets, then shows the entries, each screen within its frame', async () => {
    const { screens, waits, typed } = await playTape('team-settings', [
      [INIT, initSteps],
      [/^grep -A (\d+) (\S+) (\S+)$/u, grepFile],
    ]);
    const [steps = '', entries = ''] = screens.map((screen) => screen.map(({ text }) => text).join('\n'));
    const plugin = `${BRAND.pluginName}@${BRAND.marketplaceName}`;
    const said = steps.replace(/ ?\n/gu, ' ');
    expect(said).toContain('once a teammate has trusted this folder, Claude Code adds the marketplace');
    expect(said).toContain(`then claude plugin install ${plugin} --scope project`);
    expect(said).toContain('The second command installs the plugin');
    expect(entries).toContain(`"${plugin}": true`);
    for (const screen of screens) expect(rowsOf(screen)).toBeLessThanOrEqual(SCREEN.rows);
    for (const line of typed) expect(`${PROMPT}${line}`.length).toBeLessThanOrEqual(SCREEN.columns);
    expect(waits).toHaveLength(2);
    for (const { pattern, after } of waits) {
      const shown = after.flatMap(({ lines }) => lines).filter((line) => new RegExp(pattern, 'u').test(line));
      expect(shown, pattern).toHaveLength(1);
    }
    expect(typedAndSlept('team-settings')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
