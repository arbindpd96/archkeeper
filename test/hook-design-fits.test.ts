import { describe, expect, it } from 'vitest';
import { answer, hintsIn, isQuiet, projectWith, px, write } from './design-values-helpers.js';
import { writeFiles } from './helpers.js';
import { injectedContext } from './hook-helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

describe('the property a size needs for a hint (v0.3 M4)', () => {
  // Every use has a token of 16px here.
  const USES = {
    $type: 'dimension',
    ...{ space: { md: px(16) }, radius: { card: px(16) }, fontSize: { body: px(16) } },
    ...{ lineHeight: { body: px(16) }, breakpoint: { sm: px(16) }, border: { width: { thick: px(16) } } },
  };

  it.each([
    ['a.css', 'a { padding: 16px }', 'space.md'],
    ['a.css', 'a { margin-inline-start: calc(1em + 16px) }', 'space.md'],
    ['a.css', 'a { row-gap: 16px }', 'space.md'],
    ['a.css', 'a { border-top-left-radius: 16px }', 'radius.card'],
    ['a.css', 'a { font-size: 16px }', 'fontSize.body'],
    ['a.css', 'a { font: 16px/2 serif }', 'fontSize.body'],
    ['a.tsx', "<a style={{ paddingTop: on ? '16px' : 0 }} />", 'space.md'],
    ['a.tsx', "<a style={{ borderRadius: '16px' }} />", 'radius.card'],
    ['a.tsx', "<a style={{ fontSize: '16px' }} />", 'fontSize.body'],
    ['a.tsx', '<a className="md:px-[16px]" />', 'space.md'],
    ['a.tsx', '<a className="gap-x-[16px]" />', 'space.md'],
    ['a.tsx', '<a className="rounded-t-[16px]" />', 'radius.card'],
    ['a.tsx', '<a className="text-[16px]" />', 'fontSize.body'],
    ['a.html', '<a style="padding:16px">', 'space.md'],
    ['a.tsx', '<Box px="16px" />', 'space.md'],
    ['a.tsx', '<Box p="16px" />', 'space.md'],
    ['a.tsx', "<Box m={'16px'} />", 'space.md'],
    ['a.tsx', "<Box sx={{ mt: '16px' }} />", 'space.md'],
    ['a.tsx', "<Box sx={{ px: '16px' }} />", 'space.md'],
  ])('names only a token that the property takes, in %s: %s', (file, text, token) => {
    const [hint, ...others] = hintsIn(write(projectWith(USES), file, text));
    expect(hint?.endsWith(` equals the token "${token}"`), hint).toBe(true);
    expect(others).toEqual([]);
  });

  it.each([
    ['a.css', 'a { width: 16px; min-height: 16px; top: 16px; line-height: 16px; letter-spacing: 16px }'],
    ['a.css', 'a { box-shadow: 0 16px 16px; outline: 16px solid; outline-offset: 16px; border-width: 16px }'],
    ['a.css', 'a { font: 2em/16px serif }'],
    ['a.css', 'a { padding: 0; } @media (min-width: 16px) { b { order: 1 } }'],
    ['a.tsx', '<a className="w-[16px] h-[16px] top-[16px] leading-[16px]" />'],
    ['a.tsx', "<a style={{ padding: 0, width: '16px' }} />"],
    ['a.tsx', "const ICON = { s: '8px', m: '16px', l: '32px' }"],
    ['a.tsx', "<Icon size={{ s: '8px', m: '16px' }} />"],
    ['a.tsx', "const fontSizes = { h1: '32px', p: '16px' }"],
    ['a.tsx', "const p = '16px'; const px = '16px'; const Box = ({ m = '16px' }) => m"],
  ])('gives no hint for any other size, in %s: %s', (file, text) => {
    expect(isQuiet(write(projectWith(USES), file, text))).toBe(true);
  });

  it.each([
    ['heading.lg', 'font-size'],
    ['type.body', 'font-size'],
    ['shape.medium', 'border-radius'],
    ['container.padding', 'padding'],
    ['icon.gap', 'gap'],
    ['text.spacing', 'margin'],
    ['heading.letterSpacing', undefined],
    ['container.width', undefined],
  ])('reads the use of the token %s from its name: %s', (name, property) => {
    const [group = '', last = ''] = name.split('.');
    const dir = projectWith({ [group]: { $type: 'dimension', [last]: px(16) } });
    const hinted = ['padding', 'margin', 'gap', 'border-radius', 'font-size'].filter(
      (one) => !isQuiet(write(dir, 'a.css', `a { ${one}: 16px }`)),
    );
    const spaces = ['padding', 'margin', 'gap'];
    const wanted = property !== undefined && spaces.includes(property) ? spaces : [property];
    expect(hinted).toEqual(wanted.filter((one) => one !== undefined));
  });

  it('gives no hint when only a token of another use has the size', () => {
    const design = { space: { $type: 'dimension', sm: px(8) }, radius: { $type: 'dimension', card: px(12) } };
    expect(isQuiet(write(projectWith(design), 'a.css', 'a { border-radius: 8px; gap: 12px }'))).toBe(true);
  });

  it('names three tokens at most, whatever tokens of another use come before them', () => {
    const radius = { one: px(12), two: px(12), three: px(12) };
    const design = { $type: 'dimension', radius, a: { ...radius, four: px(12) } };
    expect(hintsIn(write(projectWith(design), 'a.css', 'a { gap: 12px }'))[0]).toMatch(
      /equals the token "a\.one" or "a\.two" or "a\.three"$/,
    );
  });
});

