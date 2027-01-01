import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readBackupBlob } from '../src/cli/backup.js';
import { exactHash } from '../src/core/hash.js';
import { type CommandReport, reportSchema } from '../src/core/report-schema.js';
import { canSymlink, realTemp, tempDir, writeFiles } from './helpers.js';
import { type InitRan, runTokens } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const FILE = 'docs/design/design.tokens.json';
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const number = (value: number): object => ({ $type: 'number', $value: value });
const GOOD = json({ a: number(1) });
const BAD = json({ a: number(1), b: { $type: 'dimension', $value: '16px' } });
const EXPORT = json({ a: number(2), c: number(3) });

/** Forty groups that each hold the next one twice, so that they stand for 2^40 tokens. */
const WIDE = json(
  Object.fromEntries(
    Array.from({ length: 40 }, (_, index) => {
      const next = { $extends: `{g${String(index + 1)}}` };
      return [`g${String(index)}`, index === 39 ? { end: number(1) } : { left: next, right: next }];
    }),
  ),
);

const project = (files: Record<string, string> = {}): string => realTemp({ 'export.json': EXPORT, ...files });
const tokensIn = (dir: string): string => readFileSync(path.join(dir, FILE), 'utf8');

function reportOf({ stdout }: InitRan): CommandReport {
  expect(stdout.trimEnd()).not.toContain('\n');
  return reportSchema.parse(JSON.parse(stdout));
}

describe('tokens validate', () => {
  it('exits 0 and writes nothing when every token passes', async () => {
    const dir = project({ [FILE]: GOOD });
    const { code, stdout } = await runTokens(dir, ['validate']);
    expect(code).toBe(0);
    expect(stdout).toBe('Tokens understood: 1. Problems: 0.\n');
    expect(existsSync(path.join(dir, TEST_BRAND.stateDir))).toBe(false);
  });

  it('names file, line and token of an error, and exits 1', async () => {
    const { code, stdout } = await runTokens(project({ [FILE]: BAD }), ['validate']);
    expect(code).toBe(1);
    expect(stdout).toContain(`${FILE}:8: error: b needs an object with value, unit in $value\n`);
  });

  it('exits 0 with only a warning, and gives the same as one JSON line', async () => {
    const dir = project({ [FILE]: json({ a: { $type: 'string', $value: 'x' } }) });
    const ran = await runTokens(dir, ['validate', '--json']);
    expect(ran.code).toBe(0);
    expect(reportOf(ran)).toMatchObject({
      ...{ command: 'tokens validate', file: FILE, understood: 0, exitCode: 0 },
      problems: [{ path: 'a', line: 2, severity: 'warning' }],
    });
  });

  it('counts a file that is no JSON as one error, with its line', async () => {
    const ran = await runTokens(project({ [FILE]: '{\n  oops\n}' }), ['validate', '--json']);
    expect(ran.code).toBe(1);
    expect(reportOf(ran)).toMatchObject({ problems: [{ line: 2, severity: 'error' }] });
  });

  it('says how to get a token file when there is none', async () => {
    const { code, stderr } = await runTokens(project(), ['validate']);
    expect(code).toBe(1);
    expect(stderr).toContain('design import <file>');
  });

  it('prints names from the file escaped', async () => {
    const dir = project({ [FILE]: json({ '\u001b[2Jx\nError: y': 1 }) });
    const { stdout } = await runTokens(dir, ['validate']);
    expect(stdout.split('\n')).toHaveLength(3);
    expect(stdout).not.toContain('\u001b');
  });
});

