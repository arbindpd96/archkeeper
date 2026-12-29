import { describe, expect, it } from 'vitest';
import { functionsIn, type Language } from '../src/hooks/runtime/duplicates/functions.js';
import { profileOf } from '../src/hooks/runtime/duplicates/profile.js';

const found = (source: string, language: Language = 'js'): string[] =>
  functionsIn(source, language).map(({ name, line }) => `${name} ${String(line)}`);

function profileIn(source: string, language: Language = 'js'): ReturnType<typeof profileOf> {
  const [code] = functionsIn(source, language);
  if (code === undefined) throw new Error('no function found');
  return profileOf(code, language);
}

describe('the functions the duplicate checker finds', () => {
  it.each([
    [
      'a declaration',
      'export async function* load<T extends { id: string }>(a: T): T { return a; }',
      ['load 1'],
    ],
    ['an object return type', 'function box(): { size: number } { return { size: 1 }; }\nlet a;', ['box 1']],
    ['arrow functions', 'const one = (a) => a;\nconst two: Fn = async a => { a(); };', ['one 1', 'two 2']],
    ['a function expression', 'const run = function () { return 1; };', ['run 1']],
    ['no method and no nested function', 'class A { b() {} }\nfunction c() { function d() {} }', ['c 2']],
    ['no plain value', 'const a = (1 + 2) * 3;\nconst b = call(() => 1);', []],
    ['nothing in a comment or string', '// function a() {}\n/* function b() {} */\n"function c() {}";', []],
    ['one after a template', 'const a = `${`{`} } function x() {}`;\nfunction b() {}', ['b 2']],
    ['one after a regular expression', 'const a = /[/"`{]/g;\nfunction b() {}', ['b 2']],
  ])('reads %s', (_name, source, names) => {
    expect(found(source)).toEqual(names);
  });

  it('reads Python functions at column 0, with lines past a docstring', () => {
    const source = `"""def no(): pass"""\nclass A:\n    def method(self):\n        pass\n\nasync def load(a: int) -> dict[str, int]:\n    """Loads."""\n    def inner():\n        pass\n    return {a: 1}\n\ndef next_one(): return 1\n`;
    expect(found(source, 'py')).toEqual(['load 6', 'next_one 12']);
  });

  it('reads at most 500 declarations of a file, since each may scan to its end', () => {
    const values = (count: number): string => 'const a = 1;\n'.repeat(count);
    expect(found(`${values(499)}function last() {}`)).toEqual(['last 500']);
    expect(found(`${values(500)}function last() {}`)).toEqual([]);
  });
});

describe('what the duplicate checker compares', () => {
  it('sees no difference in the names of locals, the layout, the types and the comments', () => {
    const left = 'function f(a: string) {\n  const b = a.trim(); // trimmed\n  return b.length;\n}';
    const right = 'const f = (text) => { const cut = text.trim(); return cut.length }';
    expect(profileIn(left)).toEqual(profileIn(right));
  });

  it.each([
    ['const', 'js', `function f(a) {\n${'  const a\n'.repeat(18_000)}}\n`],
    ['lambda', 'py', `def f(a):\n${'  lambda\n'.repeat(18_000)}`],
  ] as const)('reads a body of nothing but %s, which once ran out of stack', (_name, language, source) => {
    expect(profileIn(source, language).nameKeys).toHaveLength(1);
  });
});
