import { chmodSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { weakerLine } from '../src/hooks/runtime/proof/weaker.js';
import { lookAt } from '../src/hooks/runtime/proof/work-change.js';
import { isWorkFile } from '../src/hooks/runtime/work-files.js';
import { commitFiles, git } from './helpers.js';
import { messageOf } from './hook-helpers.js';
import { linesOf, project, ran, save, stop } from './hook-turn-helpers.js';
import { processorTime } from './time-limit.js';

const TEST = 'test/total.test.ts';
const PY_TEST = 'tests/test_total.py';
const it3 = (name: string): string => `  it('${name}', () => {\n    expect(${name}).toBe(1);\n  });\n`;
const JS = `describe('total', () => {\n${it3('a')}${it3('b')}${it3('c')}});\n`;
const PY = 'def test_a():\n    assert total() == 1\n\n\ndef test_b():\n    assert total() == 2\n';
const GO =
  'package total\n\nfunc TestA(t *testing.T) {\n\tt.Fatal("a")\n}\n\nfunc TestB(t *testing.T) {\n\tt.Fatal("b")\n}\n';
const line = (parts: string): string =>
  `${BRAND.displayName}: in the tests this change has ${parts}. Look at them before you accept it.`;

/** What the person reads after a test file changed from one text to another, with every check passed. */
function told(file: string, before: string, after: string): unknown {
  const dir = project({ [file]: before });
  save(dir, file, after);
  ran(dir, 'npm test');
  return messageOf(stop(dir));
}

describe('the line about weaker tests', () => {
  it.each([
    ['a removed test', JS.replace(it3('b'), ''), '1 test fewer'],
    ['two removed tests', JS.replace(it3('b'), '').replace(it3('c'), ''), '2 tests fewer'],
    ['a skipped test', JS.replace("it('b'", "it.skip('b'"), '1 test skipped'],
    ['a test that should fail', JS.replace("it('b'", "it.fails('b'"), '1 test marked as expected to fail'],
    [
      'one test alone',
      JS.replace("it('b'", "it.only('b'"),
      '1 "only" left in, so the other tests do not run',
    ],
    [
      'a true assertion',
      JS.replace('expect(b).toBe(1)', 'expect(true).toBe(true)'),
      '1 assertion that can never fail',
    ],
    ['no assertions', JS.replace(/ {4}expect.*\n/g, ''), '3 assertions fewer'],
    [
      'two at once',
      JS.replace(it3('a'), '').replace("it('b'", "it.skip('b'"),
      '1 test fewer, 1 test skipped',
    ],
  ])('names %s', (_what, after, parts) => {
    expect(told(TEST, JS, after)).toBe(line(parts));
  });

  it.each([
    ['a removed test', PY.slice(0, PY.indexOf('def test_b')), '1 test fewer'],
    [
      'xfail',
      PY.replace('def test_b', '@pytest.mark.xfail\ndef test_b'),
      '1 test marked as expected to fail',
    ],
    ['skip', PY.replace('def test_b', '@pytest.mark.skip\ndef test_b'), '1 test skipped'],
    ['or True', PY.replace('== 2', '== 2 or True'), '1 assertion that can never fail'],
  ])('reads Python: %s', (_what, after, parts) => {
    expect(told(PY_TEST, PY, after)).toBe(line(parts));
  });

  it.each([
    ['a removed test', 'total_test.go', GO.slice(0, GO.indexOf('func TestB')), '1 test fewer'],
    [
      'a test turned into a comment',
      'total_test.go',
      GO.replace('func TestB', '// func TestB'),
      '1 test fewer',
    ],
    ['a skip', 'total_test.go', GO.replace('t.Fatal("b")', 't.Skip("later")'), '1 test skipped'],
    [
      'a skip, in a file with an accent',
      'pkg/é_test.go',
      GO.replace('t.Fatal("b")', 't.Skip()'),
      '1 test skipped',
    ],
  ])('reads Go by its language file: %s', (_what, file, after, parts) => {
    expect(told(file, GO, after)).toBe(line(parts));
  });

  it('counts a Go test that moved into a new file as still there, and Go words in Go tests alone', () => {
    const dir = project({ 'total_test.go': GO, [TEST]: `${JS}// func TestB, t.Skip()\n` });
    save(dir, 'total_test.go', GO.slice(0, GO.indexOf('func TestB')));
    save(dir, 'more_test.go', `package total\n\n${GO.slice(GO.indexOf('func TestB'))}`);
    save(dir, TEST, `${JS}// t.Skip(), t.SkipNow()\n`);
    ran(dir, 'go test ./...');
    expect(messageOf(stop(dir))).toBeUndefined();
  });

  it.each([
    [
      'a test moved within its file',
      TEST,
      JS,
      JS.replace(it3('a'), '').replace('});\n});', `});\n${it3('a')}});`),
    ],
    ['a skip in a Go comment', 'total_test.go', GO, GO.replace('t.Fatal("b")', '$& // not t.Skip()')],
    ['a new test', TEST, JS, JS.replace(it3('b'), it3('b') + it3('d'))],
    ['two assertions fewer', TEST, JS, JS.replace(/ {4}expect\([ab]\).*\n/g, '')],
    ['a skip on a condition', PY_TEST, PY, PY.replace('def test_b', '@pytest.mark.skipif(x)\ndef test_b')],
    ['the same words outside a test file', 'src/a.ts', JS, ''],
  ])('says nothing about %s', (_what, file, before, after) => {
    expect(told(file, before, after)).toBeUndefined();
  });

  it('counts a test that moved into a new file as still there', () => {
    const dir = project({ [TEST]: JS });
    save(dir, TEST, JS.replace(it3('b'), ''));
    save(dir, 'test/more/b.test.ts', it3('b'));
    ran(dir, 'npm test');
    expect(messageOf(stop(dir))).toBeUndefined();
  });

  it('says nothing about a missing test that may stand in a new file past 4 MB', () => {
    const dir = project({ [TEST]: JS });
    save(dir, TEST, JS.replace(it3('b'), '').replace("it('c'", "it.skip('c'"));
    for (const name of ['a', 'b', 'c', 'd', 'e']) save(dir, `test/new/${name}.test.ts`, 'x'.repeat(900_000));
    save(dir, 'test/new/f.test.ts', it3('d'));
    ran(dir, 'npm test');
    expect(messageOf(stop(dir))).toBe(line('1 test skipped'));
  });

  it('comes once, and again when the counts differ', () => {
    const dir = project({ [TEST]: JS });
    save(dir, TEST, JS.replace(it3('b'), ''));
    ran(dir, 'npm test');
    expect(messageOf(stop(dir))).toBe(line('1 test fewer'));
    save(dir, 'src/new.ts', 'export {};\n');
    expect(messageOf(stop(dir))).toBeUndefined();
    save(dir, TEST, JS.replace(it3('b'), '').replace(it3('c'), ''));
    expect(messageOf(stop(dir))).toBe(line('2 tests fewer'));
  });

  it('takes no more than in step with the length of a line', () => {
    const took = (blanks: number): number => {
      const dir = project({ [TEST]: JS });
      save(dir, TEST, `${JS}it.only${' '.repeat(blanks)}\n`);
      const change = lookAt(dir).change(isWorkFile);
      if (change === undefined) throw new Error('git could not say what changed');
      const times = [1, 2, 3].map(() => {
        const start = processorTime();
        expect(weakerLine(change)).toBe(line('1 "only" left in, so the other tests do not run'));
        return processorTime() - start;
      });
      return Math.min(...times);
    };
    // Windows counts processor time in steps of 16 ms, and may count none.
    expect(took(60_000)).toBeLessThan(Math.max(3 * took(30_000), 100));
  });

  it('runs no program that the repository names for its diffs', () => {
    const dir = project({ [TEST]: JS, '.gitattributes': '*.ts diff=own\n' });
    save(dir, 'own.sh', `#!/bin/sh\ntouch "${path.join(dir, 'ran')}"\n`);
    chmodSync(path.join(dir, 'own.sh'), 0o755);
    git(dir, 'config', 'diff.own.command', path.join(dir, 'own.sh'));
    git(dir, 'config', 'diff.own.textconv', path.join(dir, 'own.sh'));
    git(dir, 'config', 'diff.external', path.join(dir, 'own.sh'));
    save(dir, TEST, JS.replace(it3('b'), ''));
    ran(dir, 'npm test');
    expect(messageOf(stop(dir))).toBe(line('1 test fewer'));
    expect(existsSync(path.join(dir, 'ran'))).toBe(false);
  });
});

describe('the line about a large change', () => {
  const large = (lines: number | string, files: string): string =>
    `${BRAND.displayName}: this change is ${String(lines)} lines in ${files}. Few people read more than 400 lines with care: ask Claude to commit it in parts you can read one by one.`;

  it('comes past 400 lines, new files counted, once until the next commit', () => {
    const dir = project({ 'src/total.ts': '' });
    save(dir, 'src/total.ts', linesOf(100));
    save(dir, 'src/new/a.ts', linesOf(300));
    ran(dir, 'npm test');
    expect(messageOf(stop(dir))).toBeUndefined();
    save(dir, 'src/new/a.ts', linesOf(301));
    expect(messageOf(stop(dir))).toBe(large(401, '2 files'));
    save(dir, 'src/new/b.ts', linesOf(50));
    expect(messageOf(stop(dir))).toBeUndefined();
    commitFiles(dir, {}, { message: 'one' });
    save(dir, 'src/total.ts', linesOf(500, 'b'));
    ran(dir, 'npm test');
    expect(messageOf(stop(dir))).toBe(large(600, '1 file'));
  });

  it('reads no further new file past 4,000 lines, and says "at least"', () => {
    const dir = project();
    save(dir, 'src/new/a.ts', linesOf(4_001));
    save(dir, 'src/new/b.ts', linesOf(50));
    ran(dir, 'npm test');
    expect(messageOf(stop(dir))).toBe(large('at least 4022', '3 files'));
  });

  it('reads no further new file past 4 MB', () => {
    const dir = project();
    for (const name of ['a', 'b', 'c', 'd', 'e']) save(dir, `src/new/${name}.ts`, 'x'.repeat(900_000));
    save(dir, 'src/new/f.ts', linesOf(500));
    ran(dir, 'npm test');
    expect(messageOf(stop(dir))).toBeUndefined();
  });

  it('counts no lock file and no snapshot', () => {
    const dir = project();
    for (const file of ['package-lock.json', 'app/uv.lock', 'test/a.snap']) save(dir, file, linesOf(500));
    ran(dir, 'npm test');
    expect(messageOf(stop(dir))).toBeUndefined();
  });
});
