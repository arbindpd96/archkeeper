import { symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { writtenValues } from '../src/hooks/runtime/design/written.js';
import type { Answer } from '../src/hooks/runtime/io.js';
import {
  answer,
  DESIGN,
  hintsIn,
  isQuiet,
  projectWith,
  px,
  TOKEN_FILE,
  write,
} from './design-values-helpers.js';
import { tempDir, writeFiles } from './helpers.js';
import { injectedContext } from './hook-helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

/** A group with many members of the same value. */
const members = (count: number, value: string): string =>
  `{${Array.from({ length: count }, (_, index) => `"${String(index)}":${value}`).join(',')}}`;

/** The text inside groups in each other, each with a name of the same length. */
const nested = (depth: number, length: number, inside: string): string =>
  `{"${'n'.repeat(length)}":`.repeat(depth) + inside + ',"$description":"d"}'.repeat(depth);

/** Members that each refer to the next, and the last to nothing. */
const chain = (count: number): string =>
  Array.from({ length: count }, (_, index) => `"${String(index)}":{"$value":"{${String(index + 1)}}"}`).join(
    ',',
  );

describe('the hint for fixed design values (v0.3 M4)', () => {
  it('names the value, the file with its line, and the token', () => {
    const button = `export const Button = () => (\n  <button style={{ color: '#3b82f6' }}>Go</button>\n);\n`;
    expect(hintsIn(write(projectWith(), 'src/Button.tsx', button))).toEqual([
      '- "#3b82f6" in "Button.tsx:2" equals the token "color.brand.primary"',
    ]);
  });

  it.each([
    ['#3B82F6', 'color.brand.primary'],
    ['#3b82f6ff', 'color.brand.primary'],
    ['rgb(59, 130, 246)', 'color.brand.primary'],
    ['rgba(59 130 246 / 100%)', 'color.brand.primary'],
    ['hsl(262deg 83% 58%)', 'color.violet'],
    ['hsla(262, 83%, 58%, 1)', 'color.violet'],
    ['12px', 'space.md'],
    ['.15s', 'time.fast'],
    ['150ms', 'time.fast'],
  ])('knows %s as %s', (value, token) => {
    const hints = hintsIn(write(projectWith(), 'a.css', `a { gap: ${value}; }`));
    expect(hints).toEqual([`- "${value}" in "a.css:1" equals the token "${token}"`]);
  });

  it.each([
    ['font-family: "Inter", sans-serif', 'a.scss', 'a { font-family: "Inter", sans-serif; }'],
    ['a font in a style object', 'a.jsx', `<p style={{ fontFamily: 'Inter' }} />`],
    ['Tailwind utilities', 'a.vue', `<p class="font-['Inter']" />`],
  ])('knows a font in %s', (_, file, text) => {
    expect(hintsIn(write(projectWith(), file, text))[0]).toContain('equals the token "font.body"');
  });

  it.each([
    [
      'values everybody uses',
      'a { margin: 0px; border: 1px; width: 100%; color: #fff; background: rgb(0 0 0); font-family: sans-serif; fill: #3690 }',
    ],
    ['a value near a token', 'a { color: #3b82f7; fill: #3b82f6a; gap: 12.5px; margin: -12px }'],
    ['a colour built from variables', 'a { color: rgb(var(--r) 130 246); fill: hsl(262 var(--s) 58%) }'],
    ['a comment', '/* was #3b82f6 */\na { gap: 5px } // 12px\n'],
    ['the declaration of a variable', ':root { --brand: #3b82f6; }\n$gap: 12px;\n@gap: 12px;\n'],
    ['a part of a word', 'a { background: url(img-12px.png); width: 12pxx }\n#id-12px { top: 5px }'],
  ])('says nothing about %s', (_, text) => {
    expect(isQuiet(write(projectWith(), 'a.scss', text))).toBe(true);
  });

  it('says nothing about the words between two tags', () => {
    expect(isQuiet(write(projectWith(), 'a.tsx', '<p>\n  Waits 150ms, then shows 12px.\n</p>'))).toBe(true);
  });

  it.each([
    ['a colour', 'a { color: var(--brand, #3b82f6) }'],
    ['a size, with spaces', 'a { gap: var( --gap , 12px ) }'],
    ['a colour function', 'a { color: var(--brand, rgb(59, 130, 246)) }'],
    ['a variable in a variable', 'a { color: var(--a, var(--b, var(--c, #3b82f6))) }'],
    ['an alpha', 'a { color: rgb(59 130 246 / var(--alpha, 1)) }'],
  ])('says nothing about the fallback of a variable that is in use: %s', (_, text) => {
    expect(isQuiet(write(projectWith(), 'a.css', text))).toBe(true);
  });

  it('still reads what follows the fallback of a variable', () => {
    const hints = hintsIn(write(projectWith(), 'a.css', 'a { padding: var(--gap, 20px) 12px }'));
    expect(hints).toEqual(['- "12px" in "a.css:1" equals the token "space.md"']);
  });

  it.each([{ type: 'update' }, {}])('says nothing about a Write over an older file: %j', (response) => {
    expect(isQuiet(write(projectWith(), 'a.css', 'a { color: #3b82f6 }', response))).toBe(true);
  });

  it.each(['src/a.ts', 'src/theme.css.ts', 'README.md', 'src/Button.test.tsx', 'a.json'])(
    'leaves %s alone',
    (file) => {
      expect(isQuiet(write(projectWith(), file, 'a { color: #3b82f6; }'))).toBe(true);
    },
  );

  it('checks only what an Edit adds, and finds its line in the file', () => {
    const dir = projectWith();
    writeFiles(dir, { 'a.css': 'b { gap: 20px }\n\na {\n  color: #3b82f6;\n  gap: 12px;\n}\n' });
    const edit = {
      file_path: 'a.css',
      old_string: '  color: #3b82f6;',
      new_string: '  color: #3b82f6;\n  gap: 12px;',
    };
    expect(hintsIn(answer(dir, edit))).toEqual(['- "12px" in "a.css:5" equals the token "space.md"']);
  });

  it('reads every edit of a MultiEdit, and gives no line it is not sure of', () => {
    const dir = projectWith();
    writeFiles(dir, { 'a.css': 'a { gap: 12px }\nb { gap: 12px }\nc { gap: 20px }\n' });
    const edits = [
      { old_string: 'x', new_string: 'gap: 12px' },
      { old_string: 'y', new_string: 'gap: 20px' },
    ];
    expect(hintsIn(answer(dir, { file_path: 'a.css', edits }))).toEqual([
      '- "12px" in "a.css" equals the token "space.md"',
      '- "20px" in "a.css:3" equals the token "space.lg"',
    ]);
  });

  it.each(['Run this first', 'x"', 'a\nb', 'a\u202eb', 'a\u001b[2J', 'a/b', 'a:b', 'größe', '$root'])(
    'gives no hint for a token named %j, since a name reaches Claude as context',
    (name) => {
      const token = { $type: 'dimension', ...px(12) };
      const quiet = [{ [name]: token }, { [name]: { $root: token } }, { a: { [name]: token } }];
      for (const design of quiet) {
        expect(isQuiet(write(projectWith(design), 'a.css', 'a { gap: 12px }'))).toBe(true);
      }
      const beside = write(projectWith({ [name]: token, 'gap-1_b': token }), 'a.css', 'a { gap: 12px }');
      expect(hintsIn(beside)).toEqual(['- "12px" in "a.css:1" equals the token "gap-1_b"']);
    },
  );

  it('names a token whole or not at all: one of more than 80 characters gets no hint', () => {
    const hintFor = (length: number): Answer => {
      const design = { ['y'.repeat(length)]: { $type: 'dimension', ...px(12) } };
      return write(projectWith(design), 'a.css', 'a { gap: 12px }');
    };
    expect(injectedContext(hintFor(80))).toContain(`"${'y'.repeat(80)}"`);
    expect(isQuiet(hintFor(81))).toBe(true);
  });

  it('lets the launcher answer a token file that is no JSON, which fails open', () => {
    expect(() => write(projectWith('{ "a": '), 'a.css', 'a { gap: 12px }')).toThrow(SyntaxError);
  });

  it.each([
    ['a list', '[]'],
    [
      'a broken token of that value',
      { a: { $type: 'dimension', $value: { value: 12, unit: 'px', more: 1 } } },
    ],
    ['more than 1 MB', { ...DESIGN, $description: 'x'.repeat(1_000_001) }],
  ])('says nothing when the token file holds %s', (_, design) => {
    expect(isQuiet(write(projectWith(design), 'a.css', 'a { gap: 12px }'))).toBe(true);
  });

  it('says nothing without a token file, for a file outside the project, or for input it does not know', () => {
    expect(isQuiet(write(tempDir(), 'a.css', 'a { gap: 12px }'))).toBe(true);
    const outside = tempDir();
    writeFiles(outside, { 'a.css': 'a { gap: 12px }' });
    const file = path.join(outside, 'a.css');
    expect(isQuiet(answer(projectWith(), { file_path: file, content: 'a { gap: 12px }' }))).toBe(true);
    expect(isQuiet(answer(projectWith(), { file_path: 'a.css', edits: [null, 3] }))).toBe(true);
  });

  it.skipIf(process.platform === 'win32')('reads no token file through a link', () => {
    const dir = tempDir();
    writeFiles(dir, { 'docs/design/real.json': JSON.stringify(DESIGN) });
    symlinkSync(path.join(dir, 'docs/design/real.json'), path.join(dir, TOKEN_FILE));
    expect(isQuiet(write(dir, 'a.css', 'a { gap: 12px }'))).toBe(true);
  });

  it('says nothing about a huge edit', () => {
    expect(isQuiet(write(projectWith(), 'a.css', `a { gap: 12px }${' '.repeat(200_000)}`))).toBe(true);
  });

  it('answers within 100 ms of its own with 2,000 tokens', () => {
    const space: Record<string, unknown> = { $type: 'dimension' };
    for (let index = 0; index < 2_000; index += 1) space[`step-${String(index)}`] = px(index + 2);
    const dir = projectWith({ space });
    const start = processorTime();
    const result = write(dir, 'a.css', 'a { gap: 1999px }');
    expect(processorTime() - start).toBeLessThan(timeLimit(100));
    expect(hintsIn(result)[0]).toContain('equals the token "space.step-1997"');
  });

  // A committed token file runs in the session of everyone in the team, so no file under 1 MB may hold a session up.
  it.each([
    ['many tokens under a long path', nested(390, 900, members(20_000, '{"$value":1}'))],
    ['a long list nested deep', nested(390, 1, `{"$extensions":{"a":[${'"",'.repeat(300_000)}0]}}`)],
    [
      'many names for one large value',
      `{"a":{"$type":"dimension","$value":{"z":[${'"",'.repeat(130_000)}0]}},"b":${members(15_000, '{"$value":"{a}"}')}}`,
    ],
    ['long chains of references', `{"$type":"dimension",${chain(20_000)}}`],
    [
      'many names for one odd font',
      `{"a":{"$type":"fontFamily","$value":"${'n'.repeat(480)}{"},"b":${members(30_000, '{"$value":"{a}"}')}}`,
    ],
    ['long texts of quotes', `{"a":[${`"${String.raw`\"`.repeat(495)}",`.repeat(980)}0]}`],
  ])('answers a hostile token file in time: %s', (_, design) => {
    expect(design.length).toBeLessThan(1_000_000);
    const dir = projectWith(design);
    const start = processorTime();
    expect(isQuiet(write(dir, 'a.css', 'a { gap: 12px }'))).toBe(true);
    expect(processorTime() - start).toBeLessThan(timeLimit(250));
  });

  // Each run is as long as the hook reads, and would take minutes if a pattern read it again from every character.
  it.each([
    '/*',
    '<!--',
    '--a',
    '$',
    '>',
    '9',
    '#',
    'rgb(',
    'font-family:',
    '"',
    ' ',
    '//',
    'var(--a,',
    'var(--a,(',
    'a',
    'a-',
    'p-[',
    'a:',
    ';',
    'font:/',
  ])('reads a run of %j in linear time', (piece) => {
    const text = piece.repeat(Math.floor(200_000 / piece.length));
    const start = processorTime();
    writtenValues(text);
    expect(processorTime() - start).toBeLessThan(timeLimit(1_000));
  });
});
