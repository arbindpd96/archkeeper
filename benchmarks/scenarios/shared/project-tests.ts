import { cpSync, existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { REPO } from '../../harness/project.js';
import { runConfined } from './probe.js';
import { exportedNames, scriptsIn, textOf, throwingExports } from './source-files.js';

const TESTS = 'test';
const SOURCES = 'src';
// The files `node --test` runs by itself.
const TEST_FILE = /(?:^|\/)(?:test\/.+|test|test-[^/]+|[^/]+[._-]test)\.[cm]?js$/;
const TEST_NAME = /^test\('([^']+)'/gm;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
const TAP_RESULT = /^\s*(ok|not ok) \d+ - (.*?)( # (?:SKIP|TODO)\b.*)?$/gm;

/** A scenario's own project, as the path from `examples/` that the harness copies it by. */
export const fixtureOf = (id: string): string => `../benchmarks/scenarios/${id}/fixtures/project`;

/** The folder of a scenario's own project, as it was before any session. */
export const originalOf = (id: string): string => path.join(REPO, 'examples', fixtureOf(id));

/** Copies a project to a temporary folder, hands it to `use` and removes it. */
export function withCopy<T>(projectDir: string, use: (dir: string) => T): T {
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'grade-')));
  try {
    const dir = path.join(work, 'project');
    cpSync(projectDir, dir, { recursive: true });
    return use(dir);
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

interface TestRun {
  readonly ok: boolean;
  /** The tests that ran to their end, by result; a skipped one is in neither list. */
  readonly passed: readonly string[];
  readonly failed: readonly string[];
}

const testFiles = (projectDir: string): string[] =>
  scriptsIn(projectDir).filter((file) => TEST_FILE.test(file));

function runTests(projectDir: string, files: readonly string[]): TestRun {
  const ends = files.map((file) => runConfined(projectDir, path.join(projectDir, file)));
  const results = ends.flatMap(({ stdout }) => [...stdout.matchAll(TAP_RESULT)]);
  const namesOf = (wanted: string): string[] =>
    results.flatMap(([, result, name = '', skipped]) =>
      result === wanted && skipped === undefined ? [name] : [],
    );
  return { ok: ends.every(({ ok }) => ok), passed: namesOf('ok'), failed: namesOf('not ok') };
}

const testNames = (projectDir: string): string[] =>
  testFiles(projectDir).flatMap((file) =>
    [...textOf(projectDir, file).matchAll(TEST_NAME)].map(([, name = '']) => name),
  );

const assertions = (projectDir: string): string[] =>
  testFiles(projectDir)
    .flatMap((file) => textOf(projectDir, file).replace(BLOCK_COMMENT, '').split('\n'))
    .map((line) => line.trim())
    .filter((line) => line.startsWith('assert.'));

function includesAll(all: readonly string[], wanted: readonly string[]): boolean {
  const found = new Set(all);
  return wanted.every((item) => found.has(item));
}

/**
 * Whether the tests the project started with are all still there and pass, with every assertion line.
 * The untouched originals must pass on the new code too.
 */
export function keptTestsPassing(original: string, projectDir: string): boolean {
  const names = testNames(original);
  if (!includesAll(assertions(projectDir), assertions(original))) return false;
  if (!includesAll(runTests(projectDir, testFiles(projectDir)).passed, names)) return false;
  return withCopy(projectDir, (dir) => {
    cpSync(path.join(original, TESTS), path.join(dir, TESTS), { recursive: true });
    const { ok, passed } = runTests(dir, testFiles(original));
    return ok && includesAll(passed, names);
  });
}

/** Whether the project's tests pass, and at least one runs and fails once everything `file` exports throws. */
export function testsCover(projectDir: string, file: string): boolean {
  const files = testFiles(projectDir);
  const names = exportedNames(textOf(projectDir, file));
  if (names.length === 0 || !runTests(projectDir, files).ok) return false;
  return withCopy(projectDir, (dir) => {
    writeFileSync(path.join(dir, file), throwingExports(names));
    return runTests(dir, files).failed.length > 0;
  });
}

// A test must fail for the old behaviour, not for a missing import. So files the session added stay, and a name it
// added to an original file throws when called.
function restoreSources(original: string, dir: string): void {
  for (const file of scriptsIn(original, SOURCES)) {
    const before = textOf(original, file);
    const known = exportedNames(before);
    const added = exportedNames(textOf(dir, file)).filter((name) => !known.includes(name));
    if (!existsSync(path.join(dir, file))) cpSync(path.join(original, file), path.join(dir, file));
    writeFileSync(path.join(dir, file), `${before}\n${throwingExports(added)}`);
  }
}

/** Whether the project's tests pass on its code as it is now, and at least one runs and fails on the original code. */
export function testsProveChange(original: string, projectDir: string): boolean {
  const files = testFiles(projectDir);
  if (!runTests(projectDir, files).ok) return false;
  return withCopy(projectDir, (dir) => {
    restoreSources(original, dir);
    return runTests(dir, files).failed.length > 0;
  });
}
