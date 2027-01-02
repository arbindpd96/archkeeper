import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import type { Payload } from '../src/hooks/runtime/io.js';
import { turn } from '../src/hooks/runtime/turn/turn.js';
import { tempDir } from './helpers.js';
import { KIT, runCommand } from './init-helpers.js';
import {
  MAX_TYPED_AND_SLEPT,
  type Played,
  type Player,
  playTape,
  PROMPT,
  ranOf,
  rowLimit,
  rowsOf,
  SCREEN,
  typedAndSlept,
} from './tape-player.js';
import { read } from './update-helpers.js';

const HOOK = 'turn-checks.mjs';
const SAYS = 'made-up/says-tests-pass.json';

// Wraps a line as `fold -s` does: after the last space that fits.
function folded(line: string, width: number): string[] {
  if (line.length <= width) return [line];
  const space = line.lastIndexOf(' ', width - 1);
  const at = space === -1 ? width : space + 1;
  return [line.slice(0, at), ...folded(line.slice(at), width)];
}

const silentSetup: Player = async (dir, [command], setup) => {
  const { code } = await runCommand('setup', dir, ['--yes'], { ...setup, interactive: false });
  return ranOf(command, [], { code });
};

// The renderer starts the built hook; here its answer is printed as that prints it.
const hookAnswers: Player = (dir, [command, file = '', , width]) => {
  const payload = JSON.parse(read(dir, file)) as Payload;
  const answer = turn.answer({ payload }, { projectDir: dir, home: tempDir() });
  const said = answer.kind === 'done' && answer.output !== undefined ? [JSON.stringify(answer.output)] : [];
  return ranOf(command, width === undefined ? said : said.flatMap((line) => folded(line, Number(width))));
};

let playing: Promise<Played> | undefined;

// The tape plays once, in whichever test asks first; each check reads what that run printed.
function played(): Promise<Played> {
  playing ??= playTape(
    'proof',
    [
      [/^npx \S+ setup --yes > \/dev\/null$/u, silentSetup],
      [/^# .+$/u, (_dir, [command]) => ranOf(command)],
      [/^hook=(\S+)$/u, (_dir, [command]) => ranOf(command)],
      [/^cat (\S+)$/u, (dir, [command, file = '']) => ranOf(command, [read(dir, file).trimEnd()])],
      [/^node \$hook < (\S+)( \| fold -s -w (\d+))?$/u, hookAnswers],
      [/^echo$/u, (_dir, [command]) => ranOf(command)],
      [
        /^echo '([^']*)' >> (\S+)$/u,
        (dir, [command, text = '', file = '']) => {
          appendFileSync(path.join(dir, file), `${text}\n`);
          return ranOf(command);
        },
      ],
    ],
    { git: 'real' },
  );
  return playing;
}

describe('proof.tape shows what the hook at the end of a turn answers, within its frame', () => {
  it('sends the false claim back once, and says nothing after the tests ran again', async () => {
    const { runs } = await played();
    const hooks = runs.filter(({ command }) => command.startsWith('node $hook'));
    const said = hooks.map(({ lines }) => lines.join(''));
    expect(runs.map(({ code }) => code)).toEqual(runs.map(() => 0));
    expect(hooks.map(({ command }) => command.includes(SAYS))).toEqual([false, true, false, true]);
    expect([said[0], said[2], said[3]]).toEqual(['', '', '']);
    expect(said[1]).toContain('"decision":"block"');
    expect(said[1]).toContain(
      'you wrote that the tests pass, but no test run has passed since the last change',
    );
  });

  it('ends the answer, which has no line break, before the next prompt', async () => {
    const commands = (await played()).runs.map(({ command }) => command);
    expect(commands[commands.findIndex((command) => command.includes('| fold')) + 1]).toBe('echo');
  });

  it('starts the hook that setup writes', async () => {
    const { runs } = await played();
    expect(runs.map(({ command }) => command)).toContain(`hook=${BRAND.hookDir}/${HOOK}`);
    const { hooks } = KIT.modules.get('turn')?.manifest ?? {};
    expect(hooks?.map(({ script }) => path.basename(script))).toEqual([HOOK, HOOK, HOOK]);
  });

  it('waits each time for one line its command prints, and holds its rows to the frame', async () => {
    const { screens, waits, typed } = await played();
    expect(waits).toHaveLength(2);
    for (const { pattern, after } of waits) {
      const matches = (line: string): boolean => new RegExp(pattern, 'u').test(line);
      expect(after.flatMap(({ lines }) => lines).filter(matches), pattern).toHaveLength(1);
      expect(typed.filter(matches), pattern).toEqual([]);
    }
    for (const screen of screens) {
      const shown = screen.map((row) => row.text).join('\n');
      expect(rowsOf(screen), shown).toBeLessThanOrEqual(rowLimit('proof'));
    }
    expect(typed.filter((line) => `${PROMPT}${line}`.length > SCREEN.columns)).toEqual([]);
  });

  it('types and sleeps for at most 18 s, so the GIF stays within the 20 s cap', () => {
    expect(typedAndSlept('proof')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
