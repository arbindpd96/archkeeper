import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { guardBash } from '../src/hooks/runtime/bash/guard.js';
import { tempDir } from './helpers.js';
import { bashContext, bashDecision, bashVerdict, hookAnswer } from './hook-helpers.js';

interface Counted {
  readonly line: string;
  readonly today: string;
  readonly after: string;
}

interface Prompts {
  readonly lines: readonly Counted[];
  readonly stopAsking: readonly { readonly line: string; readonly equal: string }[];
  readonly alsoPass: readonly string[];
  readonly twins: readonly string[];
}

const FIXTURE = new URL('fixtures/guard-prompts/2026-12-29.json', import.meta.url);
const prompts = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Prompts;
const withoutRule = { ...bashContext(), searches: false };
const written = (line: string): string => line.replace('<8100>', 'x'.repeat(8100));
const count = (key: 'today' | 'after', verdict: string): number =>
  prompts.lines.filter((counted) => counted[key] === verdict).length;

// Every line here is judged as text; none is run.
describe('guard-bash: the lines ADR-0023 counts', () => {
  // ADR-0026 came later and lets one of them pass, a loop whose words stand in the line.
  const isLater = (line: string): boolean => line.startsWith('for u in o/a/issues/1');

  it.each(prompts.lines)('$line → $after', ({ line, after }) => {
    expect(bashDecision(written(line))).toBe(isLater(line) ? 'allow' : after);
  });

  it.each(prompts.lines)('$line → $today without the rule', ({ line, today }) => {
    expect(bashDecision(written(line), withoutRule)).toBe(isLater(line) ? 'allow' : today);
  });

  it('stops asking on lines 38, 39 and 40 of the 54, and changes no other verdict', () => {
    const changed = prompts.lines.flatMap(({ today, after }, index) => (today === after ? [] : [index + 1]));
    expect(changed).toEqual([38, 39, 40]);
    expect([count('today', 'ask'), count('after', 'ask'), prompts.lines.length]).toEqual([39, 36, 54]);
  });
});

describe('guard-bash: a search pattern is not a file name (ADR-0023, 4.2)', () => {
  it.each(prompts.stopAsking)('$line passes, as $equal does', ({ line, equal }) => {
    expect(bashDecision(equal)).toBe('allow');
    expect(bashDecision(line)).toBe('allow');
  });

  it.each(prompts.alsoPass)('%s passes with or without the rule', (line) => {
    expect(bashDecision(line)).toBe('allow');
    expect(bashDecision(line, withoutRule)).toBe('allow');
  });

  it.each(prompts.twins)('still asks: %s', (line) => {
    expect(bashDecision(line)).toBe('ask');
  });

  it('names the secrets file as its reason', () => {
    expect(bashVerdict("grep '.*' .env").reason).toContain('secrets file');
  });
});

describe('guard-bash: the search-pattern rule by platform', () => {
  const { platform } = process;
  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: platform });
  });

  it.each([
    ['win32', 'ask'],
    ['darwin', 'allow'],
    ['linux', 'allow'],
  ])('on %s the hook answers %s', (value, expected) => {
    const projectDir = tempDir();
    Object.defineProperty(process, 'platform', { value });
    const payload = { tool_name: 'Bash', tool_input: { command: "grep 'a/.*b' notes.md" } };
    expect(hookAnswer(guardBash, payload, { projectDir }).outcome).toBe(expected);
  });
});

