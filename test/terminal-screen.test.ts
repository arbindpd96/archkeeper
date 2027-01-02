import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { checkScreen, type Plan, seenIn, type Wanted } from './e2e/terminal-run.js';
import { TerminalScreen } from './e2e/terminal-screen.js';
import { bridge, commandLine, play } from './e2e/windows-terminal.js';

const ESC = '\u001b';

/** What stands on a small terminal after these outputs. */
function shown(...outputs: string[]): string {
  const screen = new TerminalScreen(10, 3);
  for (const output of outputs) screen.write(output);
  return screen.text();
}

describe('the screen of a terminal', () => {
  it.each([
    ['keeps what scrolled out of the window', ['a\r\nb\r\nc\r\nd'], 'a\nb\nc\nd'],
    ['wraps a full line once more comes', ['0123456789', 'ab'], '0123456789\nab'],
    ['does not wrap a line that is just full', ['0123456789\r\nab'], '0123456789\nab'],
    ['reads a move to the right as spaces', [`a${ESC}[3Cb`], 'a   b'],
    ['reads erased signs as spaces', [`abcdef${ESC}[1;2H${ESC}[3X`], 'a   ef'],
    ['draws over what stands there', [`abc\r\ndef${ESC}[1;2HX${ESC}[2;3HY`], 'aXc\ndeY'],
    ['erases below the cursor', [`one\r\ntwo\r\nsix${ESC}[2A\r${ESC}[J`, 'new'], 'new'],
    ['erases the rest of a line', [`abcdef${ESC}[3G${ESC}[K`], 'ab'],
    ['puts a line in and takes one out', [`a\r\nb${ESC}[1;1H${ESC}[Lnew${ESC}[2;1H${ESC}[M`], 'new\nb'],
    [
      'drops colours, titles and modes',
      [`${ESC}]0;node\u0007${ESC}[?25l${ESC}[38;2;1;2;3mok${ESC}[0m`],
      'ok',
    ],
    ['waits for the rest of a cut sequence', [`a${ESC}`, '[', '2', 'Cb'], 'a  b'],
    ['goes back to where it was', [`ab${ESC}7\r\ncd${ESC}8X`], 'abX\ncd'],
    ['forgets only what scrolled out', [`a\r\nb\r\nc\r\nd${ESC}[3J`], 'b\nc\nd'],
  ])('%s', (_name, outputs, expected) => {
    expect(shown(...outputs)).toBe(expected);
  });

  it.each([
    ['scrolls', `${ESC}[1S`],
    ['takes signs out', `${ESC}[2P`],
    ['puts signs in', `${ESC}[2@`],
    ['sets a region', `${ESC}[1;2r`],
    ['starts over', `${ESC}c`],
  ])('throws for a sequence it does not know: one that %s', (_name, output) => {
    expect(() => shown('abc', output)).toThrow('The screen does not know');
  });

  it('knows whether the cursor is shown', () => {
    const screen = new TerminalScreen(10, 3);
    const shownAfter = [`a${ESC}[?25l`, `b${ESC}[?25h`].map((output) => {
      screen.write(output);
      return screen.isCursorShown;
    });
    expect(shownAfter).toEqual([false, true]);
  });
});

describe('the look at the last screen', () => {
  const wanted: Wanted = {
    text: '  ████████\n  ██ ██ ██\n\n✓  Ready\n   Next: start',
    questions: ['Go on?'],
  };
  const good = '  ▀▀▀▀▀▀▀▀\r\n  ██ ██ ██\r\n◆  Go on?\r\n│  Yes\r\n└\r\n\r\n✓  Ready\r\n   Next: start\r\n';
  const look = (raw: string) => () => {
    checkScreen(seenIn({ code: 0, stalled: false, endless: false, unanswered: [], raw }), wanted);
  };

  it('takes a whole screen, also with half blocks where more colours draw them', () => {
    expect(look(good)).not.toThrow();
  });

  it.each([
    ['an arch with a hole', good.replace('██ ██ ██', '██    ██')],
    ['no arch', good.replace('  ██ ██ ██\r\n', '')],
    ['a question mark for every sign', good.replace(/[^\0-\u007f]/gu, '?')],
    ['a lost sign', good.replace('✓', '\uFFFD')],
    ['a lost sign in an answer', good.replace('│  Yes', '│  Y\uFFFDs')],
    ['one line drawn over another', `${good}${ESC}[8;1HNext`],
    ['a question drawn over', good.replace('Go on?', 'Go on?\b\bX')],
    ['a line twice', `${good}   Next: start\r\n`],
    ['a hidden cursor', `${good}${ESC}[?25l`],
  ])('turns red for %s', (_name, raw) => {
    expect(raw).not.toBe(good);
    expect(look(raw)).toThrow();
  });
});

