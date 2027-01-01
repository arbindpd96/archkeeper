import { describe, expect, it } from 'vitest';
import { PART_LINES } from '../src/cli/part-lines.js';
import { KIT } from './init-helpers.js';

describe('PART_LINES', () => {
  it('has a line for every part, and for nothing else', () => {
    expect(Object.keys(PART_LINES).sort()).toEqual([...KIT.modules.keys()].sort());
  });

  it('keeps each line short enough for a list', () => {
    expect(Object.entries(PART_LINES).filter(([, line]) => line.length > 49)).toEqual([]);
  });
});
