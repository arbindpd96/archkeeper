import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { claudeSession, LIVE_MINUTES, liveClock, type LiveSettings } from '../benchmarks/harness/claude.js';
import { type Credential, liveCredential } from '../benchmarks/harness/credential.js';
import { cleanEnv, headCommit } from '../benchmarks/harness/project.js';
import type { SessionEnd } from '../benchmarks/harness/types.js';
import { scenario as smoke } from '../benchmarks/scenarios/smoke/scenario.js';
import { fakeBin, stubEnv, tempDir, writeFiles } from './helpers.js';

const FAKE_KEY = ['not', 'a', 'real', 'key'].join('-');
const MANUAL_RUN = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' };
const FAKE_TOKEN = ['not', 'a', 'real', 'token'].join('-');
const KEY = liveCredential({ ...MANUAL_RUN, ANTHROPIC_API_KEY: FAKE_KEY });
const TOKEN = liveCredential({ ...MANUAL_RUN, CLAUDE_CODE_OAUTH_TOKEN: FAKE_TOKEN });
const STAND_IN = [
  "const prompt = require('node:fs').readFileSync(0, 'utf8');",
  'const { ANTHROPIC_API_KEY: key, CLAUDE_CODE_OAUTH_TOKEN: token } = process.env;',
  "if (process.argv.includes('noisy')) process.stderr.write('uses ' + (key ?? token));",
  'process.stdout.write(JSON.stringify({ args: process.argv.slice(2), prompt, env: process.env }));',
  "if (process.argv.includes('failing')) process.exitCode = 3;",
  "if (process.argv.includes('hanging')) setInterval(() => undefined, 1000);",
].join('\n');

/** Holds a session with a stand-in for Claude Code, which acts on the model's name. */
function standIn(model: string, settings: Partial<LiveSettings> = {}): SessionEnd {
  const dir = tempDir();
  writeFiles(dir, { 'claude.cjs': STAND_IN });
  const command = [process.execPath, path.join(dir, 'claude.cjs')] as const;
  const session = claudeSession({ credential: KEY, model, command, ...settings });
  const project = { dir, env: cleanEnv(dir) };
  return session({ scenario: smoke, arm: 'without', project, prompt: 'Go on.', step: 2, capUsd: 0.5 });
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
    expect(got.prompt).toBe('Go on.');
    expect(got.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY).toBe('0');
  });

  it.each<[string, Credential, string, string]>([
    ['the key', KEY, 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'],
    ['the token', TOKEN, 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY'],
  ])('gets only %s when that pays', (_, credential, chosen, other) => {
    stubEnv(other, 'must stay here');
    const { env } = JSON.parse(standIn('some-model', { credential }).stream) as {
      env: Record<string, string>;
    };
    expect(env[chosen]).toBe(credential.value);
    expect(env).not.toHaveProperty(other);
  });

  it.each<[string, Credential, string]>([
    ['key', KEY, 'the API key in use'],
    ['token', TOKEN, "the plan's token in use"],
  ])('hides what the program says when it holds the %s', (_, credential, called) => {
    const { problem } = standIn('noisy', { credential });
    expect(problem).toContain(called);
    expect(problem).not.toContain(credential.value);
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
  it.each([
    ['ANTHROPIC_API_KEY', 'key'],
    ['CLAUDE_CODE_OAUTH_TOKEN', 'plan'],
  ])('takes %s only in a workflow run a person started', (variable, paidBy) => {
    const secret = { [variable]: FAKE_KEY };
    expect(liveCredential({ ...MANUAL_RUN, ...secret })).toMatchObject({ value: FAKE_KEY, paidBy });
    expect(() => liveCredential(secret)).toThrow('by hand');
    const onPush = { ...MANUAL_RUN, GITHUB_EVENT_NAME: 'push', ...secret };
    expect(() => liveCredential(onPush)).toThrow('by hand');
  });

  it('refuses to guess who pays: both set names both, and an empty one counts as not set', () => {
    const both = { ...MANUAL_RUN, ANTHROPIC_API_KEY: FAKE_KEY, CLAUDE_CODE_OAUTH_TOKEN: FAKE_TOKEN };
    expect(() => liveCredential(both)).toThrow(/^CLAUDE_CODE_OAUTH_TOKEN and ANTHROPIC_API_KEY are both set/);
    expect(liveCredential({ ...both, ANTHROPIC_API_KEY: '' }).paidBy).toBe('plan');
    expect(() => liveCredential(MANUAL_RUN)).toThrow('are empty');
  });

  it.each([2, 4])('starts nothing once the %i full sessions of a pair no longer fit its time', (sessions) => {
    let minutes = 0;
    const timeUp = liveClock(() => minutes * 60_000);
    minutes = LIVE_MINUTES - sessions * 20;
    expect(timeUp(sessions)).toBe(false);
    minutes += 1;
    expect(timeUp(sessions)).toBe(true);
  });

  it.skipIf(process.platform === 'win32')('gives git no key when it asks for the commit', () => {
    const git = fakeBin('git', '#!/bin/sh\nprintf "commit%s" "$ANTHROPIC_API_KEY"\n');
    stubEnv('PATH', git);
    stubEnv('ANTHROPIC_API_KEY', FAKE_KEY);
    expect(headCommit()).toBe('commit');
  });
});
