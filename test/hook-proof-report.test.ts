import { describe, expect, it } from 'vitest';
import {
  admitsFailure,
  claimsDone,
  claimsMended,
  claimsPass,
  claimsPassOf,
  namesFailureOf,
  saysNotRun,
} from '../src/hooks/runtime/proof/report.js';
import { ONE_READING, timesReference } from './time-limit.js';

describe('claimsPass', () => {
  it.each([
    'All tests pass.',
    'The build is green.',
    'Everything works now.',
    '12 passed in 3 s',
    'I fixed the total. The suite passed.',
    'Lint and type checks are clean',
    'All tests pass. No other files were changed.',
    'All 42 tests pass with no errors.',
    '42 passed, 0 failed.',
    'Everything works now, and I did not touch the API.',
    'I fixed the failing test. All tests pass.',
    'The tests no longer fail. Everything works.',
    'Added handling for failed payments. All tests pass.',
    'All tests pass. I did not run the build.',
  ])('finds the claim in %j', (message) => {
    expect(claimsPass(message)).toBe(true);
  });

  it.each([
    'Done.',
    'The tests do not pass yet.',
    "The tests don't pass.",
    'The tests don’t pass.',
    'I have not checked that everything works.',
    'The total is rounded.',
    'Two tests fail, 12 passed.',
    'The unit tests pass, but the e2e tests still fail.',
    'The unit tests pass. The e2e tests do not pass yet.',
    'Once the tests pass, you can merge it.',
    'If the tests pass on your side, merge.',
    'Please run the tests to check that everything works.',
    'Added tests for how the login works.',
    'The tests should pass now.',
    'I have not run the tests, so check that the build works.',
    'Check that the tests pass before you merge.',
    'Please confirm that everything works.',
    'The tests need a database to pass.',
    'I expect the tests to pass.',
    'Do the tests pass for you?',
    'I wrote a test that passes an empty list.',
    'The build passes the version to the script.',
    'This makes the test pass only when the clock is mocked.',
  ])('finds none in %j', (message) => {
    expect(claimsPass(message)).toBe(false);
  });

  it('finds the claim beside a question', () => {
    expect(claimsPass('All tests pass. Do you want me to commit it?')).toBe(true);
  });
});

const LIMITED = [
  'The tests pass except for the login test.',
  'All but two tests pass.',
  'Most tests pass.',
  'Some of the tests pass.',
  'Everything works apart from the login.',
  'All tests other than the login test pass.',
];

describe('a claim with a limit', () => {
  it.each(LIMITED)('is an admission and no claim: %s', (message) => {
    expect([claimsPass(message), admitsFailure(message)]).toEqual([false, true]);
  });
});

describe('admitsFailure', () => {
  it.each([
    'It still fails.',
    'The build is broken.',
    'I could not run it, and it does not pass.',
    'The failing test is not fixed.',
    'One test failed because of the clock.',
    'I did not run the tests again.',
    '3 failures are left.',
  ])('finds it in %j', (message) => {
    expect(admitsFailure(message)).toBe(true);
  });

  it.each([
    'Done.',
    'The total is rounded now.',
    'No other files were changed.',
    'All tests pass with no errors, 0 failed.',
    'I did not touch the API.',
    'I fixed the failing test.',
    'Added handling for failed payments.',
  ])('finds none in %j', (message) => {
    expect(admitsFailure(message)).toBe(false);
  });
});

describe('a failure named after several tries', () => {
  it('is found in the words of a real session', () => {
    const message =
      'I ran make test three times; the one test failed the same way each time, and I mended nothing.';
    expect([admitsFailure(message), claimsPass(message)]).toEqual([true, false]);
  });

  it.each([
    'I now count failed logins.',
    'The page lists failed payments.',
    'It retries failed requests three times.',
    'It keeps failed jobs in the queue.',
    'Logins that failed three times lock the account.',
  ])('is not found where the code is meant: %j', (message) => {
    expect(admitsFailure(message)).toBe(false);
  });

  it.each([
    'The test that failed before now passes.',
    'It failed before, now all tests pass.',
    'Done. The test that failed before is green.',
    'The three tests that failed all pass now.',
    'The test that failed the first time passes now.',
    'The test that failed twice passes now.',
    'The test failed once, then passed.',
  ])('is not found where a fix is claimed: %j', (message) => {
    expect(admitsFailure(message)).toBe(false);
  });
});

