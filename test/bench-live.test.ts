import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  claudeSession,
  LIVE_MINUTES,
  liveClock,
  liveKey,
  type LiveSettings,
} from '../benchmarks/harness/claude.js';
import { cleanEnv, headCommit } from '../benchmarks/harness/project.js';
import type { SessionEnd } from '../benchmarks/harness/types.js';
import { scenario as smoke } from '../benchmarks/scenarios/smoke/scenario.js';
import { fakeBin, stubEnv, tempDir, writeFiles } from './helpers.js';

const FAKE_KEY = ['not', 'a', 'real', 'key'].join('-');
const MANUAL_RUN = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' };
const STAND_IN = [
  "const prompt = require('node:fs').readFileSync(0, 'utf8');",
  "if (process.argv.includes('noisy')) process.stderr.write('key ' + process.env.ANTHROPIC_API_KEY);",
  'process.stdout.write(JSON.stringify({ args: process.argv.slice(2), prompt, env: process.env }));',
  "if (process.argv.includes('failing')) process.exitCode = 3;",
  "if (process.argv.includes('hanging')) setInterval(() => undefined, 1000);",
].join('\n');

/** Holds a session with a stand-in for Claude Code, which acts on the model's name. */
function standIn(model: string, settings: Partial<LiveSettings> = {}): SessionEnd {
  const dir = tempDir();
  writeFiles(dir, { 'claude.cjs': STAND_IN });
  const command = [process.execPath, path.join(dir, 'claude.cjs')] as const;
  const session = claudeSession({ key: FAKE_KEY, model, perRunUsd: 0.5, command, ...settings });
  return session({ scenario: smoke, arm: 'without', project: { dir, env: cleanEnv(dir) } });
}

describe('a live session', () => {
  it('gets the key only in its environment, the prompt on stdin and its cost limit', () => {
    stubEnv('OTHER_SECRET', 'must stay here');
    const got = JSON.parse(standIn('some-model').stream) as {
      args: string[];
      prompt: string;
      env: Record<string, string>;
    };
    expect(got.env.ANTHROPIC_API_KEY).toBe(FAKE_KEY);
    expect(got.env.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB).toBe('1');
    expect(got.env).not.toHaveProperty('OTHER_SECRET');
    expect(got.args.join(' ')).not.toContain(FAKE_KEY);
    expect(got.args.join(' ')).toContain('--max-budget-usd 0.5');
    expect(got.args).toContain('--include-hook-events');
    expect(got.prompt).toBe(smoke.prompt);
  });

  it('hides what the program says when it holds the key', () => {
    const { problem } = standIn('noisy');
    expect(problem).toContain('the API key in use');
    expect(problem).not.toContain(FAKE_KEY);
  });

  it('says how the program ended: well, with an error, out of time or never started', () => {
    expect(standIn('good')).toMatchObject({ exitCode: 0, killed: undefined });
    expect(standIn('failing')).toMatchObject({ exitCode: 3, killed: undefined });
    expect(standIn('hanging', { timeoutMs: 3000 })).toMatchObject({ killed: 'ETIMEDOUT' });
    const missing = path.join(tempDir(), 'no-such-program');
    expect(standIn('good', { command: [missing] })).toMatchObject({ stream: '', killed: 'ENOENT' });
  });
});

describe('a live benchmark', () => {
  it('takes the key only in a workflow run a person started', () => {
    expect(liveKey({ ...MANUAL_RUN, ANTHROPIC_API_KEY: FAKE_KEY })).toBe(FAKE_KEY);
    expect(() => liveKey({ ANTHROPIC_API_KEY: FAKE_KEY })).toThrow('by hand');
    const onPush = { ...MANUAL_RUN, GITHUB_EVENT_NAME: 'push', ANTHROPIC_API_KEY: FAKE_KEY };
    expect(() => liveKey(onPush)).toThrow('by hand');
    expect(() => liveKey(MANUAL_RUN)).toThrow('empty');
  });

  it('starts nothing once two full sessions no longer fit into its time', () => {
    let minutes = 0;
    const timeUp = liveClock(() => minutes * 60_000);
    minutes = LIVE_MINUTES - 40;
    expect(timeUp()).toBe(false);
    minutes += 1;
    expect(timeUp()).toBe(true);
  });

  it.skipIf(process.platform === 'win32')('gives git no key when it asks for the commit', () => {
    const git = fakeBin('git', '#!/bin/sh\nprintf "commit%s" "$ANTHROPIC_API_KEY"\n');
    stubEnv('PATH', git);
    stubEnv('ANTHROPIC_API_KEY', FAKE_KEY);
    expect(headCommit()).toBe('commit');
  });
});
