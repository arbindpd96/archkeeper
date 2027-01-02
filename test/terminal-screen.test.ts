import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { TerminalScreen } from './e2e/terminal-screen.js';
import { bridge, commandLine, type Plan, play } from './e2e/windows-terminal.js';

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
  ])('%s', (_name, outputs, expected) => {
    expect(shown(...outputs)).toBe(expected);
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
const played = (script: string, steps: Plan['steps'], quietMs?: number) =>
  play(spawn(process.execPath, ['-e', script]), { steps, slow: false }, quietMs);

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
