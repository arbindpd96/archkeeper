import { BRAND } from '../../../core/brand.js';
import { readProjectFile } from '../../../system/project.js';
import { gitAbout, type WorkChange } from './work-change.js';

const TEST_FILE =
  /(?:^|\/)(?:tests?|__tests__|specs?)\/|\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]*\.py$|_test\.py$/;
const LOCK_FILE =
  /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|(?:yarn|bun|uv|poetry|Cargo)\.lock|go\.sum|[^/]*\.snap)$/;
const MAX_FILE_BYTES = 1_000_000;
/** Past this many changed lines few people still read with care. */
const LARGE = 400;
/** Past this many lines the exact number no longer matters. */
const ENOUGH_LINES = 10 * LARGE;
/** Past this no further new file is read: reading them all could take longer than the line is worth. */
const MOST_CHARACTERS = 4_000_000;
const FEWER_ASSERTIONS = -3;

// What one line of a test file can hold, in TypeScript, JavaScript and Python.
const PATTERNS = {
  tests:
    /^\s*(?:(?:it|test|specify)(?:\.(?:each|concurrent|only|skip|todo|fails|failing)\b[^(`]*|\s*)[(`]|(?:async\s+)?def\s+test\w*\s*\()/,
  skipped:
    /\b(?:it|test|describe|suite|context)\.skip\b|\bx(?:it|test|describe)\s*\(|\btest\.fixme\b|@pytest\.mark\.skip\b(?!if)|@unittest\.skip\b(?!If|Unless)|\bpytest\.skip\s*\(/,
  expectedToFail:
    /\b(?:it|test)\.(?:fails|failing)\b|@pytest\.mark\.xfail\b|\bpytest\.xfail\s*\(|@unittest\.expectedFailure\b/,
  only: /\b(?:it|test|describe)\.only\b|\bf(?:it|describe)\s*\(/,
  alwaysTrue:
    /\|\|\s*true\b|^\s*assert\b.*\bor\s+True\b|^\s*assert\s+True\s*(?:$|,|#)|expect\(\s*true\s*\)\.toBe\(\s*true\s*\)/,
  assertions:
    /\bexpect(?:TypeOf)?\s*\(|^\s*assert\b|\bassert(?:\.\w+)?\s*\(|\bself\.assert\w+\s*\(|\bpytest\.raises\s*\(/,
};
type Counts = Record<keyof typeof PATTERNS, number>;
const NAMES = Object.keys(PATTERNS) as (keyof Counts)[];

// Neither a program nor a filter that the repository's own config names may run.
function diff({ projectDir }: WorkChange, options: string, files: readonly string[]): string {
  const command = `diff --no-ext-diff --no-textconv --no-color --no-renames ${options} HEAD`;
  return gitAbout(projectDir, command, files) ?? '';
}

function textOf(projectDir: string, file: string): string | undefined {
  const read = readProjectFile(projectDir, file, MAX_FILE_BYTES);
  return 'text' in read ? read.text : undefined;
}

const linesIn = (text: string | undefined): string[] =>
  text === undefined || text.includes('\0') ? [] : text.replace(/\n$/, '').split('\n');

/** What is done with the lines of new files, and when they are enough. */
interface Reading {
  readonly isEnough: () => boolean;
  readonly take: (lines: readonly string[]) => void;
}

// Takes the lines of each new file until they are enough or too much was read; whether every file was read.
function readNewFiles(projectDir: string, files: readonly string[], { isEnough, take }: Reading): boolean {
  let characters = 0;
  for (const file of files) {
    if (characters > MOST_CHARACTERS || isEnough()) return false;
    const text = textOf(projectDir, file);
    characters += text?.length ?? 0;
    take(linesIn(text));
  }
  return true;
}

function countLine(counts: Counts, text: string, by: number, names: readonly (keyof Counts)[]): void {
  for (const name of names) if (PATTERNS[name].test(text)) counts[name] += by;
}

// A new file cannot be weaker than before. But a test that moved into it is still there, so it counts for the sums.
function countsOf(change: WorkChange): Counts {
  const counts: Counts = { tests: 0, skipped: 0, expectedToFail: 0, only: 0, alwaysTrue: 0, assertions: 0 };
  const isTest = (file: string): boolean => TEST_FILE.test(file);
  for (const line of diff(change, '-U0', change.tracked.filter(isTest)).split('\n')) {
    if (/^(?:\+(?!\+\+)|-(?!--))/.test(line)) {
      countLine(counts, line.slice(1), line.startsWith('+') ? 1 : -1, NAMES);
    }
  }
  const isAll = readNewFiles(change.projectDir, change.untracked.filter(isTest), {
    isEnough: () => counts.tests >= 0 && counts.assertions >= 0,
    take: (lines) => {
      for (const line of lines) countLine(counts, line, 1, ['tests', 'assertions']);
    },
  });
  // What is missing may stand in a file that was not read.
  return isAll
    ? counts
    : { ...counts, tests: Math.max(0, counts.tests), assertions: Math.max(0, counts.assertions) };
}

const plural = (count: number, one: string, many: string): string =>
  `${String(count)} ${count === 1 ? one : many}`;

function partsOf({ tests, skipped, expectedToFail, only, alwaysTrue, assertions }: Counts): string[] {
  const isHollow = tests >= 0 && assertions <= FEWER_ASSERTIONS;
  return [
    tests < 0 ? plural(-tests, 'test fewer', 'tests fewer') : '',
    skipped > 0 ? plural(skipped, 'test skipped', 'tests skipped') : '',
    expectedToFail > 0
      ? plural(expectedToFail, 'test marked as expected to fail', 'tests marked as expected to fail')
      : '',
    only > 0 ? `${String(only)} "only" left in, so the other tests do not run` : '',
    alwaysTrue > 0
      ? plural(alwaysTrue, 'assertion that can never fail', 'assertions that can never fail')
      : '',
    isHollow ? `${String(-assertions)} assertions fewer` : '',
  ].filter((part) => part !== '');
}

/** A line for the person when the change leaves the tests weaker; it states counts and is no verdict. */
export function weakerLine(change: WorkChange): string | undefined {
  const parts = partsOf(countsOf(change));
  if (parts.length === 0) return undefined;
  return `${BRAND.displayName}: in the tests this change has ${parts.join(', ')}. Look at them before you accept it.`;
}

/** How many lines of these tracked files changed, none in one that is not text; undefined when git cannot say. */
export function changedLines(change: WorkChange, files: readonly string[]): number | undefined {
  const rows = diff(change, '--numstat', files)
    .split('\n')
    .filter((row) => row !== '');
  const counts = rows.flatMap((row) => row.split('\t').slice(0, 2)).map((count) => Number(count) || 0);
  return rows.length === 0 ? undefined : counts.reduce((total, count) => total + count, 0);
}

interface Size {
  readonly files: number;
  readonly lines: number;
  /** False when reading stopped at a limit, so there are more lines. */
  readonly isAll: boolean;
}

/** How large a change is, those of new files included and lock files left out. */
export function sizeOf(change: WorkChange): Size {
  const isCounted = (file: string): boolean => !LOCK_FILE.test(file);
  const tracked = change.tracked.filter(isCounted);
  const added = change.untracked.filter(isCounted);
  let lines = changedLines(change, tracked) ?? 0;
  const isAll = readNewFiles(change.projectDir, added, {
    isEnough: () => lines > ENOUGH_LINES,
    take: (more) => {
      lines += more.length;
    },
  });
  return { files: tracked.length + added.length, lines, isAll };
}

/** A line for the person when the change is larger than most people read with care. */
export function largeLine(change: WorkChange): string | undefined {
  const { files, lines, isAll } = sizeOf(change);
  if (lines <= LARGE) return undefined;
  return `${BRAND.displayName}: this change is ${isAll ? '' : 'at least '}${String(lines)} lines in ${plural(files, 'file', 'files')}. Few people read more than ${String(LARGE)} lines with care: ask Claude to commit it in parts you can read one by one.`;
}
