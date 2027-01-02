import { defineConfig } from 'vitest/config';
import { ByTime } from './test/parts-by-time.js';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    sequence: { sequencer: ByTime },
    environment: 'node',
    // Only ends a test that hangs, so a slow CI machine passes; tests of speed set their own limits with timeLimit.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text', 'lcov'],
    },
  },
});
