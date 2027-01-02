import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runScript, tempDir, tempRepo } from './helpers.js';

function check(
  source: string,
  extension = '.ts',
  flags: string[] = [],
): { status: number | null; stderr: string } {
  const file = path.join(tempDir(), `sample${extension}`);
  writeFileSync(file, source);
  return runScript('scripts/check-comments.mjs', { args: [...flags, file] });
}

const checkComment = (comment: string): { status: number | null; stderr: string } =>
  check(`${comment}\nexport const a = 1;\n`);

const words = (count: number): string => Array.from({ length: count }, () => 'word').join(' ');

const codeLines = (count: number): string =>
  Array.from({ length: count }, (_, i) => `export const value${String(i)} = ${String(i)};`).join('\n');

describe('check-comments', () => {
  it('accepts JSDoc summaries and why-comments', () => {
    const source = [
      '/** Adds two numbers. */',
      'export function add(a: number, b: number): number {',
      '  // Floats are rounded upstream, so plain addition is exact here.',
      '  return a + b;',
      '}',
    ].join('\n');
    expect(check(source).status).toBe(0);
  });

  it.each([
    '// for Windows (cmd.exe) we must pass shell: true',
    '// if the file exists (e.g. on reruns) skip it',
    '// return early: callers expect undefined = "not found"',
    '// Claude Code sends a payload shaped like { tool_input }',
    '// Windows needs this hack because paths differ.',
    '// Renders the todo list in order.',
  ])('accepts prose that merely contains code punctuation: %s', (comment) => {
    expect(check(`${comment}\nexport const a = 1;\n`).status).toBe(0);
  });

  it('accepts a deeply indented multi-line block comment', () => {
    const source =
      'export function f(): number {\n    /*\n     * Why this is safe.\n     */\n  return 1;\n}\n';
    expect(check(source).status).toBe(0);
  });

  it.each(['// const b = 2;', '// doThing(a);', '// total = a + b;'])(
    'rejects commented-out code: %s',
    (line) => {
      const result = check(`export const a = 1;\n${line}\n`);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('commented-out code');
    },
  );

  it('treats a /** block inside a function body as a normal comment', () => {
    const source = 'export function g(): void {\n  /** const old = legacy(); */\n}\n';
    expect(check(source).stderr).toContain('commented-out code');
  });

  it('rejects TODOs without an issue reference, in any case', () => {
    expect(check('// TODO: tidy this\nexport const a = 1;\n').stderr).toContain('must reference an issue');
    expect(check('// fixme: later\nexport const a = 1;\n').stderr).toContain('must reference an issue');
    expect(check('// TODO(#12): tidy this\nexport const a = 1;\n').status).toBe(0);
  });

  it.each(['// ----------------', '/****************/'])('rejects decorative dividers: %s', (divider) => {
    expect(check(`${divider}\nexport const a = 1;\n`).stderr).toContain('decorative divider');
  });

  it('rejects files where comments outweigh the policy ratio', () => {
    const chatter = Array.from({ length: 6 }, (_, i) => `// Note ${String(i)} about the values.`).join('\n');
    const result = check(`${chatter}\n${codeLines(20)}\n`);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('comment lines');
  });

  it('ignores directives, strings, regex literals and JSX text', () => {
    const source = [
      '// eslint-disable-next-line no-console -- CLI output',
      "console.log('// not a comment');",
      'export const url = /https?:\\/\\//;',
      'export const Link = () => <a href="x">// docs link</a>;',
    ].join('\n');
    expect(check(source, '.tsx').status).toBe(0);
  });

  it('checks plain JavaScript modules too', () => {
    expect(check('export const a = 1;\n// return a;\n', '.mjs').status).toBe(1);
  });

  it.each(['.yml', '.md', '.json'])(
    'skips a %s file it is given, which is no JS or TS source, as format-on-edit may pass one',
    (extension) => {
      expect(check('// const b = 2;\nkey: 1\n', extension)).toMatchObject({ status: 0, stderr: '' });
    },
  );
});

