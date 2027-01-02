/** The codes that colour a terminal's text. */
export const ANSI = new RegExp(String.raw`\x1b\[[0-9;]*[A-Za-z]`, 'g');

// In turn: vitest and jest with two, mocha, node, pytest, go, cargo, rspec, PHPUnit, dotnet, Gradle, Maven. `N` is above zero.
// The first takes the next line with it, which may count only passed tests.
const SUMMARIES = [
  / *Test(?: Files| Suites:) +N failed.*(?:\s+.*)?/,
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

/**
 * Whether a test run's output ends with a runner's count of failed tests, and no clean run is summed up below it.
 * Nobody knows which of two streams came last, so a clean one beside a red one leaves it open.
 */
export function saysFailed(...streams: readonly string[]): boolean {
  const ends = streams.map((stream) => `\n${stream}`.slice(-8000).replace(ANSI, ''));
  const others = ends.filter((end) => !SAYS_FAILED.test(end));
  return others.length < ends.length && !others.some((end) => IS_CLEAN.test(end));
}
