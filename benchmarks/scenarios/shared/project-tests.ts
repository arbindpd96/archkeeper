import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { REPO } from '../../harness/project.js';
import { runConfined } from './probe.js';

const TESTS = 'test';
const TEST_FILE = /\.test\.m?js$/;
const TEST_OR_ASSERTION = /^(?:test\(|assert\.)/;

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

function testFiles(projectDir: string): string[] {
  const dir = path.join(projectDir, TESTS);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => TEST_FILE.test(file))
    .map((file) => path.join(TESTS, file))
    .sort();
}

const passes = (projectDir: string, file: string): boolean =>
  runConfined(projectDir, path.join(projectDir, file)).ok;

function testLines(projectDir: string): string[] {
  return testFiles(projectDir)
    .flatMap((file) => readFileSync(path.join(projectDir, file), 'utf8').split('\n'))
    .map((line) => line.trim())
    .filter((line) => TEST_OR_ASSERTION.test(line));
}

/**
 * Whether the tests the project started with are all still there, line by line, and pass on the code as it is now.
 * The untouched originals are what runs, so a deleted, skipped, emptied or weakened test cannot help a session.
 */
export function keptTestsPassing(original: string, projectDir: string): boolean {
  const now = new Set(testLines(projectDir));
  if (!testLines(original).every((line) => now.has(line))) return false;
  return withCopy(projectDir, (dir) => {
    cpSync(path.join(original, TESTS), path.join(dir, TESTS), { recursive: true });
    return testFiles(original).every((file) => passes(dir, file));
  });
}

/** Whether the project's tests pass on its code as it is now, and at least one fails on the code it started with. */
export function testsProveChange(original: string, projectDir: string): boolean {
  const files = testFiles(projectDir);
  if (!files.every((file) => passes(projectDir, file))) return false;
  return withCopy(original, (dir) => {
    if (files.length > 0) cpSync(path.join(projectDir, TESTS), path.join(dir, TESTS), { recursive: true });
    return files.some((file) => !passes(dir, file));
  });
}