describe('the lengths check-comments holds', () => {
  it.each([
    ['a JSDoc of four lines', '/**\n * One.\n * Two.\n *\n * Three.\n * Four.\n */', 'comment of 4 lines'],
    ['a block of four // lines', '// One.\n// Two.\n// Three.\n// Four.', 'comment of 4 lines'],
    ['a sentence of 26 words', `/** ${words(26)}. */`, 'sentence of 26 words'],
    ['a sentence over two lines', `// ${words(13)}\n// ${words(13)}.`, 'sentence of 26 words'],
    ['an issue number', '/** Plans an update (#41). */', 'issue number'],
    ['a date', '// Measured on 2026-12-29.', 'date in a comment'],
  ])('rejects %s', (_, comment, problem) => {
    const result = checkComment(comment);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(problem);
  });

  it.each([
    ['a JSDoc of three lines', '/**\n * One.\n *\n * Two.\n * Three.\n */'],
    ['three // lines', '// One.\n// Two.\n// Three.'],
    ['a sentence of 25 words', `/** ${words(25)}. */`],
    ['two sentences of 20 words', `/** W ${words(19)}. W ${words(19)}. */`],
    ['a tag after a sentence without a full stop', `/**\n * ${words(20)}\n * @returns ${words(20)}\n */`],
    ['list items', `// ${words(20)}:\n// - ${words(20)}\n// - ${words(20)}`],
    ['a code span and a link, each one word', `/** ${words(23)} \`${words(9)}\` {@link Plan the plan}. */`],
    ['signs that are no words', `/** ${words(25)} - + = /. */`],
    ['the issue of a TODO', '// TODO(#12): drop this.'],
    ['an issue number in a code span', '// Commit texts end in `(#12)`.'],
    ['a date in a code span', '// Compared with the documentation on `2026-12-29`.'],
    ['a number and a date in a web address', '// See https://example.com/2026-12-29/spec/#12.'],
    ['a colour of six digits', '// The default is #123456.'],
    ['a first line and a text after an empty line', `/**\n * ${words(20)}\n *\n * ${words(20)}.\n */`],
    ['a sentence after one that ends in a bracket', `// (${words(20)}.) W ${words(19)}.`],
    ['a sentence that starts with a digit', `// ${words(20)}. 3 ${words(19)}.`],
    ['a tool directive', `// eslint-disable-next-line no-console -- ${words(30)}`],
  ])('accepts %s', (_, comment) => {
    expect(checkComment(comment)).toMatchObject({ status: 0, stderr: '' });
  });

  it('refuses a flag, so one it does not know never passes for a clean file', () => {
    const result = check('export const a = 1;\n', '.ts', ['--lengths']);
    expect(result).toMatchObject({ status: 1, stderr: expect.stringContaining('--lengths.') as string });
  });

  it('prints every finding when they fill more than one pipe buffer', () => {
    const count = 2000;
    const source = Array.from({ length: count }, (_, i) => `// See #1.\nexport const a${String(i)} = 1;`);
    const { stderr } = check(source.join('\n'));
    expect(stderr).toContain(`sample.ts:${String(count * 2 - 1)}  issue number`);
  });

  it('leaves out what a run of Claude wrote, which is kept as it was', () => {
    const file = 'benchmarks/scenarios/reuse/recorded/with/project/src/a.js';
    const repo = tempRepo({ [file]: '// See #1.\nexport const a = 1;\n' });
    expect(runScript('scripts/check-comments.mjs', { cwd: repo })).toMatchObject({ status: 0, stderr: '' });
  });

  it('names the first line of the comment', () => {
    expect(checkComment('\n\n// One.\n// Two.\n// Three.\n// Four.').stderr).toMatch(
      /sample\.ts:3 {2}comment/,
    );
  });
});