describe('tokens import', () => {
  it('shows the plan, asks, and writes with a backup', async () => {
    const dir = project({ [FILE]: json({ a: number(1), hand: number(9) }) });
    const ran = await runTokens(dir, ['import', 'export.json'], { interactive: true, answers: [true] });
    expect(ran.code).toBe(0);
    expect(ran.asked).toEqual(['Apply this plan?']);
    const [plan = ''] = ran.transcript.split('[? ');
    expect(plan).toMatch(/Added \(1\):\n {2}c\nChanged \(1\):\n {2}a\nKept[^\n]*\(1\):\n {2}hand\n/);
    expect(JSON.parse(tokensIn(dir))).toEqual({ a: number(2), hand: number(9), c: number(3) });
    const backup = /Backup: (\S+)/.exec(ran.stdout)?.[1] ?? '';
    const before = json({ a: number(1), hand: number(9) });
    expect(readBackupBlob(dir, backup, exactHash(before)).toString()).toBe(before);
  });

  it('creates the file where there is none', async () => {
    const dir = project();
    const ran = await runTokens(dir, ['import', 'export.json', '--yes', '--json']);
    expect(ran.code).toBe(0);
    expect(reportOf(ran)).toMatchObject({
      ...{ command: 'tokens import', changes: { added: ['a', 'c'] }, understood: 2 },
      ...{ applied: { changed: true }, exitCode: 0 },
    });
    expect(tokensIn(dir)).toBe(EXPORT);
  });

  it.each([[false], [undefined]])('writes nothing after the answer %s', async (answer) => {
    const dir = project({ [FILE]: GOOD });
    const { code, stdout } = await runTokens(dir, ['import', 'export.json'], {
      interactive: true,
      answers: [answer],
    });
    expect(code).toBe(1);
    expect(stdout).toContain('Nothing was written');
    expect(tokensIn(dir)).toBe(GOOD);
  });

  it.each([[[]], [['--json']]])('refuses without a terminal and without --yes %j', async (flags) => {
    const dir = project({ [FILE]: GOOD });
    const { code, stderr } = await runTokens(dir, ['import', 'export.json', ...flags]);
    expect(code).toBe(1);
    expect(stderr).toContain('--yes');
    expect(tokensIn(dir)).toBe(GOOD);
  });

  it('writes nothing when the token file changes while it asks', async () => {
    const dir = project({ [FILE]: GOOD });
    const { code, stderr } = await runTokens(dir, ['import', 'export.json'], {
      interactive: true,
      answers: [true],
      whileAsking: () => {
        writeFileSync(path.join(dir, FILE), BAD);
      },
    });
    expect(code).toBe(1);
    expect(stderr).toContain('changed');
    expect(tokensIn(dir)).toBe(BAD);
  });

  it('writes nothing when a token file appears while it asks', async () => {
    const dir = project();
    const { code } = await runTokens(dir, ['import', 'export.json'], {
      interactive: true,
      answers: [true],
      whileAsking: () => {
        writeFiles(dir, { [FILE]: GOOD });
      },
    });
    expect(code).toBe(1);
    expect(tokensIn(dir)).toBe(GOOD);
  });

  it('keeps what it does not understand, exits 2, and validate then exits 1', async () => {
    const dir = project({ 'export.json': BAD });
    const { code, stdout } = await runTokens(dir, ['import', 'export.json', '--yes']);
    expect(code).toBe(2);
    expect(stdout).toContain('error: b needs');
    expect(tokensIn(dir)).toBe(BAD);
    expect((await runTokens(dir, ['validate'])).code).toBe(1);
  });

  it('writes nothing for a dry run, or when nothing changes', async () => {
    const dir = project({ [FILE]: GOOD });
    const dry = await runTokens(dir, ['import', 'export.json', '--dry-run']);
    expect(dry.code).toBe(0);
    expect(dry.stdout).toContain('Dry run');
    expect(tokensIn(dir)).toBe(GOOD);
    const same = await runTokens(dir, ['import', FILE]);
    expect(same.stdout).toContain('Nothing to change.');
    expect(existsSync(path.join(dir, TEST_BRAND.stateDir))).toBe(false);
  });

  it.each<[string, string, string]>([
    ['missing.json', '', 'is not there'],
    ['docs', '', 'is no file'],
    ['big.json', ' '.repeat(4_000_001), 'larger than 4 MB'],
    ['deep.json', '{"a":'.repeat(600) + '{}' + '}'.repeat(600), 'levels deep'],
    ['twice.json', '{"a": {}, "a": {}}', 'twice'],
    ['text.json', 'hello', 'line 1'],
    ['wide.json', WIDE, 'more than the kit reads'],
  ])('refuses %s whole', async (name, text, problem) => {
    const dir = project({ [FILE]: GOOD, ...(text === '' ? {} : { [name]: text }) });
    const { code, stderr } = await runTokens(dir, ['import', name, '--yes']);
    expect(code).toBe(1);
    expect(stderr).toContain(problem);
    expect(tokensIn(dir)).toBe(GOOD);
  });

  it('refuses an export that is not UTF-8', async () => {
    const dir = project();
    writeFileSync(path.join(dir, 'latin.json'), Buffer.from([0x7b, 0xff, 0x7d]));
    expect((await runTokens(dir, ['import', 'latin.json', '--yes'])).stderr).toContain('not UTF-8');
  });

  it('takes a file from outside the project by its path, but follows no link out of it', async () => {
    const outside = path.join(realTemp({ 'export.json': EXPORT }), 'export.json');
    const dir = project();
    expect((await runTokens(dir, ['import', outside, '--dry-run'])).code).toBe(0);
    if (!canSymlink()) return;
    symlinkSync(outside, path.join(dir, 'link.json'));
    symlinkSync(path.dirname(outside), path.join(dir, 'folder'));
    for (const name of ['link.json', 'folder/export.json']) {
      const { code, stderr } = await runTokens(dir, ['import', name, '--yes']);
      expect(code, name).toBe(1);
      expect(stderr, name).toContain('link out of the project');
    }
    expect(existsSync(path.join(dir, FILE))).toBe(false);
  });

  it('neither reads nor writes a token file that is a link', async () => {
    if (!canSymlink()) return;
    const outside = path.join(realTemp({ 'own.json': GOOD }), 'own.json');
    const dir = project();
    mkdirSync(path.join(dir, path.dirname(FILE)), { recursive: true });
    symlinkSync(outside, path.join(dir, FILE));
    for (const args of [['validate'], ['import', 'export.json', '--yes']]) {
      expect((await runTokens(dir, args)).code).toBe(1);
    }
    expect(readFileSync(outside, 'utf8')).toBe(GOOD);
  });

  it('shows a new file in a dry run, and names no flag that it refuses', async () => {
    const { stdout } = await runTokens(project(), ['import', 'export.json', '--dry-run']);
    expect(stdout).toContain('+  "a": {');
    expect(stdout).not.toContain('--verbose');
  });

  it('exits 2 for a token it leaves out, and says why', async () => {
    const dir = project({
      ...{ [FILE]: json({ $type: 'fontWeight', hand: { $value: 1 } }) },
      'export.json': json({ none: { $value: 400 } }),
    });
    const { code, stdout } = await runTokens(dir, ['import', 'export.json', '--yes']);
    expect(code).toBe(2);
    expect(stdout).toContain('would get another type or value in this file (1):\n  none\n');
    expect(tokensIn(dir)).not.toContain('none');
  });

  it('tells which tokens it does not write get a new value', async () => {
    const [one, two] = [1, 2].map(($value) => ({ $type: 'number', $value }));
    const dir = project({
      ...{ [FILE]: json({ brand: one, hand: { $value: '{brand}' }, other: one }) },
      'export.json': json({ brand: two }),
    });
    const { code, stdout } = await runTokens(dir, ['import', 'export.json', '--yes']);
    expect(code).toBe(0);
    expect(stdout).toMatch(
      /Kept as they are in the file \(1\):\n {2}other\n[^\n]*new value[^\n]*\(1\):\n {2}hand\n/,
    );
  });

  it('prints 50 problems and how many more there are, and all of them for validate', async () => {
    const bad = Object.fromEntries(
      Array.from({ length: 60 }, (_, index) => [`t${String(index)}`, { $value: 1 }]),
    );
    const dir = project({ 'export.json': json(bad) });
    const { stdout } = await runTokens(dir, ['import', 'export.json', '--yes']);
    expect(stdout.match(/: error: /g)).toHaveLength(50);
    expect(stdout).toContain('and 10 more; --json lists all');
    expect((await runTokens(dir, ['validate'])).stdout.match(/: error: /g)).toHaveLength(60);
  });

  it('needs a word it knows', async () => {
    const { code } = await runTokens(tempDir(), ['export']);
    expect(code).toBe(1);
  });
});
