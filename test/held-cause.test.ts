import { describe, expect, it } from 'vitest';
import { HELD, type HeldCause, heldCause } from '../src/core/held-cause.js';

/** The reasons as scripts get them, word for word, each with the cause that a report finds in it. */
const REASONS: readonly (readonly [cause: HeldCause | undefined, reason: string])[] = [
  ['changed', 'diverged: the user changed it, so it is kept as it is'],
  [
    'ambiguous',
    'diverged: several groups run this bundle and none is as the kit wrote it, so each is kept as it is',
  ],
  [
    'commented',
    'diverged: the kit has a new version, but the entry holds a comment, so it is kept as it is; delete the comment to take it',
  ],
  ['scriptGone', 'its script is gone, but the user changed the registration; kept'],
  ['scriptGone', 'its script is gone, but the registration holds a comment; kept'],
  ['scriptEdited', 'its script is not the kit version, so the registration the kit wrote is left as it is'],
  ['dropped', 'the kit no longer writes it, but the user changed it; kept'],
  ['dropped', 'the kit no longer writes it, but it is not as the kit wrote it; kept'],
  ['deleted', 'the user deleted it; recorded in removed[] so the kit never recreates it'],
  ['deleted', 'the user deleted the kit entry; recorded in removed[] so it is never added back'],
  ['deleted', 'the user deleted it earlier; the kit never adds it back'],
  ['git', 'an unresolved conflict is left in this file (yours: line 2, theirs: line 4), so update waits'],
  ['unownable', 'no module of this kit could have written it, so it is left alone'],
  [
    'sidecarEdited',
    "the user changed it; docs/a.md.new was edited or is not the kit's, so it is left alone and the kit version is not offered; delete it once reviewed",
  ],
  [
    'sidecarUnsure',
    'you already have this block; A.md.new no longer matches A.md with the kit blocks swapped in, so the kit cannot tell it from one the user edited and leaves it alone; delete it',
  ],
  [undefined, 'unchanged'],
  [undefined, 'its script is gone, so the kit removes the registration it wrote'],
  [undefined, 'its script is missing, so the kit does not register it'],
  [undefined, 'the kit no longer writes it, and it is already gone'],
  [undefined, 'the user changed it and the kit has nothing new'],
];

describe('why update leaves something as it is', () => {
  it.each(REASONS)('is %s for: %s', (cause, reason) => {
    expect(heldCause({ reason })).toBe(cause);
  });

  it('has a reason here for every cause', () => {
    expect(new Set(REASONS.flatMap(([cause]) => cause ?? []))).toEqual(new Set(Object.keys(HELD)));
  });
});
