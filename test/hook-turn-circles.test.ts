import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { messageOf } from './hook-helpers.js';
import { failed, project, ran } from './hook-turn-helpers.js';

const SILENT = { kind: 'done' };

describe('going round in circles', () => {
  const output = (seconds: number): string => `FAIL total\nexpected 3 to be 4\nin ${String(seconds)} s`;

  it('speaks to both at the third same failure, and not at the fourth', () => {
    const dir = project();
    expect([1, 2].map((time) => failed(dir, 'npm test', output(time)))).toEqual([SILENT, SILENT]);
    expect(failed(dir, 'npm test', output(3))).toEqual({
      kind: 'done',
      output: {
        hookSpecificOutput: {
          hookEventName: 'PostToolUseFailure',
          additionalContext: `${BRAND.displayName}: this check has now failed three times with the same error. Stop changing code. Tell the user what you tried and what you think is wrong, and ask how to go on: at most three lines, and nothing more.`,
        },
        systemMessage: `${BRAND.displayName}: the same check failed three times with the same error. /rewind (or Esc twice) takes the files and the conversation back to an earlier point; it does not undo what a shell command changed.`,
      },
    });
    expect(failed(dir, 'npm test', output(4))).toEqual(SILENT);
  });

  it.each([
    ['a pass', (dir: string) => ran(dir, 'npm test')],
    ['another error', (dir: string) => failed(dir, 'npm test', 'TypeError: x is undefined')],
  ])('starts the count again after %s', (_what, between) => {
    const dir = project();
    failed(dir, 'npm test', output(1));
    failed(dir, 'npm test', output(2));
    between(dir);
    expect(messageOf(failed(dir, 'npm test', output(3)))).toBeUndefined();
  });

  it('counts within one turn, so a test that was red before says nothing in the third turn', () => {
    const dir = project();
    const told = ['p1', 'p2', 'p3', 'p3', 'p3'].map((prompt_id, at) =>
      messageOf(failed(dir, 'npm test', output(at), { prompt_id })),
    );
    expect(told.map((message) => message !== undefined)).toEqual([false, false, false, false, true]);
  });

  it('counts each session and each command alone', () => {
    const dir = project();
    failed(dir, 'npm test', output(1));
    failed(dir, 'npm test', output(1), { session_id: 's2' });
    failed(dir, 'npm run lint', output(1));
    expect(messageOf(failed(dir, 'npm test', output(1)))).toBeUndefined();
    expect(messageOf(failed(dir, 'npm test', output(1)))).toBeDefined();
  });

  it('notes nothing where proof is off', () => {
    const dir = project({}, ['stop-check']);
    failed(dir, 'npm test');
    expect(existsSync(path.join(dir, BRAND.stateDir, 'local', 'checks.json'))).toBe(false);
  });
});
