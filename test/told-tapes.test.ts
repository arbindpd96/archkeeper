import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { catchUp } from '../src/hooks/runtime/duplicates/duplicates.js';
import { tempDir } from './helpers.js';
import { runCommand } from './init-helpers.js';
import {
  MAX_TYPED_AND_SLEPT,
  type Played,
  type Player,
  playTape,
  PROMPT,
  ranOf,
  rowsOf,
  SCREEN,
  typedAndSlept,
} from './tape-player.js';
import { read } from './update-helpers.js';

const NO_HURRY = 60_000;

const silentSetup: Player = async (dir, [command, args = ''], setup) => {
  const { code } = await runCommand('setup', dir, args.split(' '), { ...setup, interactive: false });
  return ranOf(command, [], { code });
};

const grepAfter: Player = (dir, [command, count, word = '', file = '']) => {
  const lines = read(dir, file).split('\n');
  const at = lines.findIndex((line) => line.includes(word));
  return ranOf(command, lines.slice(at, at + 1 + Number(count)));
};

const showFile: Player = (dir, [command, file = '']) => ranOf(command, read(dir, file).trimEnd().split('\n'));

const listFolder: Player = (dir, [command, folder = '']) =>
  ranOf(command, [readdirSync(path.join(dir, folder)).sort().join('  ')]);

const describedCrates: Player = (dir, [command]) =>
  ranOf(
    command,
    ['cart/Cargo.toml', 'mail/Cargo.toml'].flatMap((file) =>
      read(dir, file)
        .split('\n')
        .filter((line) => line.includes('description'))
        .map((line) => `${file}:${line}`),
    ),
  );

// The renderer starts the built hook. Its time counts from the start of the process, which is long ago here.
const startSession: Player = (dir, [command, event = '']) => {
  expect(JSON.parse(event)).toEqual({ hook_event_name: 'SessionStart' });
  expect(catchUp({ projectDir: dir, home: tempDir() }, NO_HURRY)).toEqual({ kind: 'done' });
  return ranOf(command);
};

const play = (tape: string): Promise<Played> =>
  playTape(
    tape,
    [
      [/^npx \S+ setup (--yes.*) > \/dev\/null$/u, silentSetup],
      [/^grep -A (\d+) '([^']+)' (\S+)$/u, grepAfter],
      [/^grep description \*\/Cargo\.toml$/u, describedCrates],
      [/^cat (\S+)$/u, showFile],
      [/^ls (\S+)$/u, listFolder],
      [new RegExp(`^echo '([^']+)' \\| node ${BRAND.hookDir}/duplicates\\.mjs$`, 'u'), startSession],
    ],
    { git: 'real' },
  );

function checkFrame(tape: string, { screens, waits, typed }: Played): void {
  for (const { pattern, after } of waits) {
    const matches = (line: string): boolean => new RegExp(pattern, 'u').test(line);
    expect(after.flatMap(({ lines }) => lines).filter(matches), pattern).toHaveLength(1);
    expect(typed.filter(matches), pattern).toEqual([]);
  }
  for (const screen of screens) {
    const shown = screen.map(({ text }) => text).join('\n');
    expect(rowsOf(screen), shown).toBeLessThanOrEqual(SCREEN.rows);
  }
  // With nothing to wait for, the recording would type on while the command still runs.
  expect(typed.filter((line) => line.endsWith('> /dev/null'))).toEqual([]);
  expect(typed.filter((line) => `${PROMPT}${line}`.length > SCREEN.columns)).toEqual([]);
  expect(typedAndSlept(tape)).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
}

describe('the tapes of what Claude is told', () => {
  it("commands.tape shows cargo's commands and each folder's own purpose", async () => {
    const played = await play('commands');
    const [, , commands, layout] = played.runs.map(({ lines }) => lines.join('\n'));
    expect(played.runs.map(({ code }) => code)).toEqual([0, 0, 0, 0]);
    for (const verb of ['build', 'test', 'clippy', 'fmt']) expect(commands).toContain(`cargo ${verb}`);
    expect(layout).toMatch(/`cart\/` +\| `Adds up what a customer buys`/u);
    expect(layout).toMatch(/`mail\/` +\| `Writes and sends the receipts`/u);
    checkFrame('commands', played);
  });

  it('code-list.tape shows the list that the hook writes when a session starts', async () => {
    const played = await play('code-list');
    const list = played.runs.at(-1)?.lines.join('\n');
    expect(played.runs.map(({ code }) => code)).toEqual([0, 0, 0, 0, 0]);
    expect(list).toMatch(/^greet src\/greet\.ts:1 .*greet\(name: string\)/mu);
    expect(list).toMatch(/^slugify src\/text\.ts:1 .*\(text: string\)/mu);
    checkFrame('code-list', played);
  });
});
