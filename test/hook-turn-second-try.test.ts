import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blockReason } from './hook-helpers.js';
import { failed, linesOf, project, ran, save, SOURCE, stop } from './hook-turn-helpers.js';

const SILENT = { kind: 'done' };
const SENT_BACK = { stop_hook_active: true };
const FAILED = 'the last test run with a clear result failed';
const CLAIM = 'Fixed: the cart counts right now.';
const ADMITTED = 'The cart test still fails.';

const asked = (dir: string, message: string, extra = {}): string | undefined =>
  blockReason(stop(dir, message, extra));

/** Lets the clock go on, so that what comes next comes after what was. */
function later(): void {
  vi.setSystemTime(Date.now() + 60_000);
}

/** One more edit of the same file, and a run of the test after it. */
function tryAgain(dir: string, lines: number, hasPassed = false): void {
  save(dir, SOURCE, linesOf(lines), 0);
  later();
  if (hasPassed) ran(dir, 'npm test');
  else failed(dir, 'npm test');
  later();
}

/** A project whose test fails, as Claude said, and whose first false claim was answered and taken back. */
function answeredOnce(): string {
  const dir = project();
  failed(dir, 'npm test');
  stop(dir, ADMITTED);
  later();
  tryAgain(dir, 30);
  expect(asked(dir, CLAIM)).toContain(FAILED);
  expect(stop(dir, ADMITTED, SENT_BACK)).toEqual(SILENT);
  later();
  return dir;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => vi.useRealTimers());

describe('a second claim about the same files', () => {
  it('is answered after each new edit whose run failed again', () => {
    const dir = answeredOnce();
    for (const lines of [40, 50]) {
      tryAgain(dir, lines);
      expect(asked(dir, CLAIM)).toContain(FAILED);
      later();
    }
  });

  it('is not answered without a new run', () => {
    const dir = answeredOnce();
    expect(stop(dir, CLAIM)).toEqual(SILENT);
  });

  it('is not answered after a failed run of another session', () => {
    const dir = answeredOnce();
    failed(dir, 'npm test', undefined, { session_id: 's2' });
    later();
    expect(stop(dir, CLAIM)).toEqual(SILENT);
  });

  it('is true after a run that passed, and false again after the next that failed', () => {
    const dir = answeredOnce();
    tryAgain(dir, 40, true);
    expect(stop(dir, CLAIM)).toEqual(SILENT);
    tryAgain(dir, 50);
    expect(asked(dir, CLAIM)).toContain(FAILED);
  });

  it('is answered once more at most in a turn that was sent back', () => {
    const dir = answeredOnce();
    tryAgain(dir, 40);
    expect(asked(dir, CLAIM)).toContain(FAILED);
    tryAgain(dir, 50);
    expect(asked(dir, CLAIM, SENT_BACK)).toContain(FAILED);
    for (const lines of [60, 70]) {
      tryAgain(dir, lines);
      expect(asked(dir, CLAIM, SENT_BACK)).toBeUndefined();
    }
  });
});
