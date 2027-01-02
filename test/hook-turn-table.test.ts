import { afterEach, describe, expect, it, vi } from 'vitest';
import { played } from './hook-turn-cases.js';

afterEach(() => {
  vi.useRealTimers();
});

// All that is not committed is one piece of work, and so is each commit of the session that stops. A check after its
// last save settles a piece, and so does a question about it. What is saved after that check is new work. Claude is asked
// when the pieces that wait have more than 10 lines together.
const TABLE: Readonly<Record<string, readonly string[]>> = {
  'one piece of work': [
    'a+300, stop: asked, stop: silent',
    'a+300, check, stop: silent',
    'check, a+300, stop: asked',
    'a+10, stop: silent',
    'a+11, stop: asked',
    'a+5, b+5, stop: silent',
    'a+5, b+6, stop: asked',
    'a+300, commit, stop: asked, stop: silent',
    'a+300, check, commit, stop: silent',
    'a+300, commit, check, stop: silent',
    'a+10, commit, stop: silent',
    'a+11, commit, stop: asked',
  ],
  'several commits, in any order': [
    'a+300, check, b+300, commit b, commit a, stop: asked, stop: silent',
    'a+300, check, b+300, commit a, commit b, stop: asked, stop: silent',
    'a+300, check, b+300, each b a, stop: asked',
    'a+1, commit, b+1, commit, stop: silent, c+1, commit, a+1, commit, stop: silent',
    'a+4, commit, stop: silent, b+4, commit, stop: silent, c+3, commit, stop: asked, stop: silent',
    'a+5, b+6, commit, stop: asked',
    'a+9, commit, check, b+9, commit, stop: silent',
    'a+300, commit, b+1, commit, stop: asked',
    'b+1, a+300, commit a, commit b, stop: asked',
  ],
  'a commit beside an open change': [
    'a+300, commit, b+1, stop: asked, stop: silent',
    'a+5, commit, b+5, stop: silent',
    'a+5, commit, b+6, stop: asked',
    'a+300, commit, check, b+1, stop: silent',
    'a+300, check, commit, b+1, stop: silent',
    'b+300, check, a+300, commit a, stop: asked',
    'a+1, commit, b+300, stop: asked',
  ],
  'work after a question': [
    'a+300, stop: asked, commit, stop: silent',
    'a+300, b+300, stop: asked, commit b, stop: silent, commit a, stop: silent',
    'a+300, stop: asked, a+300, stop: silent, commit, stop: asked, stop: silent',
    'a+300, stop: asked, b+300, stop: asked, stop: silent',
    'a+300, stop: asked, commit, b+1, commit, stop: silent',
    'a+300, commit, stop: asked, b+1, stop: silent, c+10, stop: asked',
    'a+300, stop: asked, check, b+300, stop: asked',
    'a+300, stop: asked, a+300, stop: silent, a+300, stop: silent',
  ],
  'work in the same file after a check settled the question': [
    'a+300, stop: asked, check, stop: silent, a+300, stop: asked, stop: silent',
    'a+300, stop: asked, check, a+300, stop: asked, a+300, stop: silent, check, a+300, stop: asked',
    'a+300, stop: asked, a+300, check, a+300, stop: asked',
    'a+300, stop: asked, fail, stop: failed, a+300, stop: silent',
    'a+300, claim: claimed, check, a+300, stop: asked, stop: silent',
    'a+300, stop@2: asked, check@1, a+300, stop@1: asked, stop@2: silent',
    'a+300, stop: asked, check, a+300, commit, stop: asked, stop: silent',
  ],
  'commits that are amended, or noted twice': [
    'a+10, commit, amend, stop: silent',
    'a+300, commit, stop: asked, amend, stop: silent',
    'a+300, check, commit, amend, stop: silent',
    'a+1, commit, b+300, amend, stop: asked',
    'a+5, commit, a+5, amend, stop: silent',
    'a+5, commit, a+6, amend, stop: asked',
    'a+10, commit, recommit, stop: silent',
  ],
  'files that are removed': [
    'a+300, stop: asked, remove b, commit, stop: asked, stop: silent',
    'remove b c, commit b, commit c, stop: asked, stop: silent',
    'remove b, check, stop: silent, commit, stop: silent',
  ],
  'two sessions in one folder': [
    'a+300, commit@1, b+300, commit@2, stop@1: asked, stop@2: asked, stop@1: silent, stop@2: silent, stop@1: silent',
    'a+300, commit@1, b+300, stop@2: asked, stop@1: asked, stop@2: silent, stop@1: silent',
    'a+300, stop@2: asked, commit@1, stop@1: silent',
    'a+300, stop@1: asked, commit@2, b+300, stop@1: asked, stop@2: silent',
    'a+300, commit@1, stop@2: silent, stop@1: asked',
    'a+300, commit@1, check@2, stop@1: silent',
    'a+300, claim@1: claimed, claim@2: claimed, claim@1: silent, claim@2: silent, claim@1: silent',
    'a+300, fail@1, fail@2, stop@1: failed, stop@2: failed, stop@1: silent, stop@2: silent',
  ],
  'claims and failures': [
    'a+300, check, b+300, commit b, commit a, claim: claimed, claim: silent, stop: silent',
    'a+300, check, b+300, commit b, stop: asked, commit a, claim: claimed',
    'a+300, check, claim: silent, commit, claim: silent',
    'a+1, commit, claim: claimed',
    'a+300, claim: claimed, commit, stop: silent, claim: claimed',
    'a+300, fail, stop: failed, admit: silent, commit, stop: silent, check, stop: silent',
  ],
  'a file whose save time lies ahead': [
    'a+300 later, commit, stop: asked, stop: silent',
    'a+300 later, commit, check, claim: silent',
  ],
};

describe.each(Object.entries(TABLE))('what a stop says about %s', (_name, courses) => {
  it.each(courses)('%s', (course) => {
    expect(played(course)).toBe(course);
  });
});