describe('what counts in components and HTML (v0.3 M4)', () => {
  it.each([
    ['#3b82f6', '<path fill="#3b82f6" />'],
    ['#3b82f6', "<Line stroke={'#3b82f6'} />"],
    ['#3b82f6', '<a className="hover:bg-[#3b82f6]" />'],
    ['#3b82f6', '<a style="border-top:1px solid #3b82f6">'],
    ['#3b82f6', 'const A = styled.a`\n  background: #3b82f6;\n`;'],
    ['150ms', "<a style={{ transition: 'opacity 150ms' }} />"],
    ['150ms', '<a className="duration-[150ms]" />'],
    ['#3b82f6', '<Box bg="#3b82f6" />'],
    ['#3b82f6', "<Box sx={{ bg: '#3b82f6' }} />"],
  ])('knows %s in a style, class or attribute: %s', (value, text) => {
    const hints = hintsIn(write(projectWith(), 'a.tsx', text));
    expect(hints.map((hint) => hint.split('"')[1])).toEqual([value]);
  });

  it.each([
    ['a link', '<a href="#3b82f6" />'],
    ['a text attribute', '<img alt="The blue #3b82f6 with 12px after 150ms" />'],
    ['an attribute that is no style', '<Stack gap="12px" />'],
    ['text beside an expression', '<p style={{ color: c }}>Use {name}, #3b82f6 and 12px for 150ms, {x}</p>'],
    ['a call', "wait('150ms'); draw('#3b82f6', '12px');"],
  ])('says nothing about %s', (_, text) => {
    expect(isQuiet(write(projectWith(), 'a.tsx', text))).toBe(true);
  });

  it('sees the tags and the property around an Edit that replaces less', () => {
    const dir = projectWith();
    const text = 'Keep a margin: 12px and the color: #3b82f6';
    writeFiles(dir, {
      'a.tsx': `<p>${text}</p>`,
      'b.css': 'a {\n  gap:\n    12px;\n  width:\n    20px;\n}\n',
    });
    expect(isQuiet(answer(dir, { file_path: 'a.tsx', old_string: 'Hi', new_string: text }))).toBe(true);
    expect(hintsIn(answer(dir, { file_path: 'b.css', old_string: '5px', new_string: '12px' }))).toEqual([
      '- "12px" in "b.css:3" equals the token "space.md"',
    ]);
    expect(isQuiet(answer(dir, { file_path: 'b.css', old_string: '5px', new_string: '20px' }))).toBe(true);
  });

  it.each(['emails/receipt.html', 'src/email/Receipt.tsx', 'src/Emails/parts/base.css'])(
    'says nothing about the mail %s, since mail programs know no variables',
    (file) => {
      const text = 'a { color: #3b82f6; }';
      expect(isQuiet(write(projectWith(), file, text))).toBe(true);
      expect(hintsIn(write(projectWith(), file.replace(/emails?/i, 'mailbox'), text))).toHaveLength(1);
    },
  );
});

