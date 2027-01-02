import { describe, expect, it } from 'vitest';
import { proposedStopCommand } from '../src/cli/init-stop-check.js';
import { detectedChecks } from '../src/core/check-commands.js';
import { detectStack } from '../src/core/detect.js';
import { detectedTools, formatTools } from '../src/core/format-tools.js';
import { ROOTS, viewOf } from './command-roots.js';

// A command that the setup only names may never become one that runs unasked (ADR-0023). check-commands.test.ts holds
// the exact list of those that may.
describe.each(ROOTS)('what may run unasked: $name', ({ files, checks = [], stop, tools }) => {
  const profile = detectStack(viewOf(files));
  const { stack } = profile;

  it('is allowed by relaxed only as before', () => {
    expect(detectedChecks(profile, stack)).toEqual(checks);
  });

  it('is proposed for the stop check only as before', () => {
    expect(proposedStopCommand(profile, { stack, tools: detectedTools(profile, stack) })).toEqual(stop);
  });

  it('is run on each edit only as before', () => {
    expect(formatTools(profile, stack)).toEqual(tools ?? { formatters: [], linters: [] });
  });
});
