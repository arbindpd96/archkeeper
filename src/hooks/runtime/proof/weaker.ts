import { BRAND } from '../../../core/brand.js';
import { LANGUAGE_FILES, type LanguageTests } from '../../../core/language-files.js';
import { counted } from '../../../core/text.js';
import { projectText } from '../../../system/project.js';
import { DIFF, gitAbout, type WorkChange } from './work-change.js';

const TEST_FILE =
  /(?:^|\/)(?:tests?|__tests__|specs?)\/|\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]*\.py$|_test\.py$/;
/** Whether a file holds tests, by its name. */
export const isTestFile = (file: string): boolean => TEST_FILE.test(file) || languageOf(file) !== undefined;
const LOCK_FILE =
  /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|(?:yarn|bun|uv|poetry|Cargo)\.lock|go\.sum|[^/]*\.snap)$/;
/** Past this many changed lines few people still read with care. */
const LARGE = 400;
/** Past this many lines the exact number no longer matters. */
const ENOUGH_LINES = 10 * LARGE;
/** Past this no further new file is read: reading them all could take longer than the line is worth. */
const MOST_CHARACTERS = 4_000_000;
const FEWER_ASSERTIONS = -3;

// What one line of a test file can hold, in TypeScript, JavaScript and Python. Language files add words of others.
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

const linesIn = (text: string): string[] => (text.includes('\0') ? [] : text.replace(/\n$/, '').split('\n'));

type FileLines = readonly [lines: string[] | undefined, file: string];

// The lines of each new file: none for one that is not text, and undefined for one that was not read.
function* linesOfEach(projectDir: string, files: readonly string[]): Generator<FileLines> {
  let characters = 0;
  for (const file of files) {
    const text = characters > MOST_CHARACTERS ? undefined : projectText(projectDir, file);
    characters += text?.length ?? 0;
    yield [text === undefined ? undefined : linesIn(text), file];
  }
}

/** How tests look in the language whose test file this is; undefined where no language file says so. */
function languageOf(file: string): LanguageTests | undefined {
  const languages = Object.values(LANGUAGE_FILES);
  return languages.find(({ tests }) => tests.endWith.some((end) => file.endsWith(end)))?.tests;
}

function namesIn(text: string, language: LanguageTests | undefined): (keyof Counts)[] {
  const words: { readonly [name in keyof Counts]?: readonly string[] | undefined } = {
    tests: language?.start,
    skipped: language?.skip,
  };
  // A test that somebody turned into a comment is gone.
  const code = text.replace(/\/\/.*/, '');
  return NAMES.filter(
    (name) => PATTERNS[name].test(text) || words[name]?.some((word) => code.includes(word)) === true,
  );
}

function countChanged(counts: Counts, diff: string): void {
  let language: LanguageTests | undefined;
  for (const line of diff.split('\n')) {
    // `diff --git a/x_test.go b/x_test.go`, with quotes around a name that has an accent.
    if (line.startsWith('diff ')) language = languageOf(line.replace(/^.* |"$/g, ''));
    else if (/^(?:\+(?!\+\+)|-(?!--))/.test(line)) {
      for (const name of namesIn(line.slice(1), language)) counts[name] += line.startsWith('+') ? 1 : -1;
    }
  }
}

// A new file cannot be weaker than before. But a test that moved into it is still there, so it counts for the sums.
function countsOf(change: WorkChange): Counts {
  const counts: Counts = { tests: 0, skipped: 0, expectedToFail: 0, only: 0, alwaysTrue: 0, assertions: 0 };
  countChanged(counts, gitAbout(change.git, `${DIFF} -U0`, change.tracked.filter(isTestFile)) ?? '');
  for (const [lines, file] of linesOfEach(change.projectDir, change.untracked.filter(isTestFile))) {
    if (counts.tests >= 0 && counts.assertions >= 0) break;
    // What is missing may stand in a file that was not read.
    if (lines === undefined) return { ...counts, tests: 0, assertions: 0 };
    const names = lines.flatMap((line) => namesIn(line, languageOf(file)));
    for (const name of names) if (name === 'tests' || name === 'assertions') counts[name] += 1;
  }
  return counts;
}

/** What the line says of each count that grew: of one, and of several. */
const MORE: readonly (readonly [name: keyof Counts, one: string, many?: string])[] = [
  ['skipped', 'test skipped', 'tests skipped'],
  ['expectedToFail', 'test marked as expected to fail', 'tests marked as expected to fail'],
  ['only', '"only" left in, so the other tests do not run'],
  ['alwaysTrue', 'assertion that can never fail', 'assertions that can never fail'],
];

function partsOf(counts: Counts): string[] {
  const { tests, assertions } = counts;
  const grown = MORE.filter(([name]) => counts[name] > 0);
  const more = grown.map(([name, one, many = one]) => counted(counts[name], one, many));
  if (tests < 0) return [counted(-tests, 'test fewer', 'tests fewer'), ...more];
  return assertions <= FEWER_ASSERTIONS ? [...more, `${String(-assertions)} assertions fewer`] : more;
}

/** A line for the person when the change leaves the tests weaker; it states counts and is no verdict. */
export function weakerLine(change: WorkChange): string | undefined {
  const parts = partsOf(countsOf(change));
  if (parts.length === 0) return undefined;
  return `${BRAND.displayName}: in the tests this change has ${parts.join(', ')}. Look at them before you accept it.`;
}

// How many lines were added to these tracked files and how many removed; NaN where git cannot say. One without a count
// is as in HEAD, such as a staged change that was put back by hand.
function changedLines(change: WorkChange, files: readonly string[]): number[] {
  const counts = change.counts();
  return files.flatMap((file) => (counts === undefined ? [NaN] : (counts.get(file) ?? [])));
}

interface Size {
  readonly files: number;
  readonly lines: number;
  /** False when there may be more lines: git could not say, or a file is no text or was not read. */
  readonly isAll: boolean;
}

const isNoLock = (file: string): boolean => !LOCK_FILE.test(file);

/** How large a change is, the lines of new files included; lock files are left out unless `isCounted` says else. */
export function sizeOf(change: WorkChange, isCounted = isNoLock): Size {
  const tracked = change.tracked.filter(isCounted);
  const added = change.untracked.filter(isCounted);
  const known = changedLines(change, tracked);
  let lines = known.reduce((total, count) => total + (count || 0), 0);
  let isAll = !known.includes(NaN);
  for (const [found] of linesOfEach(change.projectDir, added)) {
    // An empty file still has one line, so only one that is not text or was not read has none.
    const count = found?.length ?? 0;
    isAll &&= count > 0 && lines <= ENOUGH_LINES;
    if (lines > ENOUGH_LINES) break;
    lines += count;
  }
  return { files: tracked.length + added.length, lines, isAll };
}

/** A line for the person when the change is larger than most people read with care. */
export function largeLine(change: WorkChange): string | undefined {
  const { files, lines, isAll } = sizeOf(change);
  if (lines <= LARGE) return undefined;
  return `${BRAND.displayName}: this change is ${isAll ? '' : 'at least '}${String(lines)} lines in ${counted(files, 'file')}. Few people read more than ${String(LARGE)} lines with care: ask Claude to commit it in parts you can read one by one.`;
}
