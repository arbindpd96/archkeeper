import { describe, expect, it } from 'vitest';
import { processorTime, timeLimit, timesReference, UNDER_TEN_SECONDS } from './time-limit.js';

describe('timeLimit', () => {
  it('is strict on Linux, five times as long elsewhere, and never over its cap', () => {
    expect(timeLimit(1_000, Infinity, 'linux')).toBe(1_000);
    expect(timeLimit(1_000, Infinity, 'darwin')).toBe(5_000);
    expect(timeLimit(1_000, Infinity, 'win32')).toBe(5_000);
    expect(timeLimit(3_000, UNDER_TEN_SECONDS, 'darwin')).toBe(9_000);
  });
});

describe('processorTime', () => {
  it('counts the time a step computes, in milliseconds, and not the time it waits', () => {
    const beforeWait = processorTime();
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1_000);
    expect(processorTime() - beforeWait).toBeLessThan(500);
    const beforeWork = processorTime();
    const { user } = process.cpuUsage();
    while (process.cpuUsage().user - user < 200_000);
    expect(processorTime() - beforeWork).toBeGreaterThanOrEqual(200);
  });
});

describe('timesReference', () => {
  it('is next to nothing for an empty step, and about two for one that does the fixed work twice', () => {
    const nothing = (): void => undefined;
    expect(timesReference(nothing)).toBeLessThan(0.1);
    const twice = timesReference(() => {
      timesReference(nothing);
    });
    expect(twice).toBeGreaterThan(0.5);
    expect(twice).toBeLessThan(8);
  });
});
