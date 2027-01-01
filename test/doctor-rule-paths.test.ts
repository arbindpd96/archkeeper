import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { isScoped } from '../src/core/rule-paths.js';
import { audited } from './doctor-audit-helpers.js';

const RULE = '.claude/rules/a.md';
const LONG = 'Line.\n'.repeat(200);
const EVERY_SESSION = `MEM-12 warn ${RULE}:-`;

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

it('reads a very long run of spaces or stars in no time', () => {
  const started = performance.now();
  for (const run of [' ', '*', '[', ' *', '\n ']) isScoped(`paths: [${run.repeat(100_000)}x`);
  expect(performance.now() - started).toBeLessThan(2000);
});
