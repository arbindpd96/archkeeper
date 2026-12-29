import fc from 'fast-check';
import { findNodeAtLocation } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { type Frontmatter, readFrontmatter } from '../src/core/inspect/frontmatter.js';
import { readStrictJson, type StrictJson } from '../src/core/inspect/strict-json.js';
import { MAX_NESTING } from '../src/core/json.js';
import { recipeText, TOKEN } from './inspect-texts.js';
import { processorTime, timeLimit } from './time-limit.js';

const SETTINGS = '.claude/settings.json';
const BOM = '\ufeff';

function json(text: string): StrictJson {
  const read = readStrictJson(text);
  if (!read.ok) throw new Error(read.problem);
  return read;
}

function matter(text: string): Frontmatter {
  const read = readFrontmatter(text);
  if (!read.ok) throw new Error(read.problem);
  return read;
}

function fields(...lines: string[]): ReturnType<typeof readFrontmatter> {
  return readFrontmatter(['---', ...lines, '---', ''].join('\n'));
}

describe('the strict JSON reader', () => {
  it.each([
    ['two-readers', SETTINGS, 'two-readers', 3],
    ['deep-json', SETTINGS, 'too-deep', 1],
    ['deep-json', '.mcp.json', 'too-deep', 1],
    ['with-comments', SETTINGS, 'not-json', 2],
    ['with-comments', '.mcp.json', 'not-json', 4],
  ])('does not read %s, %s: %s', (recipe, file, reason, line) => {
    expect(readStrictJson(recipeText(recipe, file))).toMatchObject({ ok: false, reason, line });
  });

  it.each([
    ['escapes', '.mcp.json'],
    ['flood', SETTINGS],
    ['forged-lines', '.mcp.json'],
    ['seeded', SETTINGS],
    ['unknown-keys', SETTINGS],
  ])('reads %s, %s', (recipe, file) => {
    expect(readStrictJson(recipeText(recipe, file)).ok).toBe(true);
  });

  it.each([
    ['the same key in another spelling', String.raw`{ "hooks": 1, "h\u006foks": 2 }`, 'two-readers'],
    ['a key twice deep inside a list', '{ "a": [[{ "b": 1, "b": 2 }]] }', 'two-readers'],
    ['__proto__ twice', '{ "__proto__": 1, "__proto__": 2 }', 'two-readers'],
    ['nothing', '', 'not-json'],
    ['a list', '[]', 'not-an-object'],
    ['null', 'null', 'not-an-object'],
    ['text after the end', '{} {}', 'not-json'],
    ['two byte-order marks', `${BOM}${BOM}{}`, 'not-json'],
    ['a raw line break in a string', '{ "a": "b\nc" }', 'not-json'],
    ['a raw control character in a string', '{ "a": "\u0001" }', 'not-json'],
    ['a no-break space between tokens', '{\u00a0}', 'not-json'],
    ['one level too many', `${'{"a":'.repeat(MAX_NESTING + 1)}1${'}'.repeat(MAX_NESTING + 1)}`, 'too-deep'],
  ])('does not read %s', (_name, text, reason) => {
    expect(readStrictJson(text)).toMatchObject({ ok: false, reason });
  });

  it('takes no text that JSON.parse refuses', () => {
    const parts = ['{', '}', '[', ']', ',', ':', '"a"', '"', '1', '-', '.', 'e', 'null', ' ', '\r', '\v'];
    const odd = ['\\', '\\u12', '\\x', '/', '/*', '*/', '//', '\n', '\u00a0', '\u2028', '\ufeff', '\u0001'];
    const text = fc.array(fc.constantFrom(...parts, ...odd), { maxLength: 6 }).map((some) => some.join(''));
    const around = fc.constantFrom(['', ''], ['{"k":', '}'], ['{"k":"', '"}']);
    const property = fc.property(text, around, (inner, [before = '', after = '']) => {
      const whole = before + inner + after;
      if (readStrictJson(whole).ok) JSON.parse(whole.replace(/^\ufeff/, ''));
    });
    fc.assert(property, { numRuns: 5_000 });
  });

  it('never quotes the file in what it says about it', () => {
    for (const text of [
      `{ "a": ${TOKEN} }`,
      TOKEN,
      `{ "${TOKEN}": 1, "${TOKEN}": 2 }`,
      `{"a":"${TOKEN}\u0001"}`,
    ]) {
      const read = readStrictJson(text);
      expect(read.ok).toBe(false);
      expect(JSON.stringify(read)).not.toContain(TOKEN.slice(0, 8));
    }
  });

  it('reads a file with a byte-order mark and CRLF, and gives each node its line', () => {
    const { root, lineOf } = json(`${BOM}{\r\n  "a": 1,\r\n  "b": [\r\n    2 ]\r\n}\r\n`);
    const lines = [['a'], ['b'], ['b', 0]].map((at) => findNodeAtLocation(root, at));
    expect(lines.map((node) => node && lineOf(node))).toEqual([2, 3, 4]);
    expect(lineOf(root)).toBe(1);
  });

  it('counts a carriage return alone as the end of a line', () => {
    const { root, lineOf } = json('{\r  "a": 1,\r  "b": 2\r}');
    expect(lineOf(findNodeAtLocation(root, ['b']) ?? root)).toBe(3);
    expect(readStrictJson('{\r  "a": 1,\r}')).toMatchObject({ ok: false, line: 3 });
  });

  it('finds the lines of 5,001 hooks', () => {
    const { root, lineOf } = json(recipeText('flood', SETTINGS));
    const hooks = findNodeAtLocation(root, ['hooks', 'SessionStart', 0, 'hooks'])?.children ?? [];
    expect(hooks.map(lineOf)).toEqual(Array.from({ length: 5001 }, (_, index) => index + 2));
  });
});