describe('a definition of tokens over several lines (v0.3 M4)', () => {
  it.each([
    ['a.scss', '$colors: (\n  brand: #3b82f6,\n  "danger": #dc2626,\n);'],
    [
      'a.scss',
      '$all: (\n  color: (\n    brand: rgb(59, 130, 246),\n  ),\n  gap: (\n    md: 12px,\n  ),\n) !default;',
    ],
    ['a.css', ':root {\n  --fade: linear-gradient(\n    #3b82f6,\n    #dc2626\n  );\n}'],
    ['a.less', '@colors: {\n  brand: #3b82f6;\n  border: #dc2626;\n}'],
  ])('says nothing about its values, in %s: %s', (file, text) => {
    expect(isQuiet(write(projectWith(), file, text))).toBe(true);
    expect(hintsIn(write(projectWith(), file, `${text}\na { color: #3b82f6; }`))).toEqual([
      `- "#3b82f6" in "${file}:${String(text.split('\n').length + 1)}" equals the token "color.brand.primary"`,
    ]);
  });

  it.each(['--a:(', '--a:((', '--a:(()', '$a: b(c)', '@a:{', '--a:'])(
    'reads a run of %j in linear time, also before a long bracket',
    (piece) => {
      const dir = projectWith();
      const start = processorTime();
      write(dir, 'a.css', piece.repeat(Math.floor(190_000 / piece.length)));
      write(dir, 'b.css', piece.repeat(1_000) + '()'.repeat(90_000));
      expect(processorTime() - start).toBeLessThan(timeLimit(500));
    },
  );
});

describe('the hints of a longer edit (v0.3 M4)', () => {
  it('puts colours first, gives three at most and says how many more there are', () => {
    const text = 'a { gap: 12px 12px; margin: 20px; padding: 28px; transition: 150ms; color: #dc2626 }';
    const result = write(projectWith(), 'a.css', text);
    expect(hintsIn(result).map((hint) => hint.split('"')[1])).toEqual(['#dc2626', '12px', '20px']);
    expect(injectedContext(result)).toMatch(/\nand 2 more$/);
    const three = write(projectWith(), 'b.css', 'a { gap: 12px 20px 28px }');
    expect(hintsIn(three)).toHaveLength(3);
    expect(injectedContext(three)).not.toContain('more');
  });

  it('answers a large style sheet in time, also after many edits at once', () => {
    const rule = (index: number): string =>
      `.a${String(index)} { color: #3b82f6; gap: 12px; margin: 20px }\n`;
    const rules = Array.from({ length: 3_000 }, (_, index) => rule(index));
    const dir = projectWith();
    writeFiles(dir, { 'a.css': rules.join('') });
    const edits = rules.slice(0, 200).map((text) => ({ old_string: '', new_string: text }));
    const start = processorTime();
    expect(hintsIn(answer(dir, { file_path: 'a.css', edits }))).toHaveLength(3);
    expect(processorTime() - start).toBeLessThan(timeLimit(500));
  });

  it('answers in time for 1,000 edits of a letter that stands everywhere in a large file', () => {
    const dir = projectWith();
    writeFiles(dir, { 'a.css': 'a'.repeat(990_000) });
    const edits = Array.from({ length: 1_000 }, () => ({ old_string: 'b', new_string: 'a' }));
    const start = processorTime();
    expect(isQuiet(answer(dir, { file_path: 'a.css', edits }))).toBe(true);
    expect(processorTime() - start).toBeLessThan(timeLimit(500));
  });

  it.each([
    [10_000, 990_000],
    [10_000, 200_000],
    [980, 990_000],
  ])(
    'answers in time for 20 edits of %i characters that a file of %i nearly holds everywhere, without their lines',
    (length, size) => {
      const dir = projectWith();
      writeFiles(dir, { 'a.css': 'a'.repeat(size) });
      const half = 'a'.repeat(length / 2);
      const edit = { old_string: '', new_string: `${half} #3b82f6 ${half}` };
      const start = processorTime();
      const hints = hintsIn(
        answer(dir, { file_path: 'a.css', edits: Array.from({ length: 20 }, () => edit) }),
      );
      expect(processorTime() - start).toBeLessThan(timeLimit(500));
      expect(hints).toEqual(['- "#3b82f6" in "a.css" equals the token "color.brand.primary"']);
    },
  );

  it('names the line of a long edit in a large file, and of a value in a large new file', () => {
    const line = 'a { width: 1px }\n';
    const text = `${line.repeat(50)}a { color: #3b82f6 }`;
    const dir = projectWith();
    writeFiles(dir, { 'a.css': `${line.repeat(12_000)}${text}\nb {}\n` });
    expect(hintsIn(answer(dir, { file_path: 'a.css', old_string: '', new_string: text }))[0]).toContain(
      '"a.css:12051"',
    );
    expect(hintsIn(write(dir, 'b.css', `${line.repeat(11_000)}${text}`))[0]).toContain('"b.css:11051"');
  });

  it('answers in time for a name that never ends before many colours', () => {
    const text = `${'a'.repeat(90_000)}:${' #3b82f6'.repeat(12_000)}`;
    const dir = projectWith();
    const start = processorTime();
    write(dir, 'a.tsx', text);
    expect(processorTime() - start).toBeLessThan(timeLimit(500));
  });
});
