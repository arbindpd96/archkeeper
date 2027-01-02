import { describe, expect, it } from 'vitest';
import { type Declaration, declarationsIn } from '../src/hooks/runtime/duplicates/declarations.js';
import { type Language, tokenize } from '../src/hooks/runtime/duplicates/functions.js';

const read = (source: string, language: Language = 'js'): Declaration[] =>
  declarationsIn(source, tokenize(source, language), language);
const found = (source: string, language?: Language): string[] =>
  read(source, language).map(({ name, line, text }) => `${name} ${String(line)} ${text}`);

describe('the declarations the lookup list shows of TypeScript', () => {
  it.each([
    [
      'a function',
      'export function add(a: number, b = 2): number {\n  return a + b;\n}',
      'add 1 export function add(a: number, b = 2): number',
    ],
    ['an async generator', 'async function* load<T>(a: T) {}', 'load 1 async function* load<T>(a: T)'],
    ['an arrow function', 'const two: Fn = async (a) => a;', 'two 1 const two: Fn = async (a)'],
    [
      'an arrow function with a body',
      'export const run = (a: A): B => {\n};',
      'run 1 export const run = (a: A): B',
    ],
    ['a function expression', 'const run = function (a) { return 1; };', 'run 1 const run = function (a)'],
    [
      'an object return type',
      'function box(): { size: number } {}',
      'box 1 function box(): { size: number }',
    ],
    [
      'a function without a body',
      'declare function ask(a: string): void;',
      'ask 1 declare function ask(a: string): void',
    ],
    [
      'a class',
      'export default abstract class A<T> extends B {}',
      'A 1 export default abstract class A<T> extends B',
    ],
    ['an interface', 'export interface A extends B {\n  c: string;\n}', 'A 1 export interface A extends B'],
    ['a type', "export type A<T> = T | 'b';\nlet c;", 'A 1 export type A<T> = T | "…"'],
    ['an object type', 'type A = {\n  b: string;\n};', 'A 1 type A'],
    ['an enum', 'export const enum A { B }', 'A 1 export const enum A'],
    [
      'an exported constant, without its value',
      "export const KEY: string = 'abc';",
      'KEY 1 export const KEY: string',
    ],
  ])('reads %s', (_name, source, line) => {
    expect(found(source)).toEqual([line]);
  });

  it('reads the methods of a class under its name', () => {
    const source = [
      'class A {',
      '  size = 1;',
      '  constructor(private readonly b: B) {',
      '    if (b) c();',
      '  }',
      '  @Log()',
      '  public static async load(id: string): Promise<A> {}',
      '  protected *each?<T>(a: T) {}',
      '  get name(): string { return d; }',
      '  abstract stop(): void;',
      '}',
    ].join('\n');
    expect(found(source)).toEqual([
      'A 1 class A',
      'constructor 3 A.constructor(private readonly b: B)',
      'load 7 static async A.load(id: string): Promise<A>',
      'each 8 A.each?<T>(a: T)',
      'name 9 get A.name(): string',
      'stop 10 A.stop(): void',
    ]);
    expect(read(source).map(({ member }) => member)).toEqual([false, true, true, true, true, true]);
  });

  it('needs no semicolons', () => {
    const source = [
      'type A = B',
      'type C = { d: string }',
      'export let e',
      'export function f(g: A): A',
      'export function f(g: C): C',
      'export const h = (i: {',
      '  j: A',
      '}): Promise<',
      '  A',
      '> => {}',
      'abstract class K {',
      '  l?: Promise<A>',
      '  constructor() {}',
      '  m(n: A): A',
      '  m(n: C): C',
      '  abstract o(): Promise<',
      '    | A',
      '    | C',
      '  >',
      '  p() {}',
      '}',
    ].join('\n');
    expect(found(source)).toEqual([
      'A 1 type A = B',
      'C 2 type C',
      'e 3 export let e',
      'f 4 export function f(g: A): A',
      'f 5 export function f(g: C): C',
      'h 6 export const h = (i: { j: A }): Promise< A >',
      'K 11 abstract class K',
      'constructor 13 K.constructor()',
      'm 14 K.m(n: A): A',
      'm 15 K.m(n: C): C',
      'o 16 K.o(): Promise< | A | C >',
      'p 20 K.p()',
    ]);
  });

  it.each([
    ['a private member', 'class A {\n  private b() {}\n  #c() {}\n  static #d() {}\n}', ['A 1 class A']],
    [
      'what a function holds',
      'function a() {\n  function b() {}\n  class C { d() {} }\n}',
      ['a 1 function a()'],
    ],
    ['a call in a class', 'class A {\n  b =\n    c(1);\n  d = [\n    e(2),\n  ];\n}', ['A 1 class A']],
    ['a constant of its own file', 'const a = 1;\nlet b = (1 + 2) * 3;', []],
    ['a comment, a string and a template', '/*\nfunction a() {}\n*/\nx(`\nclass B {}\n`);', []],
    ['a class without a name', 'export default class extends B {}', []],
    [
      'words that are no declaration',
      'type = 5;\ntype.b();\nasync(c);\nexport { d };\nexport * from "e";',
      [],
    ],
  ])('leaves out %s', (_name, source, lines) => {
    expect(found(source)).toEqual(lines);
  });
});

