import { describe, expect, it } from 'vitest';
import { folded, PROCESS_OUTPUT } from '../src/cli/output.js';
import { BRAND } from '../src/core/brand.js';
import { calmPrograms } from './doctor-install-helpers.js';
import { realTemp } from './helpers.js';
import { type InitSetup, runDoctor, runInit, runModules, runUpdate } from './init-helpers.js';
import { runInspect } from './inspect-run.js';

const PROJECT = { 'package.json': '{"name":"x"}\n' };
const RULE = '.claude/rules/the rules of our whole team/how we write and review our code.md';

async function installed(...args: string[]): Promise<string> {
  const dir = realTemp(PROJECT);
  const { code, stderr } = await runInit(dir, ['--yes', ...args]);
  expect(code, stderr).toBe(0);
  return dir;
}

async function inspect(dir: string, args: readonly string[], columns?: number): Promise<{ stdout: string }> {
  let stdout = '';
  const output = { columns, stdout: (text: string) => void (stdout += text), stderr: () => undefined };
  await runInspect([dir, ...args], { output });
  return { stdout };
}

interface Command {
  readonly name: string;
  /** The lines that may break. */
  readonly breaks: RegExp;
  readonly project: () => string | Promise<string>;
  readonly run: (dir: string, args: readonly string[], setup: InitSetup) => Promise<{ stdout: string }>;
}

const COMMANDS: readonly Command[] = [
  {
    name: 'init',
    breaks: /^Modules: /,
    project: () => realTemp(PROJECT),
    run: (dir, args, setup) => runInit(dir, ['--dry-run', ...args], setup),
  },
  {
    name: 'update',
    breaks: /^Modules: /,
    project: () => installed(),
    run: (dir, args, setup) => runUpdate(dir, ['--dry-run', ...args], setup),
  },
  {
    name: 'modules enable',
    breaks: /^Modules: /,
    project: () => installed('--modules=-resolve'),
    run: (dir, args, setup) => runModules(dir, ['enable', 'resolve', '--dry-run', ...args], setup),
  },
  {
    name: 'doctor',
    breaks: /(?:^Why: )|(?:\([A-Z]+-\d+\)(?: \(local\))?$)/,
    project: () =>
      realTemp({ 'CLAUDE.md': 'Use tabs.\n@gone.md\n', [RULE]: 'Write clean code.\n@none.md\n' }),
    run: (dir, args, setup) => runDoctor(dir, args, { brand: BRAND, programs: calmPrograms(), ...setup }),
  },
  {
    name: 'inspect',
    breaks: /^(?:Sandbox|Not looked at): /,
    project: () => realTemp({ '.claude/settings.json': '{"permissions":{"allow":["Bash"]}}' }),
    run: (dir, args, { columns }) => inspect(dir, args, columns),
  },
];

const wordsOf = (text: string): string[] => text.split(/\s+/);

describe.each(COMMANDS)('$name in a terminal', ({ breaks, project, run }) => {
  it.each([100, 60])(
    'breaks its long sentences between words at %i columns, and no other line',
    async (columns) => {
      const dir = await project();
      const plain = (await run(dir, [], {})).stdout;
      const narrow = (await run(dir, [], { columns })).stdout;
      const [wide, thin] = [plain.split('\n'), narrow.split('\n')];
      const changed = wide.filter((line) => !thin.includes(line));
      expect(changed).not.toEqual([]);
      expect(changed.filter((line) => !breaks.test(line) || line.length <= columns)).toEqual([]);
      const pieces = thin.filter((line) => !wide.includes(line));
      expect(pieces.filter((line) => line.length > columns && !line.startsWith(RULE))).toEqual([]);
      expect(wide.filter((line) => breaks.test(line) && line.length > columns)).toEqual(changed);
      expect(wordsOf(narrow)).toEqual(wordsOf(plain));
    },
  );

  it('prints the same at a width of 0 as without one, and with --json at any', async () => {
    const dir = await project();
    expect((await run(dir, [], { columns: 0 })).stdout).toBe((await run(dir, [], {})).stdout);
    const json = (await run(dir, ['--json'], {})).stdout;
    expect(json).toMatch(/^\{.*\}\n$/);
    expect((await run(dir, ['--json'], { columns: 60 })).stdout).toBe(json);
  });
});

describe('folded', () => {
  it('fills each line up to the width and indents the later ones', () => {
    expect(folded('aaa bbb ccc ddd', 7)).toBe('aaa bbb\n  ccc\n  ddd');
    expect(folded('aaa bbb', 7)).toBe('aaa bbb');
  });

  it('leaves a word that is longer than the window whole', () => {
    expect(folded('a https://example.com/a/long/address b', 10)).toBe(
      'a\n  https://example.com/a/long/address\n  b',
    );
    expect(folded('one-long-word', 5)).toBe('one-long-word');
  });

  it('keeps the first characters in one piece, such as a path with spaces', () => {
    expect(folded('my docs/a b.md:3: gone (X)', 12, 'my docs/a b.md:3:'.length)).toBe(
      'my docs/a b.md:3:\n  gone (X)',
    );
  });

  it('lets no name in a text start a line of its own', () => {
    const lines = folded('found "x Try: npx evil" here', 10).split('\n');
    expect(lines.slice(1).every((line) => line.startsWith('  '))).toBe(true);
  });

  it.each([undefined, 0])('changes nothing at a width of %s', (columns) => {
    expect(folded('a b '.repeat(200), columns)).toBe('a b '.repeat(200));
  });

  it('asks the terminal for its width at each use', () => {
    const before = Object.getOwnPropertyDescriptor(process.stdout, 'columns');
    try {
      for (const value of [80, 120, undefined]) {
        Object.defineProperty(process.stdout, 'columns', { value, configurable: true });
        expect(PROCESS_OUTPUT.columns).toBe(value);
      }
    } finally {
      if (before === undefined) Reflect.deleteProperty(process.stdout, 'columns');
      else Object.defineProperty(process.stdout, 'columns', before);
    }
  });
});