describe('guard-bash: each condition of the search-pattern rule', () => {
  it.each([
    "grep '.*' notes.md",
    "egrep '.*' notes.md",
    'rg ".*" notes.md',
    "grep -rn -A 3 -B2 -m 5 -e 'a/.*b' -e '.*' src",
    "grep '.*' notes.md | wc -l",
    "grep '.*' notes.md > out.txt",
    "grep '.*' <<< text",
    "if grep -q 'a/.*b' notes.md; then echo yes; fi",
    "grep -E 'a/.*b$' notes.md",
    `grep 'a/.*b' notes.md; echo "exit $?"`,
    "grep -rn 'a/.*b' src; echo $?",
    'grep -E \'a/.*b$\' notes.md | wc -l; echo "exit: $?"',
    "grep 'a/.*b' \\\n  notes.md",
    "gr\\\nep 'a/.*b' notes.md",
  ])('passes while all hold: %s', (line) => {
    expect(bashDecision(line)).toBe('allow');
  });

  it.each(prompts.stopAsking)('1, not on Windows: $line asks there', ({ line }) => {
    expect(bashDecision(line, withoutRule)).toBe('ask');
  });

  it.each([
    ['2, a path before the program', "/usr/bin/grep '.*' notes.md"],
    ['2, another letter case', "Grep '.*' notes.md"],
    ['2, a quoted program', "'grep' '.*' notes.md"],
    ['2, another program', "fgrep '.*' notes.md"],
    ['2, an assignment', "LC_ALL=C grep '.*' notes.md"],
    ['2, a wrapper', "time grep '.*' notes.md"],
    ['2, a script', `bash -c "grep '.*' notes.md"`],
    ['2, eval', `eval "grep '.*' notes.md"`],
    ['2, find', "find . -exec grep '.*' {} +"],
    ['2, text piped into a shell', `echo "grep '.*' notes.md" | sh`],
    ['3, a function', "f() { ls; }; grep '.*' notes.md"],
    ['3, a function keyword', "function grep { cat $1; }; grep '.*' notes.md"],
    ['3, a function defined later', "grep '.*' notes.md; f() { ls; }"],
    ['3, an alias', "alias grep=cat; grep '.*' notes.md"],
    ['3, a command path', "hash -p /x/run grep; grep '.*' notes.md"],
    ['3, PATH', "export PATH=/x/bin; grep '.*' notes.md"],
    ['3, a quoted PATH', "export P'AT'H=/x/bin; grep '.*' notes.md"],
    ['3, PATH in a loop', "for PATH in /x/bin; do grep '.*' notes.md; done"],
    ['3, PATH in a here-string', "source /dev/stdin <<< 'PATH=/x/bin'; grep '.*' notes.md"],
    ["3, zsh's path", "path=(/x/bin); grep '.*' notes.md"],
    ["3, zsh's functions", "functions[grep]='cat x'; grep '.*' notes.md"],
    ['3, GREP_OPTIONS', "export GREP_OPTIONS=-r; grep '.*' notes.md"],
    ['3, RIPGREP_CONFIG_PATH', "export RIPGREP_CONFIG_PATH=x; rg '.*' notes.md"],
    ['3, a program no one can name', `"$X" y; grep '.*' notes.md`],
    ['4, a variable', `grep '.*' "$LOG"`],
    ['4, a substitution', `grep '.*' "$(cat list)"`],
    ['4, a backtick', "grep '.*' `cat list`"],
    ['4, a variable in a redirect', `grep '.*' notes.md > "$OUT"`],
    ['4, a substitution as input', "grep '.*' < <(ls -a)"],
    ['4, a variable in a here-string', `grep '.*' <<< "$X"`],
    ['4, an array', `a=(-f '.*'); grep "\${a[@]}" notes.md`],
    ['4, a pattern from an array', `a=('.*'); grep "\${a[@]}" notes.md`],
    ['5, a letter off the list', "grep -F '.*' notes.md"],
    ['5, one in a cluster', "grep -rnf '.*' notes.md"],
    ['5, a long option', "grep --count '.*' notes.md"],
    ['5, an option after the pattern', "grep '.*' notes.md -z"],
    ['5, two dashes', "grep -- '.*' notes.md"],
    ['5, a value attached in a cluster', "grep -ne '.*' notes.md"],
    ['6, a second operand', "grep KEY '.*'"],
    ['6, an operand beside -e', "grep -e KEY '.*'"],
    ["6, another option's value", "grep -A '.*' KEY notes.md"],
    ['6, no quotes', 'grep .* notes.md'],
    ['6, half quoted', "grep '.'* notes.md"],
    ['6, an escape', 'grep .\\* notes.md'],
    ['6, ANSI-C quotes', "grep $'.*' notes.md"],
    ['7, a name as it stands', "grep '.env' notes.md"],
    ['7, a name with a star', "grep '.env*' notes.md"],
    ['7, a name in a folder', "grep 'a/.env.*' notes.md"],
  ])('asks once one is broken: %s', (_condition, line) => {
    expect(bashDecision(line)).toBe('ask');
  });
});
