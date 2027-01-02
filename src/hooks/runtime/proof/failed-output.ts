/** The codes that colour a terminal's text. */
export const ANSI = new RegExp(String.raw`\x1b\[[0-9;]*[A-Za-z]`, 'g');

// In turn: vitest and jest with two, mocha, node, pytest, go, cargo, rspec, PHPUnit, dotnet, Gradle, Maven. `N` is above zero.
// The first takes the next line with it, which may count only passed tests. `SAYS_FAILED` reads on to the end of a line.
const SUMMARIES = [
  / *Test(?: Files| Suites:) +N failed(?:.*[\r\n]{1,4})?/,
  / *Tests:? +N failed/,
  / +N failing$/,
  /[#ℹ] fail N$/,
  /(?:=+ )?(?:\d+ \w+, )*N (?:failed|errors?)(?:, \d.*)? in [\d.]+s\b/,
  /FAIL\t\S/,
  // With packages named, go ends a failed run so, also when the last package passed.
  /FAIL$(?<=\nFAIL\t[^]*)/,
  /test result: FAILED/,
  /\d+ examples?, N fail/,
  /Tests: \d+, Assertions: \d+, (?:Errors|Failures): N/,
  /Failed! +- |Test summary: total: \d+, failed: N/,
  /\d+ tests? completed, N failed/,
  /\[ERROR\] +Tests run: .*Skipped: \d+$/,
].map(({ source }) => source.replace('N', '[1-9][0-9]*'));
const CLEAN = String.raw`(?<!Snapshots:.*)\d pass(?:ed|ing)|\b0 fail|[Ff]ail\w*:? +0\b|\n(?:OK\b|ok +\t)|BUILD SUCCESS`;
const IS_CLEAN = new RegExp(CLEAN);
const SAYS_FAILED = new RegExp(`\\n(?:${SUMMARIES.join('|')}).*$(?![^]*(?:${CLEAN}))`, 'm');

/** A line that may tell of a failure. */
export const FAILURE_LINE = /fail|error|assert|expected|not ok|✗|×|✖|panic|traceback/i;
// One command, and behind it only such as print no count, so a count is its own. `timeout` stops a run without a word.
// With `-l` and some other options, `ls` prints a number before a name, as in `2025 pass.ts`.
const COUNTS_ALONE =
  /^(?!.*timeout)(?:cd [^;&|<>\n]+&& *)?[^;&|<>(`\n]+(?:2>&1 *)?(?:(?:&&|[;\n])\s*(?:cd|echo|pwd|ls(?![^;&\n]* -[-\w]*[gilnos])|git (?:status|add|diff --stat))\b[^;&|<>(`\n]*)+$/;
const NONE_FAILED = /(?:^ *|[,;] *)0 (?:fail|err)\w*|\b(?:fail|error)\w*:? +0(?=[,;)]|\s*$)/gim;
const PASSED = /\b[1-9]\d* (?:pass(?:ed|ing)?\b|examples?,)|\b(?:pass|passed:|run:) +[1-9]|\nok +\t/i;
const SHOWS_ZERO = /(?:exit\D{0,9}|=|^)0\s*$/im;
// A run that was stopped or ran nothing, a limit not met, and an output that was cut.
const IN_DOUBT =
  /exit\D{0,9}[1-9]|\*{3}|killed|abort|interrupt|timed out|terminated|hangup|segment|not [fmr]|no test|truncated/i;

/** What is printed when only make speaks and it ran nothing, as for a target `test` beside a folder of that name. */
export const MAKE_RAN_NOTHING =
  /^\n*(?:g?make\S*: .*\n+)*g?make\S*: (?:.*is up to date\.|Nothing to be.*)\n+(?:g?make\S*: L.*\n+)*$/;

/**
 * Whether a test run's output ends with a runner's count of failed tests, and no clean run is summed up below it.
 * Nobody knows which of two streams came last, so a clean one beside a red one leaves it open.
 */
export function saysFailed(...streams: readonly string[]): boolean {
  const ends = streams.map((stream) => `\n${stream}`.slice(-8000).replace(ANSI, ''));
  const others = ends.filter((end) => !SAYS_FAILED.test(end));
  return others.length < ends.length && !others.some((end) => IS_CLEAN.test(end));
}

/**
 * Whether the output of a line counts passed tests and may tell of no failure; in doubt it does not.
 * Claude Code cuts one of 30,000 characters. What a variable holds, such as `$?`, has to be shown as zero.
 */
export function saysPassed(line: string, output: string): boolean {
  if (!COUNTS_ALONE.test(line) || output.length > 29_000) return false;
  const text = `\n${output}`.replace(ANSI, '').replace(NONE_FAILED, ',');
  if (line.includes('$') && !SHOWS_ZERO.test(text)) return false;
  return PASSED.test(text) && !FAILURE_LINE.test(text) && !IN_DOUBT.test(text);
}
