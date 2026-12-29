import { describe, expect, it } from 'vitest';
import { timeLimit, UNDER_TEN_SECONDS } from './time-limit.js';

describe('timeLimit', () => {
  it('is strict on Linux, five times as long elsewhere, and never over its cap', () => {
    expect(timeLimit(1_000, Infinity, 'linux')).toBe(1_000);
    expect(timeLimit(1_000, Infinity, 'darwin')).toBe(5_000);
    expect(timeLimit(1_000, Infinity, 'win32')).toBe(5_000);
    expect(timeLimit(3_000, UNDER_TEN_SECONDS, 'darwin')).toBe(9_000);
  });
});
