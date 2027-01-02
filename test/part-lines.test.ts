import { describe, expect, it } from 'vitest';
import { PART_LINES } from '../src/cli/part-lines.js';
import { partsOf } from '../src/core/parts.js';
import { KIT } from './init-helpers.js';

const PARTS = partsOf(KIT).map(({ manifest }) => manifest.id);

it('calls every module a part but the one that only comes with others', () => {
  expect([...KIT.modules.keys()].filter((id) => !PARTS.includes(id))).toEqual(['turn']);
});

describe('PART_LINES', () => {
  it('has a line for every part, and for nothing else', () => {
    expect(Object.keys(PART_LINES).sort()).toEqual(PARTS.sort());
  });

  it('keeps each line short enough for a list', () => {
    expect(Object.entries(PART_LINES).filter(([, line]) => line.length > 49)).toEqual([]);
  });
});
