import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type LocatedImport, locatedImports } from '../src/core/located-imports.js';
import { memoryImports } from '../src/core/memory-imports.js';
import { processorTime, timeLimit } from './time-limit.js';

function importsIn(text: string): readonly LocatedImport[] {
  const located = locatedImports(text);
  if (located.kind !== 'read') throw new Error(`not read: ${located.reason}`);
  return located.imports;
}

const placesIn = (text: string): (readonly [string, number])[] =>
  importsIn(text).map(({ path, line }) => [path, line]);

describe('locatedImports', () => {
  it.each<readonly [name: string, text: string, places: readonly (readonly [string, number])[]]>([
    ['a link reference definition above an import', '[a]: @x.md\n[b]: y\n\n@x.md', [['x.md', 4]]],
    [
      'definitions between imports',
      '@a.md\n\n[a]: @b.md\n\n@b.md\n\n[b]: z\n\n# @c.md',
      [
        ['a.md', 1],
        ['b.md', 5],
        ['c.md', 9],
      ],
    ],
    ['the same word in a code span above', 'Write `@x.md`\nto load @x.md', [['x.md', 2]]],
    ['the same word in a fence above', '```\n@x.md\n```\n@x.md', [['x.md', 4]]],
    [
      'each repeat of an import',
      '@x.md\n\n@x.md',
      [
        ['x.md', 1],
        ['x.md', 3],
      ],
    ],
    [
      'CRLF line ends',
      '# a\r\n\r\n@x.md\r\n@y.md',
      [
        ['x.md', 3],
        ['y.md', 4],
      ],
    ],
    ['frontmatter and the blank lines after it', '---\nname: a\n---\n\n\n@x.md', [['x.md', 6]]],
    ['a byte-order mark and CRLF frontmatter', '\uFEFF---\r\nname: a\r\n---\r\n\r\n@x.md', [['x.md', 5]]],
    [
      'nested list items',
      '- a\n  - b\n\n    see `@x.md`\n    @x.md\n- @y.md',
      [
        ['x.md', 5],
        ['y.md', 6],
      ],
    ],
    [
      'a tab inside a list item line',
      '- a\n  b\tc @x.md\n  @y.md',
      [
        ['x.md', 2],
        ['y.md', 3],
      ],
    ],
    ['a code span over quoted lines', '> `a\n> @x.md` b\n> @x.md', [['x.md', 3]]],
    [
      'quotes in quotes',
      '> a\n> > b\n> > @x.md\n\n@y.md',
      [
        ['x.md', 3],
        ['y.md', 5],
      ],
    ],
    ['a link whose target repeats the word', '[a](@x.md)\n@x.md', [['x.md', 2]]],
    [
      'an escaped bracket in a link text',
      '[a\\]b\n@x.md](y)\n\n@z.md',
      [
        ['x.md', 2],
        ['z.md', 4],
      ],
    ],
    [
      'what a closed comment leaves',
      '<!-- @x.md\n--> @x.md\n<!-- a --> @y.md',
      [
        ['x.md', 2],
        ['y.md', 3],
      ],
    ],
    ['a path a comment splits', 'a\n\n<!-- a --> @.<!-- b -->env', [['.env', 3]]],
    [
      'an escaped bracket in its own path',
      '@a.md\n\n[@b\\ c.md\\]](x)',
      [
        ['a.md', 1],
        ['b c.md]', 3],
      ],
    ],
  ])('gives the line of an import after %s', (_name, text, places) => {
    expect(placesIn(text)).toEqual(places);
  });

  it.each([
    ['@AGENTS.md.', 'AGENTS.md.', '@AGENTS.md.'],
    ['**@AGENTS.md** x', 'AGENTS.md', '@AGENTS.md**'],
    ['@docs\\guide.md', 'docs', '@docs\\guide.md'],
    ['@my\\_file.md x', 'my', '@my\\_file.md'],
    ['@Design\\ Docs/a.md#rules x', 'Design Docs/a.md', '@Design\\ Docs/a.md#rules'],
    ['@Design Docs/a.md', 'Design', '@Design'],
  ])('gives the word %j as written beside the path Claude Code reads', (text, path, raw) => {
    expect(importsIn(text)).toEqual([{ path, raw, line: 1, offset: text.indexOf('@') }]);
  });

  it('gives both paths Claude Code reads at one word of a list item', () => {
    expect(placesIn('- @a.md*b*')).toEqual([
      ['a.md*b*', 1],
      ['a.md', 1],
    ]);
  });

  it.each([
    [
      'escaped and plain brackets in one path',
      '@docs/x.md\n\n[see @a[b]c\\]d.md](u)',
      '@a[b]c\\]d.md](u)',
      3,
    ],
    ['the same path before it', '@b].md\n\n[\\] @b\\].md](u)', '@b\\].md](u)', 3],
    ['a later line of its link text found', '@x\n\n[@a\\]-\nb](u)', '@a\\]-', 3],
    ['regex characters in the path', '@x\n\n[\\] @a.(b)+\\]](u)', '@a.(b)+\\]](u)', 3],
  ])('finds an import marked unescaped, with %s', (_name, text, raw, line) => {
    expect(importsIn(text).at(-1)).toMatchObject({ raw, line, offset: text.lastIndexOf('@') });
  });

  it('gives an import it cannot place its own text and line, never the import before it', () => {
    const text = '@docs/x.md\n\n[a\\]b\n`@b]c.md`\n@b\\]c.md\n\\] @zz\\]](u)\n\n@y.md';
    const imports = importsIn(text);
    expect(imports[0]).toEqual({ path: 'docs/x.md', raw: '@docs/x.md', line: 1, offset: 0 });
    expect(imports.at(-1)).toMatchObject({ path: 'y.md', offset: text.indexOf('@y') });
    for (const { path, raw, line } of imports.slice(1, -1)) {
      expect(raw.replaceAll('\\', '')).toContain(`@${path.slice(0, 2)}`);
      expect(line).toBeGreaterThan(2);
    }
  });

  it('gives each import its offset in the whole file with LF line ends', () => {
    const text = '\uFEFF---\r\nname: a\r\n---\r\n@Design a @Design Docs/x.md';
    const lf = text.replaceAll('\r\n', '\n');
    expect(importsIn(text).map(({ path, offset }) => [path, offset])).toEqual([
      ['Design', lf.indexOf('@')],
      ['Design', lf.lastIndexOf('@')],
    ]);
  });

  it('reads the body under a paths glob, where only a rule loads it later', () => {
    expect(placesIn('---\npaths:\n  - "src/*.ts"\n  - **/*.py\n---\n@x.md')).toEqual([['x.md', 6]]);
  });

  it('reads a file without imports as holding none', () => {
    expect(locatedImports('Rules.\n')).toEqual({ kind: 'read', imports: [] });
    expect(locatedImports('')).toEqual({ kind: 'read', imports: [] });
  });

  it('says a file over 4 MiB is skipped for its size', () => {
    expect(locatedImports(`@x.md\n${'a'.repeat(4_194_304)}`)).toEqual({
      kind: 'skipped',
      reason: 'size',
      line: 1,
    });
  });

  it('says a NUL in a relative import skips the file, at its line', () => {
    expect(locatedImports('@x.md\n@/a\0b\n@a\0b.md')).toEqual({ kind: 'skipped', reason: 'nul', line: 3 });
  });

  it('cannot tell for a NUL in an absolute import only, which Claude Code may drop first', () => {
    expect(locatedImports('@x.md\n@//a\0b')).toEqual({ kind: 'unanalysed', reason: 'nul', line: 2 });
  });

  it.each([
    ['work', `@x.md ${'*a '.repeat(20_000)}`],
    ['depth', `${'> '.repeat(65)}@x.md`],
    ['work', '*a '.repeat(20_000)],
  ])('keeps the kit limit it met apart: %s', (reason, text) => {
    expect(locatedImports(text)).toEqual({ kind: 'unanalysed', reason, line: 1 });
  });

  it.each([
    ['a flow list on the value', 'name: a\npaths: &x [*x]', 3],
    ['a flow list inside the value', 'paths: [a, &b [c, {d: *b}]]', 2],
    ['a block list on the value', 'paths: &x\n  - a\n  - *x', 4],
    ['a block list inside the value', 'paths:\n  - &a\n    - *a\n  - b', 4],
    ['a quoted key', '"paths": &x [ "]", *x]', 2],
  ])('cannot tell under a paths value that nests itself: %s', (_name, yaml, line) => {
    expect(locatedImports(`---\n${yaml}\n---\n@x.md`)).toEqual({
      kind: 'unanalysed',
      reason: 'nested-paths',
      line,
    });
  });

  it.each([
    ['an alias with no anchor', 'paths: **/*.py'],
    ['an alias beside its anchor', 'paths: [&a [b], *a]'],
    ['an alias to a scalar', 'paths: [&a b, *a]'],
    ['an alias after its block node', 'paths:\n  - &a\n    - b\n  - *a'],
    ['a nested node under another key', 'paths: a\nother: &x [*x]'],
    ['a quoted alias', 'paths: &x ["*x", \'*x\']'],
  ])('reads the body under %s', (_name, yaml) => {
    expect(importsIn(`---\n${yaml}\n---\n@x.md`).map(({ path }) => path)).toEqual(['x.md']);
  });

  it('reads the paths memoryImports reads, each at a line that holds its word', () => {
    const piece = fc.constantFrom(
      ...[
        '@a.md',
        '@b\\ c.md',
        ' ',
        '\n',
        '\n\n',
        '\t',
        '- ',
        '> ',
        '1. ',
        '    ',
        '`',
        '```\n',
        '*',
        '**',
        '_',
      ],
      ...[
        '[',
        ']',
        '](x)',
        '[a]: ',
        '<!--',
        '-->',
        '<div>',
        '# ',
        '\\',
        'a',
        '.',
        '***\n',
        '\r\n',
        '~~~\n',
        '=',
      ],
    );
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 30 }), (pieces) => {
        const text = pieces.join('');
        const imports = importsIn(text);
        expect(new Set(imports.map(({ path }) => path))).toEqual(new Set(memoryImports(text)));
        const lines = text.replaceAll('\r\n', '\n').split('\n');
        for (const { raw, line } of imports) expect(lines[line - 1]).toContain(raw);
      }),
      { numRuns: 5_000 },
    );
  });

  const fill = (unit: string, length: number): string => unit.repeat(Math.ceil(length / unit.length));
  // Sizes just under the kit's work limit, so that each text is read and its imports are placed.
  it.each([
    ['code spans beside imports', fill('`a` @b ', 25_000)],
    ['imports in one paragraph', fill('@a ', 200_000)],
    ['list items', fill('- a @b\n', 100_000)],
    ['a list item whose lines hold tabs', `- @a\n${fill('  b\tc @d\n', 11_000)}`],
    ['escaped brackets in link texts', fill('[\\]a @b](x) ', 30_000)],
    ['code spans over quoted lines', fill('> `a\n> b` @c\n', 40_000)],
    ['closed comments', fill('<!-- a --> @b ', 400_000)],
    ['link reference definitions', `${fill('[a]: @b\n', 400_000)}\n@a`],
    ['nested anchors', `---\npaths: ${fill('&a [ ', 1_000_000)}${fill('*b ', 1_000_000)}\n---\n@a`],
    ['anchors on lines', `---\npaths:\n${fill('  - &a\n    - b\n', 1_000_000)}\n---\n@a`],
  ])('places the imports of %s within a second', (_name, text) => {
    const started = processorTime();
    expect(importsIn(text)).not.toEqual([]);
    expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
  });
});
