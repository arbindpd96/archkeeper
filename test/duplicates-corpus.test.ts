import { describe, expect, it } from 'vitest';
import { runRound, type Seeded } from './duplicates-corpus.js';

const found = (seeds: readonly Seeded[]): number =>
  seeds.filter(({ wanted, shown }) => wanted !== undefined && shown.includes(wanted)).length;

/** Counts a round: the repeats, those named, those named among the ones with the same steps, and the false alarms. */
function numbersOf(round: string): Record<string, number> {
  const seeds = runRound(round, []);
  const again = seeds.filter(({ wanted }) => wanted !== undefined);
  const fresh = seeds.filter(({ wanted }) => wanted === undefined);
  const sameSteps = again.filter(({ otherSteps }) => !otherSteps);
  return {
    again: again.length,
    found: found(again),
    sameSteps: sameSteps.length,
    foundSameSteps: found(sameSteps),
    fresh: fresh.length,
    falseAlarms: fresh.filter(({ shown }) => shown.length > 0).length,
  };
}

// The roadmap's target is 80% of the repeats, and the detector misses it: these are the numbers it reaches, pinned so
// that a change which moves them is seen. Never tune on `heldout`; once it has been tuned on, it is a round like the
// others and a new one has to be written.
describe('the duplicate checker on seeded duplicates (v0.2 M4)', () => {
  it('finds 20 of 34 it was not tuned on, with no false alarm on 18 new functions', () => {
    expect(numbersOf('heldout')).toEqual({
      again: 34,
      found: 20,
      sameSteps: 28,
      foundSameSteps: 19,
      fresh: 18,
      falseAlarms: 0,
    });
  });

  it.each([
    ['tuning', { again: 20, found: 16, fresh: 10, falseAlarms: 1 }],
    ['round-1', { again: 34, found: 23, fresh: 20, falseAlarms: 5 }],
    ['round-2', { again: 36, found: 21, fresh: 16, falseAlarms: 0 }],
  ])('keeps its numbers on %s, which it was tuned on', (round, numbers) => {
    expect(numbersOf(round)).toMatchObject(numbers);
  });
});
