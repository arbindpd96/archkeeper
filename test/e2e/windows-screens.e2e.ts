import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../helpers.js';
import { type InstalledKit, Runner } from './kit.js';
import { Project } from './project.js';
import { commandLine, type SeenOnWindows, type Step } from './windows-terminal.js';

/** Where the recordings go. Only the trial workflow sets it, so nothing here runs anywhere else. */
const FOLDER = process.env.KIT_SCREENS_TO;
const SUMMARY = process.env.GITHUB_STEP_SUMMARY;

interface Keys {
  readonly enter: string;
  readonly down: string;
}
const PLAIN_KEYS: Keys = { enter: '\r', down: '\u001b[B' };
// What Windows Terminal itself sends: key, scan code, sign, down or up, modifiers and count.
const WINDOWS_KEYS: Keys = {
  enter: '\u001b[13;28;13;1;0;1_\u001b[13;28;13;0;0;1_',
  down: '\u001b[40;80;0;1;256;1_\u001b[40;80;0;0;256;1_',
};

interface Console {
  readonly name: string;
  readonly columns: number;
  /** The code page that `chcp` sets first; without it the console keeps the one of the machine. */
  readonly codePage?: number;
  readonly env?: NodeJS.ProcessEnv;
  readonly keys?: Keys;
}
const NEW_TERMINAL = { WT_SESSION: '00000000-0000-0000-0000-000000000000' };
const CONSOLES: readonly Console[] = [
  { name: 'Windows Terminal, 120 columns', columns: 120, env: NEW_TERMINAL },
  { name: 'Windows Terminal, its own keys', columns: 120, env: NEW_TERMINAL, keys: WINDOWS_KEYS },
  { name: 'Windows Terminal, 80 columns, code page 437', columns: 80, codePage: 437, env: NEW_TERMINAL },
  { name: 'Windows Terminal, 80 columns, UTF-8', columns: 80, codePage: 65001, env: NEW_TERMINAL },
  { name: 'old console, 80 columns, code page 437', columns: 80, codePage: 437 },
  { name: 'old console, 80 columns, UTF-8', columns: 80, codePage: 65001 },
];

/** Nothing that the machine of GitHub says about itself: no CI, and no terminal but the one a case names. */
const NOTHING_SAID: NodeJS.ProcessEnv = {
  CI: undefined,
  NO_COLOR: undefined,
  FORCE_COLOR: undefined,
  COLORTERM: undefined,
  TERM: undefined,
  TERM_PROGRAM: undefined,
  WT_SESSION: undefined,
};

const SCREENS = {
  start: {
    words: [],
    steps: ({ enter, down }: Keys): Step[] => [
      ['Enter takes: Set up this project', down],
      ['Enter takes: Look first', enter],
    ],
  },
  setup: {
    words: ['setup'],
    steps: ({ enter }: Keys): Step[] => [
      ['Enter takes: medium', enter],
      ['Show every file', enter],
    ],
  },
} as const;

/** The facts of one recording as a row of a table. */
function factsOf(name: string, { code, stalled, unanswered, text, raw }: SeenOnWindows): string {
  const widest = Math.max(...text.split('\n').map((line) => Array.from(line).length));
  const arch = /[▀▄█]/.test(text) ? 'blocks' : /#{3}/.test(text) ? 'plain signs' : 'NONE';
  const colours = [
    raw.includes('\u001b[38;2;') && '24 bit',
    raw.includes('\u001b[38;5;') && '256',
    // eslint-disable-next-line no-control-regex -- the escape itself is what the recording is searched for
    /\u001b\[(?:\d+;)*(?:3[1-6]|9[0-7])m/.test(raw) && '16',
  ].filter((kind) => kind !== false);
  const lost = text.includes('\uFFFD') ? 'LOST SIGNS' : 'whole';
  const cells = [
    name,
    code,
    stalled,
    unanswered.join(', ') || 'none',
    colours.join(', '),
    arch,
    lost,
    widest,
  ];
  return `| ${cells.map(String).join(' | ')} |\n`;
}

describe.skipIf(FOLDER === undefined || process.platform !== 'win32')('the screens on Windows', () => {
  const work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'kit screens é ')));
  const runner = new Runner(work);
  const folder = FOLDER ?? work;
  let kit: InstalledKit;

  const note = (text: string): void => {
    for (const file of [path.join(folder, 'facts.md'), SUMMARY]) if (file) appendFileSync(file, text);
  };

  beforeAll(async () => {
    mkdirSync(folder, { recursive: true });
    note('| Recording | Exit | Stalled | Unanswered | Colours | Arch | Text | Widest |\n');
    note('| --- | --- | --- | --- | --- | --- | --- | --- |\n');
    kit = await runner.install((await runner.pack(REPO_ROOT)).tarball, 'kit');
  });

  afterAll(() => {
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  });

  async function record(name: string, console: Console, words: readonly string[], steps: readonly Step[]) {
    const project = new Project(runner, name.replaceAll(/\W+/g, '-'), 'ts-app');
    const command = commandLine([process.execPath, kit.bin, ...words]);
    const { codePage, columns } = console;
    const line =
      codePage === undefined ? command : `cmd.exe /d /s /c "chcp ${String(codePage)} >nul &${command}"`;
    const env = { ...NOTHING_SAID, ...console.env };
    const seen = await project.inConsole(kit, line, { steps, slow: false, columns }, env);
    const file = path.join(folder, name.replaceAll(/[^\w]+/g, '-'));
    writeFileSync(`${file}.txt`, `${seen.text}\n`);
    writeFileSync(`${file}.raw`, seen.raw);
    note(factsOf(name, seen));
    return seen;
  }

  it.each(
    CONSOLES.flatMap((console) =>
      (['start', 'setup'] as const).map((screen) => [`${screen}: ${console.name}`, console, screen] as const),
    ),
  )('%s', async (name, console, screen) => {
    const { words, steps } = SCREENS[screen];
    const seen = await record(name, console, words, steps(console.keys ?? PLAIN_KEYS));
    expect(seen, seen.text).toMatchObject({ code: 0, stalled: false, unanswered: [] });
  });

  it('a question that nobody answers shows as a stall', async () => {
    const console = { name: 'nobody answers', columns: 100, env: NEW_TERMINAL };
    const seen = await record('setup: nobody answers', console, ['setup'], [['never on the screen', '\r']]);
    expect(seen).toMatchObject({ code: null, stalled: true, unanswered: ['never on the screen'] });
    expect(seen.text).toContain('Enter takes: medium');
  });
});
