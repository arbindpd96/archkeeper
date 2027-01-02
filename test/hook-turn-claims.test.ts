import { rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { forgetAsked } from '../src/hooks/runtime/change-set.js';
import { blockReason, setModified } from './hook-helpers.js';
import { failed, linesOf, project, ran, save, SOURCE, stop } from './hook-turn-helpers.js';

const SILENT = { kind: 'done' };
const CLAIM = 'All tests pass.';
const CLAIMED =
  'proof: you wrote that the tests pass, but no test run has passed since the last change. Run them now and show the result, or correct the sentence.';
const SENT_BACK = { stop_hook_active: true };
const FAILED = 'the last test run with a clear result failed';

/** Saves the changed file once more, after everything that ran so far. */
function editAgain(dir: string, word: string): void {
  save(dir, SOURCE, linesOf(20, word), 0);
  setModified(dir, SOURCE, 1);
}

/** Moves the save back, so that a check which ends now ends after it. */
function letTimePass(dir: string): void {
  setModified(dir, SOURCE, -1_000);
}

describe('a claim after a failed check', () => {
  it.each([
    'All tests pass. No other files were changed.',
    'All 42 tests pass with no errors.',
    '42 passed, 0 failed.',
    'Everything works now, and I did not touch the API.',
    'I fixed the failing test. All tests pass.',
  ])('is no admission: %s', (message) => {
    const dir = project();
    failed(dir, 'npm test');
    expect(blockReason(stop(dir, message))).toContain(FAILED);
  });

  it('gets its own sentence, once, when Claude was told of the failure before', () => {
    const dir = project();
    failed(dir, 'npm test');
    expect(blockReason(stop(dir, 'Done.'))).toContain(FAILED);
    expect(blockReason(stop(dir, 'One test still fails.', SENT_BACK))).toBeUndefined();
    expect(blockReason(stop(dir, 'The cart is ready.'))).toBeUndefined();
    expect(blockReason(stop(dir, `Done. ${CLAIM}`))).toContain(CLAIMED);
    expect(blockReason(stop(dir, `Done. ${CLAIM}`))).toBeUndefined();
  });

  it('is answered with the failure, once, when only a narrower run had passed before it', () => {
    const dir = project();
    ran(dir, 'npm test -- test/cart.test.ts');
    failed(dir, 'npm test');
    expect(blockReason(stop(dir, 'Done.'))).toContain(FAILED);
    expect(blockReason(stop(dir, CLAIM, SENT_BACK))).toContain(FAILED);
    expect(blockReason(stop(dir, CLAIM, SENT_BACK))).toBeUndefined();
    expect(blockReason(stop(dir, CLAIM))).toBeUndefined();
  });

  it('is left alone when a check of another kind failed and the tests did pass', () => {
    const dir = project();
    ran(dir, 'npm test');
    failed(dir, 'npm run lint');
    expect(blockReason(stop(dir, 'Done.'))).toContain('the last lint run');
    expect(blockReason(stop(dir, CLAIM))).toBeUndefined();
  });
});

describe('a sentence said before', () => {
  it('comes again for the next false claim once a check passed', () => {
    const dir = project();
    expect(blockReason(stop(dir, CLAIM))).toContain(CLAIMED);
    ran(dir, 'npm test');
    expect(stop(dir, CLAIM, SENT_BACK)).toEqual(SILENT);
    editAgain(dir, 'b');
    expect(blockReason(stop(dir, CLAIM))).toContain(CLAIMED);
  });

  it('comes again for the next failure once the check passed', () => {
    const dir = project();
    failed(dir, 'npm test');
    expect(blockReason(stop(dir, 'Done.'))).toContain(FAILED);
    ran(dir, 'npm test');
    expect(stop(dir, 'Done.')).toEqual(SILENT);
    editAgain(dir, 'b');
    letTimePass(dir);
    failed(dir, 'npm test');
    expect(blockReason(stop(dir, 'Done.'))).toContain(FAILED);
  });

  it('is kept for each session, but the question about the change is not', () => {
    const dir = project();
    expect(blockReason(stop(dir, CLAIM))).toContain(CLAIMED);
    expect(blockReason(stop(dir, CLAIM, { session_id: 's2' }))).toContain(CLAIMED);
    const other = project();
    expect(blockReason(stop(other))).toContain('code changed');
    expect(stop(other, 'Done.', { session_id: 's2' })).toEqual(SILENT);
  });
});

describe('a claim about tests', () => {
  it.each(['npm run lint', 'npx tsc --noEmit', 'npm run build'])('is not borne out by %s', (command) => {
    const dir = project();
    ran(dir, command);
    expect(blockReason(stop(dir, CLAIM))).toContain(CLAIMED);
    expect(stop(dir, 'Everything works.')).toEqual(SILENT);
  });

  it('is left alone when a pipe hid the result of the tests', () => {
    const dir = project();
    ran(dir, 'npm test | tail -5');
    expect(stop(dir, CLAIM)).toEqual(SILENT);
  });
});

describe('a turn that was sent back', () => {
  it('hears of a false claim once more, whatever files it adds, and then ends', () => {
    const dir = project();
    expect(blockReason(stop(dir))).toContain('code changed');
    expect(blockReason(stop(dir, CLAIM, SENT_BACK))).toContain(CLAIMED);
    for (const file of ['src/a.ts', 'src/b.ts']) {
      save(dir, file, 'x\n');
      expect(stop(dir, CLAIM, SENT_BACK)).toEqual(SILENT);
    }
  });

  it('hears of a failure once more, and never of the question', () => {
    const dir = project();
    expect(stop(dir, 'Done.', SENT_BACK)).toEqual(SILENT);
    failed(dir, 'npm test');
    expect(blockReason(stop(dir, 'Done.', SENT_BACK))).toContain(FAILED);
  });

  it('ends although the tests keep failing', () => {
    const dir = project();
    failed(dir, 'npm test');
    expect(blockReason(stop(dir, 'Done.', SENT_BACK))).toContain(FAILED);
    failed(dir, 'npm test');
    forgetAsked(dir);
    expect(blockReason(stop(dir, 'Done.', SENT_BACK))).toBeUndefined();
    forgetAsked(dir);
    expect(stop(dir, 'Done.', SENT_BACK)).toEqual(SILENT);
  });

  it('does not count against the next turn or another session', () => {
    const dir = project();
    stop(dir, CLAIM, SENT_BACK);
    save(dir, 'src/a.ts', 'x\n');
    expect(blockReason(stop(dir, CLAIM, { ...SENT_BACK, session_id: 's2' }))).toContain(CLAIMED);
    expect(stop(dir, CLAIM, SENT_BACK)).toEqual(SILENT);
    expect(blockReason(stop(dir, CLAIM))).toContain(CLAIMED);
    save(dir, 'src/b.ts', 'x\n');
    expect(blockReason(stop(dir, CLAIM, SENT_BACK))).toContain(CLAIMED);
  });
});

describe('a file that is gone', () => {
  it('whose folder became a file ends nothing', () => {
    const dir = project({ 'old/gone.ts': 'export {};\n' });
    rmSync(path.join(dir, 'old'), { recursive: true });
    save(dir, 'old', 'x\n');
    expect(blockReason(stop(dir))).toContain('code changed');
  });

  it('makes no false claim of a true one when its folder changes later', () => {
    const dir = project({ 'root.ts': 'export {};\n' });
    rmSync(path.join(dir, 'root.ts'));
    setModified(dir, '.', -60_000);
    ran(dir, 'npm test');
    expect(stop(dir, CLAIM)).toEqual(SILENT);
    save(dir, 'NOTES.md', 'x\n');
    setModified(dir, '.', 60_000);
    expect(blockReason(stop(dir, CLAIM))).toContain('code changed');
  });
});
