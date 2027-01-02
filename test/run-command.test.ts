import { resolveCommand } from 'package-manager-detector/commands';
import { AGENTS } from 'package-manager-detector/constants';
import { describe, expect, it } from 'vitest';
import { runCommand } from '../src/core/detect-node.js';

describe('runCommand', () => {
  it.each(AGENTS)('runs a script with %s as package-manager-detector does', (agent) => {
    const resolved = resolveCommand(agent, 'run', ['test']);
    expect(resolved).not.toBeNull();
    expect(runCommand(agent, 'test')).toBe([resolved?.command, ...(resolved?.args ?? [])].join(' '));
  });
});
