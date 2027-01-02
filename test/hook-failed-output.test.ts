import { describe, expect, it } from 'vitest';
import { noteAfter } from '../src/hooks/runtime/proof/check-note.js';
import { MAKE_RAN_NOTHING, saysFailed } from '../src/hooks/runtime/proof/failed-output.js';
import { tempDir } from './helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

const VITEST =
  ' Test Files  1 failed | 2 passed (3)\n      Tests  1 failed | 5 passed (6)\n   Duration  1.20s\n';

describe('the summary of a run in which tests failed', () => {
  it.each([
    ['vitest', VITEST],
    [
      'vitest, a file that does not load',
      ' Test Files  1 failed | 1 passed (2)\n      Tests  3 passed (3)\n',
    ],
    [
      'vitest in colour',
      '\u001B[2m      Tests \u001B[22m \u001B[1m\u001B[31m1 failed\u001B[39m\u001B[22m (1)\n',
    ],
    [
      'jest',
      'Test Suites: 1 failed, 1 total\nTests:       1 failed, 2 passed, 3 total\nSnapshots:   0 total\n',
    ],
    [
      'jest, a suite that does not load',
      'Test Suites: 1 failed, 1 passed, 2 total\nTests:       3 passed, 3 total\n',
    ],
    ['mocha', '  3 passing (12ms)\n  1 failing\n\n  1) cart\n'],
    ['node --test', 'ℹ tests 2\nℹ pass 1\nℹ fail 1\nℹ cancelled 0\n\n✖ failing tests:\n'],
    ['node --test as TAP', '# tests 2\n# pass 1\n# fail 1\n# cancelled 0\n'],
    ['pytest', '===== 1 failed, 3 passed, 2 xfailed in 0.12s =====\n'],
    [
      'jest, with snapshots that passed',
      'Test Suites: 1 failed, 1 total\nTests:       1 failed, 2 passed, 3 total\nSnapshots:   2 passed, 2 total\nTime:        1 s\n',
    ],
    [
      'jest, a suite that did not start',
      'Test Suites: 1 failed, 1 passed, 2 total\nTests:       2 passed, 2 total\nSnapshots:   2 passed, 2 total\n',
    ],
    ['pytest, over a minute', '==== 2 failed, 9 passed, 1 warning in 65.12s (0:01:05) ====\n'],
    ['pytest -q', 'FAILED test_a.py::test_a - assert 1 == 2\n1 failed in 0.02s\n'],
    ['pytest, an error in a fixture', '==== 3 passed, 1 error in 0.10s ====\n'],
    ['go test', '--- FAIL: TestA (0.00s)\nFAIL\nexit status 1\nFAIL\texample.com/a\t0.182s\n'],
    ['go test ./...', 'FAIL\texample.com/a\t0.182s\nok  \texample.com/b\t0.100s\nFAIL\n'],
    ['go test ./... on Windows', 'FAIL\texample.com/a\t0.182s\r\nok  \texample.com/b\t0.100s\r\nFAIL\r\n'],
    [
      'cargo test',
      'test result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out\n\nerror: test failed\n',
    ],
    ['rspec', '3 examples, 1 failure, 1 pending\n\nFailed examples:\n'],
    ['PHPUnit', 'FAILURES!\nTests: 3, Assertions: 3, Failures: 1.\n'],
    [
      'dotnet test',
      'Failed!  - Failed:     1, Passed:     2, Skipped:     0, Total:     3, Duration: 9 ms\n',
    ],
    ['dotnet test, newer', 'Test summary: total: 3, failed: 1, succeeded: 2, skipped: 0, duration: 1.2s\n'],
    [
      'Gradle',
      '3 tests completed, 1 failed\n\nFAILURE: Build failed with an exception.\n\nBUILD FAILED in 2s\n',
    ],
    ['Maven', '[ERROR] Tests run: 3, Failures: 1, Errors: 0, Skipped: 0\n[INFO] BUILD FAILURE\n'],
    ['with the line ends of Windows', VITEST.replaceAll('\n', '\r\n')],
  ])('%s', (_, output) => {
    expect(saysFailed(output)).toBe(true);
  });
});

