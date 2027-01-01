import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { audited } from './doctor-audit-helpers.js';
import { timesReference } from './time-limit.js';

const RULE = '.claude/rules/a.md';
const LONG = 'Line.\n'.repeat(200);
const EVERY_SESSION = `MEM-12 warn ${RULE}:-`;
/** Strict on Linux, where CI runs every test, and twice as much elsewhere, since the ratio differs between systems. */
const MOST_TIMES_REFERENCE = process.platform === 'linux' ? 5 : 10;

/** What doctor says of a rule of 200 lines, which it finds too long only where the rule loads in every session. */
function about(frontmatter: string): string[] {
  return audited({ 'src/a.ts': '', [RULE]: `---\n${frontmatter}\n---\n${LONG}` });
}

describe('a rule that loads only for some files', () => {
  it.each([
    ['a plain key', 'paths: "src/**"'],
    ['a key in double quotes', '"paths": "src/**"'],
    ['a key in single quotes', "'paths': 'src/**'"],
    ['a list on one line', 'paths: ["src/**", "*.ts"]'],
    ['a list over several lines', 'paths:\n  - "src/**"\n  - "*.ts"'],
    ['a list in brackets over several lines', 'paths: [\n  "src/**",\n  "*.ts"\n  ]'],
    ['a comment behind the key', 'paths: # the code\n  - "src/**"'],
    ['globs with commas and no quotes', 'paths: src/**, *.ts'],
    ['a quoted glob that holds a comma and a star', 'paths: ["src/{a, *b}.ts"]'],
    ['a comment that shows a bare glob', 'paths: ["src/**"] # not [*.py]'],
    ['an alias with its anchor', 'all: &all "src/**"\npaths: [*all]'],
    ['a block of text with bold words', 'paths: "src/**"\nnotes: |\n  - *Short* words'],
    ['a key that is commented out', 'paths:\n  - "src/**"\n#paths: *.py'],
    ['a comment indented with a tab', 'paths:\n  - "src/**"\n\t# the code'],
    ['bold words in a text over two lines', 'description: some words\n  - *bold* ones\npaths: "src/**"'],
    ['bold words in a quoted text', 'description: "some words\n  - *bold* ones"\npaths: "src/**"'],
    ['a block of text under a key of two words', 'my notes: |\n  - *Short* words\npaths: "src/**"'],
    ['Windows line ends', 'paths: "src/**"\r\nname: a\r'],
  ])('is not counted for every session with %s', (_name, frontmatter) => {
    expect(parse(frontmatter)).toHaveProperty('paths');
    expect(about(frontmatter)).toEqual([]);
  });
});

describe('a rule that loads in every session', () => {
  it.each([
    ['a bare glob', 'paths: *.py', 2],
    ['a bare glob in brackets', 'paths: [*.py]', 2],
    ['a bare glob behind another one', 'paths: ["src/**", *.py]', 2],
    ['a bare glob in brackets over several lines', 'paths: [\n  "src/**",\n  *.py\n  ]', 4],
    ['a bare glob in a list', 'paths:\n  - "src/**"\n  - *.py', 4],
    ['a bare glob behind a quoted key', '"paths": *.py', 2],
    ['a bare glob and an & in another key', 'description: R&D rules\npaths: *.py', 3],
    ['a tab', 'paths:\n\t- "src/**"', 3],
    ['a bare glob in another key', 'globs:\n  - *.py\npaths: "src/**"', 3],
  ])('is counted and reported with %s, which is invalid YAML', (_name, frontmatter, at) => {
    expect(() => parse(frontmatter) as unknown).toThrow();
    expect(about(frontmatter)).toEqual([EVERY_SESSION, `MEM-22 warn ${RULE}:${String(at)}`]);
  });

  it.each([
    ['no value', 'paths:'],
    ['only a comment', 'paths: # later'],
    ['an empty list', 'paths: []'],
    ['an empty text', 'paths: ""'],
    ['null', 'paths: null'],
    ['the key inside another one', 'meta:\n  paths: "src/**"'],
  ])('is counted with %s', (_name, frontmatter) => {
    expect(about(frontmatter)).toEqual([EVERY_SESSION]);
  });
});

it('notes a rule with a quoted key whose folder is gone', () => {
  expect(about('"paths": "gone/**"')).toEqual([`MEM-15 info ${RULE}:2`]);
});

it.each([
  ['spaces', 'paths: [', ' '],
  ['stars', 'paths: [', '*'],
  ['brackets', 'paths: [', '['],
  ['stars with spaces', 'paths: [', ' *'],
  ['lines', 'paths: [', '\n '],
  ['comment signs behind a glob', 'paths: "a"', ' #'],
  ['comment signs in a list', 'paths:\n  - "a"', ' #'],
])('reads a very long run of %s in time', (_name, start, run) => {
  const text = `---\n${start}${run.repeat(60_000)}\u2028x\n---\nBody.\n`;
  const times = timesReference(() => audited({ [RULE]: text }));
  const meaning = 'times the fixed work of test/time-limit.ts; past the limit, doctor got slower';
  expect(times, meaning).toBeLessThan(MOST_TIMES_REFERENCE);
});