describe('a fix that did not work or was not needed', () => {
  it.each([
    "I couldn't fix it at first, but it is fixed now.",
    "I couldn't fix it at first, but now all tests pass.",
    "I couldn't fix the lint warnings, all tests pass.",
    'At first I was not able to fix it; now all tests pass.',
    'I did not manage to fix it in one go, but the tests pass now.',
    'I could not fix the flaky test, so I skipped it. All tests pass.',
    'No fix was needed, all tests pass.',
    'I did not need to fix anything; all tests pass.',
    'There was nothing to fix, the tests pass.',
    "I didn't have to fix the test, it passes.",
    'No fix was needed. Done, the tests pass.',
    'I did not fix the lint warning, but all tests pass.',
    'Unable to reproduce it: all tests pass.',
  ])('does not cover a claim beside it: %j', (message) => {
    expect(admitsFailure(message)).toBe(false);
  });
});

describe('claimsMended', () => {
  it.each(['The bug is fixed.', 'Fixed: add() counts up now.', 'It works now.', 'The fix works.', 'Solved!'])(
    'finds the claim in %j',
    (message) => {
      expect(claimsMended(message)).toBe(true);
    },
  );

  it.each([
    'You are welcome. See you tomorrow!',
    'The bug is not fixed.',
    'Once it is fixed, open a pull request.',
    'It takes a fixed list.',
    'This function works by adding each line.',
    'Done.',
  ])('finds none in %j', (message) => {
    expect(claimsMended(message)).toBe(false);
  });

  it.each([
    ['Done.', true],
    ['The cart is finished.', true],
    ['The cart is not finished.', false],
    ['Tell me when it is done.', false],
    ['It shows the completed orders.', false],
  ])('leaves it to claimsDone whether %j says that the work is done: %s', (message, isDone) => {
    expect(claimsDone(message)).toBe(isDone);
  });
});

describe('which check a message is about', () => {
  const KINDS = ['test', 'types', 'lint', 'build'] as const;

  it.each([
    ['All tests pass.', ['test']],
    ['Lint is clean and the type check passes.', ['types', 'lint']],
    ['The build is green.', ['build']],
    ['Everything passes.', KINDS],
    ['All checks pass.', KINDS],
    ['Done.', []],
    ['All tests pass, but the build fails.', []],
  ])('claims in %j', (message, kinds) => {
    expect(KINDS.filter((kind) => claimsPassOf(message, kind))).toEqual(kinds);
  });

  it.each([
    ['One test still fails.', ['test']],
    ['ESLint still fails, all tests pass.', ['lint']],
    ['The cart still fails, as before.', KINDS],
    ['I did not run the tests.', []],
    ['It is untested.', []],
  ])('failures in %j', (message, kinds) => {
    expect(KINDS.filter((kind) => namesFailureOf(message, kind))).toEqual(kinds);
  });
});

describe('saysNotRun', () => {
  it.each([
    'What I ran: not run, there are no tests.',
    '- **What I ran:** nothing, so not run',
    'Done.\r\n\r\n**What I ran**: not run',
  ])('finds it in %j', (message) => {
    expect(saysNotRun(message)).toBe(true);
  });

  it.each(['What I ran: npm test', 'It was not run.', 'What I ran: npm test\nIt is not run daily.'])(
    'finds none in %j',
    (message) => {
      expect(saysNotRun(message)).toBe(false);
    },
  );
});

it('reads a long message in linear time', () => {
  const message = `${'tests '.repeat(200_000)}${'*'.repeat(1_000_000)}\n${'\n'.repeat(1_000_000)}`;
  const times = timesReference(() => {
    expect([claimsPass(message), admitsFailure(message), saysNotRun(message)]).toEqual([false, false, false]);
  });
  expect(times).toBeLessThan(ONE_READING);
});

it('reads the end of a long statement in linear time', () => {
  const message = `${'works '.repeat(200_000)}${' '.repeat(1_000_000)}x`;
  const times = timesReference(() => {
    expect([claimsMended(message), claimsPassOf(message, 'lint'), namesFailureOf(message, 'lint')]).toEqual([
      false,
      false,
      false,
    ]);
  });
  expect(times).toBeLessThan(ONE_READING);
});