describe('what does not say that tests failed', () => {
  it.each([
    ['nothing', ''],
    ['vitest', ' Test Files  3 passed (3)\n      Tests  6 passed | 1 expected fail (7)\n'],
    ['jest', 'Test Suites: 1 passed, 1 total\nTests:       3 passed, 3 total\n'],
    ['node --test', 'ℹ pass 2\nℹ fail 0\n'],
    ['node --test as TAP', '# pass 2\n# fail 0\n'],
    ['pytest', '===== 3 passed, 2 xfailed in 0.12s =====\n'],
    ['go test', 'ok  \texample.com/a\t0.182s\n'],
    ['cargo test', 'test result: ok. 2 passed; 0 failed; 0 ignored\n'],
    ['rspec', '3 examples, 0 failures\n'],
    ['PHPUnit', 'OK (3 tests, 3 assertions)\n'],
    ['dotnet test', 'Passed!  - Failed:     0, Passed:     3, Skipped:     0, Total:     3\n'],
    ['dotnet test, newer', 'Test summary: total: 3, failed: 0, succeeded: 3, skipped: 0\n'],
    ['Maven', '[INFO] Tests run: 3, Failures: 0, Errors: 0, Skipped: 0\n'],
    [
      'Maven, a test that passed when it ran again',
      '[ERROR] Tests run: 3, Failures: 1, Errors: 0, Skipped: 0, Time elapsed: 1 s\n[WARNING] Tests run: 3, Failures: 0, Errors: 0, Skipped: 0, Flakes: 1\n',
    ],
    [
      'Maven, told to go on after failed tests',
      '[ERROR] Tests run: 3, Failures: 1, Errors: 0, Skipped: 0\n[INFO] BUILD SUCCESS\n',
    ],
    [
      'Gradle, a test that passed when it ran again',
      '3 tests completed, 1 failed\n\nBUILD SUCCESSFUL in 2s\n',
    ],
    ['go test, a test that prints such lines', 'FAIL\tcart\nFAIL\nPASS\nok  \texample.com/a\t0.182s\n'],
    ['the word of go alone', 'FAIL\n'],
    ['a count of retries', '2 errors in 5 retries\n1 failed attempt in 3 s, trying again\n'],
    ['a count of files', '4 errors and 0 warnings in 2 files\n'],
    ['a clean count right below', '      Tests  1 failed (1)\n      Tests  30 passed (30)\n'],
    ['PHPUnit with a warning', '1 failed in 0.02s\nOK, but there were issues!\nTests: 5, Assertions: 5.\n'],
    ['the word in a name', ' ✓ says 1 failed, 2 passed in 3s\n ✓ 1 failing\nwarning: 2 failed\n'],
    ['a sentence', 'Tests that failed before: 3 failed\nThe run with 1 failed is over\n'],
    [
      'the summary of another run, above its own',
      `${VITEST}\n Test Files  1 passed (1)\n      Tests  4 passed (4)\n`,
    ],
    ['the same under node --test', '1 failed in 0.02s\nℹ pass 2\nℹ fail 0\n'],
    ['the same under rspec', '  1 failing\n\n3 examples, 0 failures\n'],
    ['a summary far above the end', `1 failed in 0.02s\n${'x\n'.repeat(5000)}`],
  ])('%s', (_, output) => {
    expect(saysFailed(output)).toBe(false);
  });

  it('reads no line whose beginning is cut off', () => {
    const line = `${'x'.repeat(50)}1 failed in 0.02s\n`;
    for (let more = 7900; more < 8000; more += 1) expect(saysFailed(line + 'y'.repeat(more))).toBe(false);
  });
});

it.each([
  ' ',
  '=',
  '1 failed, ',
  '1 a, ',
  'Tests: 1, ',
  '\t',
  '\n',
  ' \n',
  '[ERROR] Tests run: ',
  'FAIL\tx\n',
  '\u001B[',
  'FAIL\n',
  'FAIL\tx\nFAIL\n',
  'ok  \tx\nFAIL\tx\nFAIL\n',
  'make: ',
  'make: x is up to date.\n',
  'make: x is up to date.',
])('reads thousands of %j in linear time', (part) => {
  const started = processorTime();
  MAKE_RAN_NOTHING.test(part.repeat(50_000));
  MAKE_RAN_NOTHING.test(`${part.repeat(50_000)}x`);
  saysFailed(part.repeat(50_000));
  saysFailed(`${part.repeat(50_000)}x`);
  expect(processorTime() - started).toBeLessThan(timeLimit(200));
});

it.each([' ', '\t', '1 a, ', 'Tests run: ', ' | ', ' \n', '\r\n', '1 failed '])(
  'reads a summary with thousands of %j behind it, and a clean run below, in linear time',
  (part) => {
    const started = processorTime();
    for (const head of ['Test Files  1 failed', 'Test Suites: 1 failed', 'Tests: 1 failed']) {
      expect(saysFailed(`${head}${part.repeat(7900 / part.length)}\nx\ny\n1 passed\n`)).toBe(false);
    }
    expect(processorTime() - started).toBeLessThan(timeLimit(200));
  },
);