describe('the declarations the lookup list shows of Python', () => {
  it('reads functions, classes and the methods of a class', () => {
    const source = [
      'def add(a: int, b=2) -> dict[str, int]:',
      '    def inner(): pass',
      'async def load(key=lambda x: x): return 1',
      '@dataclass',
      'class A(B, metaclass=M):',
      '    """def no(self): pass"""',
      '    size: int = 1',
      '    def __init__(self, b): pass',
      '    def __repr__(self): pass',
      '    def __hidden(self): pass',
      '    @property',
      '    async def name(self) -> str:',
      '        def inner(): pass',
      '    if X:',
      '        def sometimes(self): pass',
      'class C: pass',
    ].join('\n');
    expect(found(source, 'py')).toEqual([
      'add 1 def add(a: int, b=2) -> dict[str, int]',
      'load 3 async def load(key=lambda x: x)',
      'A 5 class A(B, metaclass=M)',
      '__init__ 8 A.__init__(self, b)',
      'name 12 async A.name(self) -> str',
      'C 16 class C',
    ]);
  });

  it('leaves out what stands in a comment or a string', () => {
    expect(found('# def a(): pass\n"""\ndef b(): pass\n"""\ndefine = 1\n', 'py')).toEqual([]);
  });
});

describe('the one line of a declaration', () => {
  it('joins arguments over several lines, without comments and the last comma', () => {
    const js =
      'export function add(\n  a: number, // the first\n  { b, c }: {\n    b: string;\n  },\n): number {}';
    expect(found(js)).toEqual(['add 1 export function add(a: number, { b, c }: { b: string; }): number']);
    const py = 'def add(\n    a,  # the first\n    b={"c": 1},\n    *,\n    d=None,\n):\n    pass\n';
    expect(found(py, 'py')).toEqual(['add 1 def add(a, b={"…": 1}, *, d=None)']);
  });

  it.each<[string, Language, string, string]>([
    ['a default', 'py', 'def a(b="pass word", c=\'x\'): pass', 'def a(b="…", c="…")'],
    [
      'a longer default',
      'js',
      'function a(b = c || "pw", d = ["pw", "pw"]) {}',
      'function a(b = c || "…", d = ["…", "…"])',
    ],
    ['a default with a comma', 'py', 'def a(b=lambda c, d: "pw"): pass', 'def a(b=lambda c, d: "…")'],
    [
      'a default with types',
      'js',
      'function a(b = new C<D, E>("pw")) {}',
      'function a(b = new C<D, E>("…"))',
    ],
    [
      'an annotation',
      'py',
      'def a(b: A[str, "two words"]) -> "And more": pass',
      'def a(b: A[str, "…"]) -> "…"',
    ],
    ['a long word', 'js', `function a(b: "${'c'.repeat(17)}") {}`, 'function a(b: "…")'],
    ['a prefixed text', 'py', 'def a(b: A[r"c"]): pass', 'def a(b: A["…"])'],
    ['a type of its own', 'js', 'type A = "b" | "c";', 'type A = "…" | "…"'],
    ['a template', 'js', 'function a(b: `c`, d = `e ${f} g`) {}', 'function a(b: "…", d = "…"f"…")'],
    ['a regular expression', 'js', 'function a(b = /c/) {}', 'function a(b = "…")'],
    ['a text over two lines', 'py', 'def a(b: "two \\\nlines"): pass', 'def a(b: "…"'],
    ['a base class', 'py', 'class A(B, c="d"): pass', 'class A(B, c="…")'],
  ])('shows that a text stands there, and not what it says, in %s', (_name, language, source, text) => {
    expect(read(source, language)[0]?.text).toBe(text);
  });

  it.each<[string, Language, string, string]>([
    ['a type', 'js', 'function a(b: "r" | \'w-x\' = "r") {}', 'function a(b: "r" | \'w-x\' = "…")'],
    ['a type after a default', 'js', 'const a = (b = "c", d: "e") => {};', 'const a = (b = "…", d: "e")'],
    ['an annotation', 'py', 'def a(b=1, c: Literal["r"] = "r"): pass', 'def a(b=1, c: Literal["r"] = "…")'],
  ])('keeps one short word that says what is allowed, in %s', (_name, language, source, text) => {
    expect(read(source, language)[0]?.text).toBe(text);
  });

  it('is cut at 160 characters', () => {
    const name = (length: number): string => `a${'b'.repeat(length - 'def a()'.length)}`;
    expect(read(`def ${name(160)}(): pass`, 'py')[0]?.text).toBe(`def ${name(160)}()`);
    const [cut] = read(`def ${name(161)}(): pass`, 'py');
    expect(cut?.text).toHaveLength(160);
    expect(cut?.text.endsWith('…')).toBe(true);
  });

  it('comes at most 500 times from one file', () => {
    expect(read('def a(): pass\n'.repeat(501), 'py')).toHaveLength(500);
  });

  it('comes from half a file too, as an edit can leave one', () => {
    for (const source of ['export function add(', 'class A {\n  b(', 'class', 'export const', 'type A =']) {
      expect(() => read(source)).not.toThrow();
    }
    for (const source of ['def add(', 'class A', 'class A:\n    def b(', 'async']) {
      expect(() => read(source, 'py')).not.toThrow();
    }
  });
});