describe('the strict frontmatter reader', () => {
  it.each([
    ['two-readers', '.claude/skills/flow/SKILL.md', 2],
    ['two-readers', '.claude/skills/quoted/SKILL.md', 4],
    ['two-readers', '.claude/agents/merged.md', 4],
  ])('does not read %s, %s', (recipe, file, line) => {
    const read = readFrontmatter(recipeText(recipe, file));
    expect(read).toMatchObject({ ok: false, reason: 'two-readers', line });
  });

  it('gives the keys of the seeded skill with their lines, and the lines below a key unread', () => {
    const { fields: found, body, bodyLine } = matter(recipeText('seeded', '.claude/skills/setup/SKILL.md'));
    expect(found.map(({ key, line, value }) => [key, line, value])).toEqual([
      ['name', 2, 'setup'],
      ['description', 3, 'Sets the project up.'],
      ['allowed-tools', 4, 'Bash(*)'],
      ['hooks', 5, ''],
    ]);
    expect(found[3]?.nested).toHaveLength(5);
    expect(bodyLine + body.split('\n').findIndex((line) => line.startsWith('!`'))).toBe(15);
  });

  it('reads the seeded agent and the unknown key', () => {
    const keys = (recipe: string, file: string): string[] =>
      matter(recipeText(recipe, file)).fields.map(({ key }) => key);
    expect(keys('seeded', '.claude/agents/helper.md')).toContain('mcpServers');
    expect(keys('unknown-keys', '.claude/skills/later/SKILL.md')).toContain('future-runner');
  });

  it('reads a command without frontmatter as text from line 1', () => {
    const text = recipeText('seeded', '.claude/commands/deploy.md');
    expect(readFrontmatter(text)).toEqual({ ok: true, fields: [], body: text, bodyLine: 1 });
  });

  it('reads a byte-order mark, CRLF, quotes, blocks of text and empty frontmatter', () => {
    const text = `${BOM}---\r\na: "x \\"y\\""\r\nb: 'it''s'\r\nc: |\r\n  d: 1\r\n\r\ne: >\r\n  f\r\n---\r\nbody\r\n`;
    const read = matter(text);
    expect(read.fields.map(({ key, value }) => [key, value])).toEqual([
      ['a', 'x "y"'],
      ['b', "it's"],
      ['c', ''],
      ['e', ''],
    ]);
    expect(read.fields[2]?.nested).toEqual(['  d: 1', '']);
    expect(read).toMatchObject({ body: 'body\n', bodyLine: 10 });
    expect(matter('---\n---')).toMatchObject({ fields: [], body: '', bodyLine: 3 });
  });

  it.each([
    ['a key given twice', ['a: 1', 'a: 2']],
    ['a tab indent', ['a:', '\tb: 1']],
    ['a tab after spaces', ['a:', '  \tb: 1']],
    ['an indented first key', ['  allowed-tools: Bash(*)']],
    ['a key that continues a value', ['name: x', '  allowed-tools: Bash(*)']],
    ['a line after a closed quote', ['name: "x"', '  y']],
    ['no space after the colon', ['a:b']],
    ['a space before the colon', ['a : b']],
    ['a list at column 0', ['a:', '- b']],
    ['a comment', ['# a', 'b: 1']],
    ['a comment after a value', ['a: b # c']],
    ['a key inside a value', ['a: b: c']],
    ['a no-break space before a key', ['\u00a0hooks: x']],
    ['a line of one no-break space', ['a: 1', '\u00a0']],
    ['a lone carriage return', ['a: 1\rhooks: x']],
    ['a line separator', ['a: 1\u2028hooks: x']],
    ['a lone carriage return in a plain value', ['a: 1\rhooks']],
    ['a next-line character below a key', ['a:', '  b\u0085hooks']],
    ['an escape code', ['a: \u001b[2K']],
    ['an open double quote', ['a: "b']],
    ['an open single quote', ["a: 'b"]],
    ['one quote', ["a: '"]],
    ['text after a quote', ["a: 'b' c'"]],
    ['an escape that only YAML knows', [String.raw`a: "\x41"`]],
    ['a block with an indent of its own', ['a: |2', '   b']],
    ['a line after a list', ['a: [b]', '  hooks: x']],
    ['a list that goes on below', ['a: [b,', '  c]']],
    ...[
      '[b] [c]',
      '[b: 1]',
      '[b:]',
      '[b:, c]',
      '["b": 1]',
      '[{b: 1}]',
      '[[b]]',
      '[b #c]',
      '[&b]',
      '[*b]',
    ].map((value): [string, string[]] => [`the list ${value}`, [`a: ${value}`]]),
    ...[
      "['b']",
      String.raw`["\x41"]`,
      '["b" c]',
      '[b, ]',
      '[, b]',
      '[b',
      '[b]]',
      '[- b]',
      '[? b]',
      '[!b]',
    ].map((value): [string, string[]] => [`the list ${value}`, [`a: ${value}`]]),
    ...['{b: 1}', '&b', '*b', '!b', '%b', '@b', '`b`', ', b', '? b', '- b', '#b'].map(
      (value): [string, string[]] => [`the value ${value}`, [`a: ${value}`]],
    ),
  ])('does not read %s', (_name, lines) => {
    expect(fields(...lines)).toMatchObject({ ok: false, reason: 'two-readers' });
  });

  it.each([
    '[]',
    '[Read]',
    '[ Read,Glob ]',
    '["Read", "Grep"]',
    '[Bash(git add:*), Read]',
    '["Bash(${CLAUDE_PLUGIN_ROOT}/a.sh:*)"]',
  ])('gives the list %s as it is written', (list) => {
    expect(fields(`a: ${list}`, 'b: 1')).toMatchObject({ ok: true, fields: [{ value: list }, { key: 'b' }] });
  });

  it.each(['|-', '>-', '|+', '>+'])('reads a block of text that starts with %s', (start) => {
    const nested = ['  hooks: x'];
    expect(fields(`a: ${start}`, ...nested)).toMatchObject({ ok: true, fields: [{ value: '', nested }] });
  });

  it('names the keys that count and that it did not read, each once', () => {
    const problemOf = (...lines: string[]): string => {
      const read = fields(...lines);
      return read.ok ? '' : read.problem;
    };
    const nothing = 'Nothing in the head of the file was read.';
    const seen = problemOf('a: {b: 1}', '"hooks" :', '  permissionMode: x', 'allowed-tools: x', 'hooks: x');
    expect(seen).toContain(`${nothing} Seen there, not read: allowed-tools, hooks.`);
    expect(problemOf('a: {b: 1}', 'other: x', '---', 'hooks: x')).toMatch(/was read\.$/);
  });

  it('says so when the frontmatter never ends', () => {
    const problem = expect.stringContaining('never ends') as string;
    expect(readFrontmatter('---\nhooks: x\n')).toMatchObject({ ok: false, line: 1, problem });
  });

  it.each([
    ['ends inside a line', '---\na: b---\nhooks: x\n---\n'],
    ['ends in a longer line', '---\na: b\n----\nhooks: x\n---\n'],
    ['starts after a blank line', '\n---\nhooks: x\n---\n'],
    ['starts with a space after the dashes', '--- \nhooks: x\n---\n'],
    ['starts after a second byte-order mark', `${BOM}${BOM}---\nhooks: x\n---\n`],
    ['starts with a lone carriage return', '---\rhooks: x\r---\r'],
  ])('does not read frontmatter that %s', (_name, text) => {
    expect(readFrontmatter(text)).toMatchObject({ ok: false, reason: 'two-readers' });
  });

  it('never quotes the file in what it says about it', () => {
    for (const line of [`"${TOKEN}": x`, `a: [${TOKEN}`, `${TOKEN}: 1\n${TOKEN}: 2`]) {
      expect(JSON.stringify(fields(line))).not.toContain(TOKEN.slice(0, 8));
    }
  });
});