describe('a test run whose result the line hides', () => {
  const RED = { tool_response: { stdout: VITEST, stderr: '' } };
  const noted = (command: string, more: object, event = 'PostToolUse'): (boolean | null)[] => {
    const payload = {
      session_id: 's',
      hook_event_name: event,
      tool_name: 'Bash',
      tool_input: { command },
      ...more,
    };
    return noteAfter({ payload }, { projectDir: tempDir(), home: tempDir() }).runs.map(({ ok }) => ok);
  };

  it.each([
    ['npm test 2>&1 | tail -20', [false]],
    ['npm test; echo "exit $?"', [false]],
    ['npm test || true', [false]],
    ['npm run lint && npm test | tail', [null, false]],
    ['npm run lint | tail', [null]],
    ['npm test | tail; npx vitest run | tail', [null, null]],
    ['npm test', [true]],
    ['cat out.txt', []],
  ])('%s: %j', (command, results) => {
    expect(noted(command, RED)).toEqual(results);
  });

  // A folder named test hides a target of that name that is not in .PHONY.
  it.each([
    ['make test', "make: 'test' is up to date.\n", []],
    ['make test', "make: `test' is up to date.\n", []],
    ['make lint test', "make: 'lint' is up to date.\r\nmake: 'test' is up to date.\r\n", []],
    ['make test', "gmake[1]: Nothing to be done for 'test'.\n", []],
    [
      'make -C app test',
      "make: Entering directory '/app'\nmake: Nothing to be done for 'test'.\nmake: Leaving directory '/app'\n",
      [],
    ],
    ['make lint && make test', "make: 'lint' is up to date.\nmake: 'test' is up to date.\n", []],
    ['tsc --noEmit && make test', "make: 'test' is up to date.\n", [true]],
    ['make test', '', [true]],
    ['make -C app test', "make: Entering directory '/app'\nmake: Leaving directory '/app'\n", [true]],
    ['make build test', "make: 'build' is up to date.\n5 passed\n", [true, true]],
    ['npm test', "'test' is up to date.\n", [true]],
  ])('is not noted where make ran nothing: %s, %j', (command, text, results) => {
    expect(noted(command, { tool_response: { stdout: text, stderr: '' } })).toEqual(results);
    expect(noted(command, { tool_response: { stdout: '', stderr: text } })).toEqual(results);
  });

  it('is read from stderr, and from the error of a line that failed', () => {
    expect(noted('npm test | cat', { tool_response: { stdout: 'x', stderr: VITEST } })).toEqual([false]);
    expect(noted('npm test && echo ok', { error: `Exit code 1\n${VITEST}` }, 'PostToolUseFailure')).toEqual([
      false,
    ]);
    expect(noted('npm test && git push', { error: 'rejected' }, 'PostToolUseFailure')).toEqual([null]);
  });

  // Claude often writes a test run and something harmless in one call.
  it.each([
    ['node --test', 'ℹ pass 1\nℹ fail 1\nℹ cancelled 0\n', 'ℹ pass 2\nℹ fail 0\nℹ cancelled 0\n'],
    ['vitest', VITEST, ' Test Files  1 passed (1)\n      Tests  4 passed (4)\n'],
    ['jest', 'Tests:       1 failed, 2 passed, 3 total\n', 'Tests:       3 passed, 3 total\n'],
    ['pytest', '=== 1 failed, 3 passed in 0.12s ===\n', '=== 4 passed in 0.12s ===\n'],
    ['go test', 'FAIL\ta/b\t0.1s\nok  \ta/c\t0.1s\nFAIL\n', 'ok  \ta/b\t0.1s\nok  \ta/c\t0.1s\n'],
    [
      'cargo test',
      'test result: FAILED. 1 passed; 1 failed; 0 ignored\n',
      'test result: ok. 2 passed; 0 failed; 0 ignored\n',
    ],
  ])('is read where git follows: %s', (_, red, green) => {
    const line = 'make test; git status --short';
    const changes = ' M src/cart.ts\n?? test/failed.test.ts\n';
    const ofMake = 'make: *** [Makefile:2: test] Error 1\n';
    expect(noted(line, { tool_response: { stdout: red + changes, stderr: ofMake } })).toEqual([false]);
    expect(noted(line, { tool_response: { stdout: changes, stderr: red + ofMake } })).toEqual([false]);
    expect(noted(line, { tool_response: { stdout: green + changes, stderr: '' } })).toEqual([null]);
    expect(noted(line, { tool_response: { stdout: changes, stderr: green } })).toEqual([null]);
  });

  it('stays unknown where one stream is red and the other one clean', () => {
    const clean = ' Test Files  1 passed (1)\n      Tests  4 passed (4)\n';
    const results = [
      { stdout: clean, stderr: VITEST },
      { stdout: VITEST, stderr: clean },
    ].map((response) => noted('npm test | cat', { tool_response: response }));
    expect(results).toEqual([[null], [null]]);
  });

  it('stays unknown in the background', () => {
    const response = { tool_response: { ...RED.tool_response, backgroundTaskId: 'b1' } };
    expect(noted('npm test | tail', response)).toEqual([null]);
  });
});
