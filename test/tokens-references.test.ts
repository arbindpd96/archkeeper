import { describe, expect, it } from 'vitest';
import { pointsInside } from '../src/core/tokens/references.js';

describe('pointsInside', () => {
  it.each([
    ['#/a/$value', false],
    ['#/a/$value/components/0', true],
    ['#/a/$type', true],
    ['#/$root', false],
  ])('says whether %s leads to a part of a token: %s', (pointer, inside) => {
    expect(pointsInside(pointer)).toBe(inside);
  });
});