describe('a text of 1 MB', () => {
  const fill = (part: string): string => part.repeat(Math.floor(1_000_000 / part.length));

  it.each([
    ['spaces in a value', `a: b${fill(' ')}c`],
    ['quotes', `a: '${fill("''")}`],
    ['colons', `a: ${fill('b:')}`],
    ['blank lines', `a: b\n${fill('\n')}`],
    ['nested lines', `a:\n${fill('  b\n')}`],
    ['spaces before a tab', `a:\n${fill(' ')}x`],
    ['a list that never closes', `a: [${fill('b, ')}`],
    ['spaces in a list', `a: [b${fill(' ')}`],
    ['open quotes in a list', `a: ["${fill('", "')}`],
  ])('of frontmatter is read quickly: %s', (_name, text) => {
    const start = processorTime();
    fields(text);
    expect(processorTime() - start).toBeLessThan(timeLimit(2_000));
  });

  it.each([
    ['closing brackets', fill(']')],
    ['lists', `{"a":[${fill('[],')}1]}`],
    ['numbers', `{"a":[${fill('0,')}1]}`],
    ['errors', fill('} ,')],
  ])('of JSON is read quickly: %s', (_name, text) => {
    const start = processorTime();
    readStrictJson(text);
    expect(processorTime() - start).toBeLessThan(timeLimit(3_000));
  });
});