/** A stand-in for the Windows bridge: it shows a question with moves for spaces, reads keys and ends with a code. */
const ASKS = `
  process.stdout.write('\\x1b[2J\\x1b[H\\x1b[38;2;1;2;3mEnter\\x1b[1Ctakes:\\x1b[1CYes\\x1b[0m');
  process.stdin.once('data', (keys) => {
    process.stdout.write('\\r\\ngot ' + JSON.stringify(String(keys)));
    process.stderr.write('exit:3\\r\\n');
    process.stdin.destroy();
  });
`;
/** Ends the stand-in as the bridge does. */
const EXIT = "process.stderr.write('exit:0\\r\\n'); process.stdin.destroy();";
const played = async (script: string, steps: Plan['steps'], quietMs?: number) =>
  seenIn(await play(spawn(process.execPath, ['-e', script]), { steps, slow: false }, quietMs));

describe('the driver for Windows', () => {
  it('types once the text stands on the screen, and reports as the Python driver does', async () => {
    const seen = await played(ASKS, [['Enter takes: Yes', '\r']]);
    expect(seen).toMatchObject({ code: 3, stalled: false, unanswered: [], colour: true });
    expect(seen.text).toBe('Enter takes: Yes\ngot "\\r"');
  });

  it('answers what Windows asks the terminal', async () => {
    const seen = await played(ASKS.replace('\\x1b[2J', '\\x1b[c'), []);
    expect(seen.text).toContain('\\u001b[?61;');
  });

  it('ends a program that went quiet, and names the step that never came', async () => {
    const script = "process.stdout.write('thinking'); setInterval(() => {}, 1000);";
    const seen = await played(script, [['never', '\r']], 300);
    expect(seen).toMatchObject({ code: null, stalled: true, unanswered: ['never'], text: 'thinking' });
  });

  it('ends a program that prints without end, and its process with it', async () => {
    const child = spawn(process.execPath, ['-e', "setInterval(() => process.stdout.write('.'), 20);"]);
    const seen = await play(child, { steps: [['never', '\r']], slow: false, limit: 0.5 });
    expect(seen).toMatchObject({ code: null, stalled: false, endless: true, unanswered: ['never'] });
    expect(child.signalCode ?? child.exitCode).not.toBeNull();
  });

  it('ends a program whose screen it cannot lay out, and says why', async () => {
    const script = "process.stdout.write('\\x1b[1S'); setInterval(() => {}, 1000);";
    await expect(played(script, [])).rejects.toThrow('The screen does not know');
  });

  it('answers a question of Windows that comes in two pieces', async () => {
    const script = `
      process.stdout.write('\\x1b[6');
      setTimeout(() => process.stdout.write('n'), 100);
      process.stdin.once('data', () => { ${EXIT} });
    `;
    expect(await played(script, [], 5000)).toMatchObject({ code: 0, stalled: false });
  });

  it('types for the same text twice only once it was gone in between', async () => {
    const script = `
      process.stdout.write('Enter: Yes');
      let isReady = false;
      process.stdin.on('data', () => {
        if (isReady) { process.stdout.write('\\r\\nin time'); ${EXIT} return; }
        process.stdout.write('\\r\\nworking');
        setTimeout(() => { isReady = true; process.stdout.write('\\x1b[2J\\x1b[H'); }, 100);
        setTimeout(() => process.stdout.write('Enter: Yes'), 200);
      });
    `;
    const again: Plan['steps'][number] = ['Enter: Yes', '\r'];
    const seen = await played(script, [again, again], 5000);
    expect(seen).toMatchObject({ code: 0, unanswered: [], text: 'Enter: Yes\nin time' });
  });

  it('fails with the words of PowerShell when the console does not open', async () => {
    await expect(played("process.stderr.write('Add-Type: no compiler')", [])).rejects.toThrow('no compiler');
  });

  it('hands the command line over whole, whatever is in it', () => {
    const line = commandLine(['C:\\my é\\node.exe', 'setup', 'say "hi"', 'C:\\end dir\\', '']);
    expect(line).toBe('"C:\\my é\\node.exe" setup "say \\"hi\\"" "C:\\end dir\\\\" ""');
    const [file, args] = bridge(line, { steps: [], slow: true, columns: 80 });
    expect(file).toBe('powershell.exe');
    const [encoded = '', ...rest] = args.slice(-4);
    expect(Buffer.from(encoded, 'base64').toString()).toBe(line);
    expect(rest).toEqual(['80', '50', 'slow']);
  });
});
