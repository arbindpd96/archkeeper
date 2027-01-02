import { describe, expect, it, vi } from 'vitest';
import type { Prompter } from '../src/cli/prompts.js';
import { BRAND } from '../src/core/brand.js';
import { checkScreen, seenIn, type Step, type Wanted, wantedScreen } from './e2e/terminal-run.js';
import { fixtureCopy, git } from './helpers.js';
import { runCommand } from './init-helpers.js';
import { colourTheme } from './look-helpers.js';
import { asked, pause } from './question-helpers.js';

const ESC = '\u001b';
const WINDOW = { columns: 100, rows: 50, depth: 8 };
const BEFORE = 'my own line';

const crlf = (text: string): string => text.replaceAll('\n', '\r\n');
const seen = (raw: string) => seenIn({ code: 0, stalled: false, endless: false, unanswered: [], raw });

function project(): string {
  const { dir } = fixtureCopy('ts-app');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Start');
  return dir;
}

/** What a run printed, and the same of its last question alone: while that was open, and with its answer. */
interface Played {
  readonly raw: string;
  readonly open: string;
  readonly closed: string;
}

/** Runs the kit with its real questions, whose keys come from the steps, in place of a real terminal. */
async function played(command: string | undefined, { steps }: Wanted): Promise<Played> {
  const left: Step[] = [...steps];
  let [raw, open, closed] = ['', '', ''];
  const select: Prompter['select'] = async (message, choices, initial) => {
    const window = asked({ ...WINDOW, theme: colourTheme(WINDOW.columns) });
    const answer = window.ask.select(message, choices, initial);
    let keys = '';
    while (keys !== '\r') {
      const [text, next] = left.shift() ?? ['no step is left', '\r'];
      await vi.waitUntil(() => seen(crlf(window.written())).text.includes(text), { interval: 5 });
      await pause();
      open = crlf(window.written());
      keys = next;
      window.press(keys);
    }
    const given = await answer;
    closed = crlf(window.written());
    raw += closed;
    return given;
  };
  const print = (text: string): void => {
    raw += crlf(text);
  };
  const none = (): never => {
    throw new Error('No run here asks this way.');
  };
  await runCommand(command, project(), [], {
    ...{ interactive: true, env: { TERM: 'xterm-256color' }, terminal: WINDOW, git: 'real', brand: BRAND },
    ...{ prompter: { select, confirm: none, text: none }, onOutput: print, onWarning: print },
  });
  return { raw, open, closed };
}

/** The same screen drawn in another way, which a person cannot tell from the first. */
const SAME: Readonly<Record<string, (run: Played) => string>> = {
  'as it is': ({ raw }) => raw,
  'with a sign that is wiped again': ({ raw, closed }) => raw.replace(closed, `${closed}x\r${ESC}[K`),
};

/** What a person would call broken. */
const BROKEN: Readonly<Record<string, (run: Played) => string>> = {
  'an arch with a hole': ({ raw }) => raw.replace('█', ' '),
  'a stone moved by one': ({ raw }) => raw.replace('█', ' █'),
  'a question mark for every sign': ({ raw }) => raw.replace(/[^\0-\u007f]/gu, '?'),
  'a lost sign in the question': ({ raw }) => raw.replace('◆', '\uFFFD'),
  'one line drawn over another': ({ raw }) => `${raw}${ESC}[3A${ESC}[6CXX\r\n\r\n\r\n`,
  'the last line missing': ({ raw }) => raw.trimEnd().slice(0, raw.trimEnd().lastIndexOf('\r\n')),
  'a question left standing twice': ({ raw, open, closed }) => raw.replace(closed, open + closed),
  'old answers left over': ({ raw, open, closed }) => raw.replace(closed, `${open}\r\n${ESC}[?25h`),
  'another answer than the one picked': ({ raw, closed }) =>
    raw.replace(closed, `${closed}${ESC}[2A\r${ESC}[K│  Something else\r\n\r\n`),
  'a question below the last page': ({ raw, closed }) => raw.replace(closed, '') + closed,
  'lost empty lines': ({ raw }) => raw.replace(/\r\n(?:\s*\r\n)+/gu, '\r\n'),
  'an empty line too many': ({ raw }) => raw.trimEnd().replace(/\r\n(?=[^\r\n]*$)/u, '\r\n\r\n'),
  'a hidden cursor': ({ raw }) => `${raw}${ESC}[?25l`,
  'a colour that stays on': ({ raw }) => `${raw}${ESC}[31m`,
  'the mouse taken and not given back': ({ raw }) => `${raw}${ESC}[?1000h`,
  'a screen of its own, gone at the end': ({ raw }) => `${ESC}[?1049h${raw}${ESC}[?1049l`,
  'a tab for spaces': ({ raw }) => raw.replace(/\r\n {3}(?=\S)/u, '\r\n\t'),
};

describe('the look at the last screen', () => {
  it.each([
    ['setup', ['medium', 'yes']],
    [undefined, ['look']],
  ] as const)('knows a whole screen from a broken one: %s', async (command, picks) => {
    const wanted = await wantedScreen(project(), command, picks, WINDOW);
    const run = await played(command, wanted);
    const isGood = (raw: string, before = {}): boolean => {
      try {
        checkScreen({ ...seen(raw), ...before }, wanted);
        return true;
      } catch {
        return false;
      }
    };

    checkScreen(seen(run.raw), wanted);
    const red = Object.entries(SAME).filter(([, draw]) => !isGood(draw(run)));
    expect(red.map(([name]) => name)).toEqual([]);
    const unchanged = Object.entries(BROKEN).filter(([, draw]) => draw(run) === run.raw);
    expect(unchanged.map(([name]) => name)).toEqual([]);
    const green = Object.entries(BROKEN).filter(([, draw]) => isGood(draw(run)));
    expect(green.map(([name]) => name)).toEqual([]);

    const before = { before: BEFORE };
    expect(isGood(`${BEFORE}\r\n${run.raw}`, before)).toBe(true);
    expect(isGood(`${BEFORE}\r\n${ESC}[2J${ESC}[H${run.raw}`, before)).toBe(false);
  });

  it('takes the keys from the answers themselves, up and down', async () => {
    const { steps } = await wantedScreen(project(), 'setup', ['small', 'no'], WINDOW);
    expect(steps).toEqual([
      ['Enter takes: medium', `${ESC}[A`],
      ['Enter takes: small', '\r'],
      ['Enter takes: Yes', `${ESC}[B`],
      ['Enter takes: No', '\r'],
    ]);
  });
});
