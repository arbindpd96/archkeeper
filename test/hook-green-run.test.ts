import { describe, expect, it, vi } from 'vitest';
import { noteAfter } from '../src/hooks/runtime/proof/check-note.js';
import { saysPassed } from '../src/hooks/runtime/proof/failed-output.js';
import { tempDir } from './helpers.js';
import { failed, linesOf, project, ran, save, SOURCE, stop } from './hook-turn-helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

const NODE = 'ℹ tests 1\nℹ pass 1\nℹ fail 0\nℹ cancelled 0\n';
const GIT = ' M src/cart.ts\n?? src/greet.mjs\n';

const noted = (command: string, stdout: string, more: object = {}): (boolean | null)[] => {
  const payload = {
    session_id: 's',
    hook_event_name: 'PostToolUse',
    tool_name: 'Bash',
    tool_input: { command },
    tool_response: { stdout, stderr: '', ...more },
  };
  return noteAfter({ payload }, { projectDir: tempDir(), home: tempDir() }).runs.map(({ ok }) => ok);
};

describe('a passed run with a command behind it counts as passed', () => {
  it.each([
    ['node --test', NODE],
    ['node --test in colour', '\u001B[34mℹ pass 12\u001B[39m\n\u001B[34mℹ fail 0\u001B[39m\n'],
    ['vitest', ' Test Files  1 passed (1)\n      Tests  10 passed | 1 skipped (11)\n'],
    ['jest', 'Test Suites: 1 passed, 1 total\nTests:       3 passed, 3 total\nSnapshots:   0 total\n'],
    ['mocha', '  3 passing (12ms)\n'],
    ['pytest', '=== 4 passed in 0.12s ===\n'],
    ['go test', 'ok  \texample.com/a\t0.182s\n'],
    ['cargo test', 'test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured\n'],
    ['rspec', '3 examples, 0 failures\n'],
    ['dotnet test', 'Passed!  - Failed:     0, Passed:     3, Skipped:     0, Total:     3\n'],
    ['Maven', '[INFO] Tests run: 3, Failures: 0, Errors: 0, Skipped: 0\n'],
    ['with the line ends of Windows', NODE.replaceAll('\n', '\r\n')],
  ])('%s', (_, green) => {
    expect(noted('make test; echo; git status --short', `${green}\n${GIT}`)).toEqual([true]);
    expect(noted('npm test 2>&1; git status --short', GIT, { stderr: green })).toEqual([true]);
  });

  it('and settles one that failed', () => {
    const dir = project();
    failed(dir, 'make test');
    // A run in the same millisecond as the save does not count as later.
    vi.useFakeTimers({ toFake: ['Date'] });
    save(dir, SOURCE, linesOf(40), 0);
    vi.setSystemTime(Date.now() + 1000);
    const green = { tool_response: { stdout: `${NODE}exit 0\n${GIT}`, stderr: '' } };
    ran(dir, 'make test; echo "exit $?"; git status --short', green);
    expect(stop(dir, 'The greeting is mended and the test passes.')).toEqual({ kind: 'done' });
    vi.useRealTimers();
  });

  it.each(['exit 0', 'exit code: 0', 'rc=0', '0'])('also where the exit code is printed: %s', (shown) => {
    const status = 'On branch main\nChanges not staged for commit:\n\tmodified:   src/cart.ts\n';
    expect(noted('make test; echo "$?"; git status', `${NODE}${shown}\n${status}`)).toEqual([true]);
  });

  it.each([
    'cd app && npm test 2>&1; pwd; ls src',
    'npm test\ngit add -A && git diff --stat',
    'npm test; ls -a src/my-list',
    'npm test; ls; git status -s',
  ])('in the line %j', (command) => {
    expect(noted(command, NODE)).toEqual([true]);
  });
});

