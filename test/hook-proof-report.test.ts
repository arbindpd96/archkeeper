import { describe, expect, it } from 'vitest';
import { admitsFailure, claimsPass, saysNotRun } from '../src/hooks/runtime/proof/report.js';
import { processorTime, timeLimit } from './time-limit.js';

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
  const started = processorTime();
  const message = `${'tests '.repeat(200_000)}${'*'.repeat(1_000_000)}\n${'\n'.repeat(1_000_000)}`;
  expect([claimsPass(message), admitsFailure(message), saysNotRun(message)]).toEqual([false, false, false]);
  expect(processorTime() - started).toBeLessThan(timeLimit(2_000));
});
