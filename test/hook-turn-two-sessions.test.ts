import { afterEach, describe, expect, it, vi } from 'vitest';
import { blockReason } from './hook-helpers.js';
import { failed, linesOf, project, ran, save, SOURCE, stop } from './hook-turn-helpers.js';

const OTHER = { session_id: 's2' };
const QUESTION = 'code changed and no test, type check, lint or build has passed since.';
const COMPANY = 'another session worked here in the last hour, so this may be its change. ';
const NO_TEST = 'no test run has passed since the last change';
const HOUR = 3_600_000;

const asked = (dir: string, message?: string, extra = {}): string | undefined =>
  blockReason(stop(dir, message, extra));

/** A project in which the other session ran its tests before the newest change. */
function afterTheirRun(): string {
  const dir = project();
  ran(dir, 'npm test', OTHER);
  save(dir, SOURCE, linesOf(20, 'b'), -0.001);
  vi.useFakeTimers({ now: Date.now() + 1_000, toFake: ['Date'] });
  return dir;
}

afterEach(() => vi.useRealTimers());

describe('the question about a check with two sessions in one folder', () => {
  it('is not for the session that ran nothing while the other ran a check since, whatever its result', () => {
    const dir = project();
    failed(dir, 'npm test', '1 test failed', OTHER);
    expect(asked(dir)).toBeUndefined();
    expect(asked(dir, 'Done.', OTHER)).toContain('the last test run with a clear result failed');
  });

  it('comes again for that session once code changes after the check of the other', () => {
    const dir = project();
    failed(dir, 'npm test', '1 test failed', OTHER);
    expect(asked(dir)).toBeUndefined();
    save(dir, SOURCE, linesOf(20, 'b'), -0.001);
    vi.useFakeTimers({ now: Date.now() + 1_000, toFake: ['Date'] });
    expect(asked(dir)).toContain(QUESTION);
  });

  it('begins with whose change it may be when the other ran nothing since the change', () => {
    expect(asked(afterTheirRun())).toContain(`proof: ${COMPANY}${QUESTION}`);
  });

  it('stays as it is when the other worked here more than an hour ago, and for one session alone', () => {
    const dir = afterTheirRun();
    vi.setSystemTime(Date.now() + HOUR);
    for (const one of [dir, project()]) {
      expect(asked(one)).toContain(`proof: ${QUESTION}`);
    }
  });
});

describe('what a session wrote or ran itself, with another one in the folder', () => {
  it('is answered when it claims that the tests pass', () => {
    const dir = project();
    failed(dir, 'npm test', '1 test failed', OTHER);
    expect(asked(dir, 'All tests pass.')).toContain(NO_TEST);
    expect(asked(afterTheirRun(), 'All tests pass.')).toContain(NO_TEST);
  });

  it('is answered when its own check failed', () => {
    const dir = project();
    failed(dir, 'npm test', '1 test failed', OTHER);
    failed(dir, 'npm run lint', '1 problem');
    expect(asked(dir)).toContain('the last lint run with a clear result failed');
  });
});