describe('a run that stays unknown', () => {
  it.each([
    ['nothing was printed', ''],
    ['no count', 'done\n'],
    ['no test ran', 'ℹ tests 0\nℹ pass 0\nℹ fail 0\n'],
    ['no test ran under cargo', 'test result: ok. 0 passed; 0 failed; 0 ignored\n'],
    ['go found none to run', 'ok  \texample.com/a\t0.182s [no tests to run]\n'],
    ['ten failed', '10 failed, 3 passed\n'],
    ['an error below the count', `${NODE}npm error Lifecycle script failed\n`],
    ['make gave up', `${NODE}make: *** [test] Error 1\n`],
    ['a limit not met', 'Tests: 3 passed, 3 total\nJest: coverage for lines (80%) not met: 70%\n'],
    ['the exit code says no', `${NODE}exit 1\n`],
    ['the exit code says no in other words', `${NODE}exit code: 2\n`],
    ['make gave up in another language', `${NODE}make: *** [Makefile:2: test] Fehler 1\n`],
    ['an error that begins with zero', `${NODE}RangeError: 0 is too small\n`],
    ['a figure that begins with zero', `${NODE}failed: 0.5\n`],
    ['a test of the number zero failed', `${NODE}test 0 failed\n`],
    ['the output was cut', `${NODE}[12 lines truncated]\n`],
    ['the output is as long as Claude Code lets it be', NODE + 'x\n'.repeat(15_000)],
  ])('%s', (_, output) => {
    expect(noted('npm test; git status --short', output)).toEqual([null]);
  });

  const LISTED = ['19:30 examples', ' 2026 examples', '19:30 pass', ' 2025 pass'];
  it.each([...LISTED, ' 2025 pass-through.ts', ' 2025 passed.txt'])(
    'no test ran, and ls prints %j',
    (name) => {
      const output = `/usr/bin/python: No module named pytest\ndrwxr-xr-x  3 a  staff  96  2 Jan ${name}\n`;
      expect(noted('python -m pytest; ls -la', output)).toEqual([null]);
    },
  );

  it.each(['-l', '-al src', 'src -l', '-a -l', '-s', '-i', '-go', '-n', '--full-time'])(
    'ls %s prints a number before a name',
    (options) => {
      expect(noted(`npm test; ls ${options}`, '8 pass.ts\n')).toEqual([null]);
      expect(noted(`npm test; git status && ls ${options}; pwd`, '8 pass.ts\n')).toEqual([null]);
    },
  );

  const STOPPED = 'Killed: 9,Terminated,Hangup,Segmentation fault,Interrupt,timed out,did not run';
  it.each(STOPPED.split(','))('it was stopped: %s', (word) => {
    expect(noted('go test ./...; git status', `ok  \ta/b\t0.1s\n${word}\n`)).toEqual([null]);
  });

  // What is read then is the output of another command, or a part of the run's own.
  it.each([
    'npm test | tail; git status',
    'npm test > new.txt; cat old.txt',
    'npm test 2>/dev/null; git status',
    'npm test &> new.txt; cat old.txt',
    'npm test & cat old.txt',
    '(npm test) > new.txt; cat old.txt',
    'docker run -d app npm test; cat old.txt',
    'npm test || true',
    'cd nowhere && npm test; cat old.txt',
    'test -d x && npm test; git status',
    'python -m pytest; cat old.txt',
    'make test; git log -3',
    'make test; git diff',
    'exec > new.txt; npm test; ls',
    'nohup npm test; cat nohup.out',
    'timeout 60 go test ./...; echo done',
    'npm test; echo "$(cat old.txt)"',
    'npm test; echo `cat old.txt`',
    'npm test; git status; cat old.txt',
  ])('%s', (command) => {
    expect(noted(command, NODE)).toEqual([null]);
  });

  it.each(['1', '2', 'rc: 2', 'rc=2', 'status 2', 'code 2', '[2]', '-> 2', 'exit 2', 'exit 10', ''])(
    'an exit code is printed, and not as zero: %j',
    (shown) => {
      expect(noted('npm test; echo "$?"; git status', `${NODE}${shown}\n${GIT}`)).toEqual([null]);
    },
  );

  it('Claude Code says that it was interrupted', () => {
    for (const command of ['npm test; git status', 'npm test', 'npm run lint']) {
      expect(noted(command, NODE, { interrupted: true })).toEqual([null]);
    }
  });

  it('with a second test run, and in the background', () => {
    expect(noted('npm test; npx vitest run; git status', NODE)).toEqual([null, null]);
    expect(noted('npm test; git status', NODE, { backgroundTaskId: 'b1' })).toEqual([null]);
  });

  it('a check that is no test', () => {
    expect(noted('npm run lint; git status', NODE)).toEqual([null]);
  });
});

it.each([
  '1',
  ' ',
  '\n',
  '1\n',
  '1 ',
  '0 fail',
  'pass ',
  'run: ',
  'fail',
  'exit ',
  '\nok ',
  '\u001B[',
  '; ls',
  ' -',
  '-',
  ';',
  'cd a && ',
  '2>&1 ',
])('reads thousands of %j in linear time', (part) => {
  const started = processorTime();
  const many = part.repeat(28_000 / part.length);
  for (const text of [many, `${many}x`]) saysPassed('npm test; ls', text);
  for (const line of [`npm test${many}`, `npm test; ls${many}|`, `cd ${many}|`]) saysPassed(line, '');
  expect(processorTime() - started).toBeLessThan(timeLimit(200));
});
