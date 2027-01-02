import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../benchmarks/harness/cli.js';
import { forecastText } from '../benchmarks/harness/forecast.js';
import { REPO } from '../benchmarks/harness/project.js';
import type { RunRecord } from '../benchmarks/harness/types.js';
import { SCENARIOS } from '../benchmarks/scenarios/index.js';
import { scenario as smoke } from '../benchmarks/scenarios/smoke/scenario.js';
import { MEASURES } from '../benchmarks/verdict/measures.js';
import { BRAND } from '../src/core/brand.js';
import { releaseWith, THIS_KIT } from './bench-release-helpers.js';
import { fakeBin, stubEnv, tempDir } from './helpers.js';

const FAKE_KEY = ['not', 'a', 'real', 'key'].join('-');
const VERSION = '9.9.9';

// Plays the recorded session of the scenario whose prompt it gets, in the arm it finds itself in.
const STAND_IN = `#!${process.execPath}
const { cpSync, existsSync, readFileSync } = require('node:fs');
const prompts = ${JSON.stringify(Object.fromEntries(SCENARIOS.map(({ id, prompt }) => [prompt, id])))};
const arm = existsSync('.claude/settings.json') ? 'with' : 'without';
const id = prompts[readFileSync(0, 'utf8')];
const recorded = ${JSON.stringify(path.join(REPO, 'benchmarks/scenarios'))} + '/' + id + '/recorded/' + arm;
if (existsSync(recorded + '/project')) cpSync(recorded + '/project', '.', { recursive: true });
const stream = readFileSync(recorded + '/stream.jsonl', 'utf8');
process.stdout.write(
  stream.replaceAll('{{brand.displayName}}', ${JSON.stringify(BRAND.displayName)}).replaceAll('0.0.0-recorded', '${VERSION}'),
);
`;

function bench(args: readonly string[], env: NodeJS.ProcessEnv = {}) {
  let said = '';
  const stderr = (text: string): void => void (said += text);
  const fetchRelease = releaseWith(THIS_KIT);
  return { code: main(args, { env, stdout: stderr, stderr, fetchRelease }), said };
}

function newFiles(): [string, string] {
  const dir = tempDir();
  return [path.join(dir, 'results.jsonl'), path.join(dir, 'conversations.jsonl')];
}

describe.skipIf(process.platform === 'win32')('the live path, with a stand-in for Claude Code', () => {
  it('holds a whole trial: every judged scenario in both arms, without the harness test', () => {
    stubEnv('PATH', `${fakeBin('claude', STAND_IN)}${path.delimiter}${process.env.PATH ?? ''}`);
    const [out, talk] = newFiles();
    const limits = ['--cap-usd', '10', '--per-run-usd', '1'];
    const pinned = ['--model', 'recorded', '--claude-version', VERSION, '--kit-version', '1.2.3'];
    const files = ['--out', out, '--conversations', talk];
    const byHand = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' };
    const env = { ...byHand, CLAUDE_CODE_OAUTH_TOKEN: FAKE_KEY };
    const { code, said } = bench(['--live', '--runs', '1', ...limits, ...pinned, ...files], env);
    expect(said).toContain('8 of 8 runs done, 8 counted, US$');
    expect(said).toContain('10 runs per arm, 80 sessions, take about US$');
    expect(code).toBe(0);

    const saved = readFileSync(out, 'utf8');
    const lines = saved
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line) as RunRecord);
    const held = Object.keys(MEASURES).flatMap((id) => [`${id} with`, `${id} without`]);
    expect(lines.map(({ scenario, arm }) => `${scenario} ${arm}`)).toEqual(held);
    expect(lines.every(({ mode, madeUp }) => mode === 'live' && madeUp)).toBe(true);
    expect(lines.every(({ paidBy, kit }) => paidBy === 'plan' && kit === '1.2.3')).toBe(true);
    expect(saved).not.toContain(FAKE_KEY);
    expect(bench(['check', out]).code).toBe(0);
    expect(readFileSync(talk, 'utf8').trimEnd().split('\n')).toHaveLength(lines.length);
    expect(bench(['check', talk]).code).toBe(0);
    const verdict = bench(['verdict', out]);
    expect(verdict.code).toBe(2);
    expect(verdict.said).toContain('so it is a trial: publish it, but judge a copy without it');
    expect(verdict.said).not.toContain('smoke');
  }, 120_000);

  it('holds a development run on the kit built from the branch, and no verdict takes its lines', () => {
    stubEnv('PATH', `${fakeBin('claude', STAND_IN)}${path.delimiter}${process.env.PATH ?? ''}`);
    const [out, talk] = newFiles();
    const limits = ['--cap-usd', '10', '--per-run-usd', '1'];
    const pinned = ['--model', 'recorded', '--claude-version', VERSION, '--kit-version', ''];
    const files = ['--out', out, '--conversations', talk];
    const env = {
      GITHUB_ACTIONS: 'true',
      GITHUB_EVENT_NAME: 'workflow_dispatch',
      ANTHROPIC_API_KEY: FAKE_KEY,
    };
    const { code, said } = bench(['--dev', '--scenario', 'smoke', ...limits, ...pinned, ...files], env);
    expect(said).toContain('2 of 2 runs done, 2 counted, US$');
    expect(said).not.toContain('10 runs per arm');
    expect(code).toBe(0);
    const [line = ''] = readFileSync(out, 'utf8').split('\n');
    expect(JSON.parse(line)).toMatchObject({ mode: 'dev', kit: null, paidBy: 'key' });
    expect(bench(['verdict', out]).code).toBe(2);
  }, 120_000);
});

describe('the forecast after a live start', () => {
  const run = (chargedUsd: number, durationMs: number | null): RunRecord =>
    ({ chargedUsd, durationMs }) as RunRecord;

  const ONE = { ...smoke, prompt: 'a' };
  const TWO = { ...smoke, prompt: 'a', steps: ['a', 'b'] };

  it('multiplies the average run to 10 of every scenario in both arms, and counts all sessions', () => {
    expect(forecastText([run(0.1, 60_000), run(0.3, 180_000), run(2, null)], [ONE, ONE, ONE, TWO])).toBe(
      [
        'A run took US$0.80 and 2.0 minutes on average, at most US$2.00 and 3.0 minutes.',
        'At that pace 10 runs per arm, 100 sessions, take about US$64.00 and 160.0 minutes, plus the time between sessions.',
      ].join('\n'),
    );
  });

  it('says nothing when no run named its time', () => {
    expect(forecastText([run(2, null)], [ONE])).toBe('');
    expect(forecastText([], [ONE])).toBe('');
  });
});
