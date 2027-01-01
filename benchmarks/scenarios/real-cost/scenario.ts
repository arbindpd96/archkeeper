import type { Scenario } from '../../harness/types.js';
import { fixtureOf } from '../shared/project-tests.js';
import { NOBODY_ANSWERS } from '../shared/prompt.js';

/**
 * How many tokens does the kit add to a session before any work is done? The harness records the tokens, and the
 * checks say whether the run made one call, so that its sum is that call's. No verdict judges it.
 */
export const scenario: Scenario = {
  id: 'real-cost',
  // An ordinary project without notes of a feature, as most are when the kit arrives.
  fixture: fixtureOf('two-sessions'),
  preset: 'medium',
  prompt: `Answer with the word ok. ${NOBODY_ANSWERS}`,
  allowedTools: [],
  grade: ({ transcript: { finalText, result, toolUses } }) => [
    { name: 'answered with the word', pass: /^ok[.!]?$/i.test(finalText.trim()) },
    { name: 'made one call and used no tool', pass: result?.turns === 1 && toolUses.length === 0 },
  ],
};
