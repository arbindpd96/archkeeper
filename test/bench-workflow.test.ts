import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIVE_MINUTES } from '../benchmarks/harness/claude.js';
import { REPO_ROOT } from './helpers.js';

const FOLDER = path.join(REPO_ROOT, '.github/workflows');
const read = (file: string): string => readFileSync(path.join(FOLDER, file), 'utf8');
const WORKFLOW = read('bench.yml');
const actionsIn = (text: string): string[] =>
  [...text.matchAll(/uses: (\S+)/g)].map(([, action = '']) => action);
const STEPS = WORKFLOW.split(/^ {6}- /m).slice(1);

describe('the benchmark workflow', () => {
  it('starts only by hand', () => {
    const triggers = /^on:\n((?: .*\n)+)/m.exec(WORKFLOW)?.[1] ?? '';
    expect(triggers.match(/^ {2}\S.*$/gm)).toEqual(['  workflow_dispatch:']);
  });

  it('may only read the repository', () => {
    expect(WORKFLOW).toContain('\npermissions:\n  contents: read\n\n');
    expect(WORKFLOW.match(/permissions:/g)).toHaveLength(1);
    expect(WORKFLOW.match(/persist-credentials: false/g)).toHaveLength(2);
  });

  it('pins each action to a commit another workflow already uses', () => {
    const others = readdirSync(FOLDER).filter((file) => file !== 'bench.yml');
    const known = new Set(others.flatMap((file) => actionsIn(read(file))));
    const used = actionsIn(WORKFLOW);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((action) => !known.has(action) || !/@[0-9a-f]{40}$/.test(action))).toEqual([]);
  });

  it('puts no expression into a command', () => {
    const commands = STEPS.map((step) => /^(?: {8})?run: [\s\S]*/m.exec(step)?.[0] ?? '').filter(Boolean);
    expect(commands.length).toBeGreaterThan(5);
    expect(commands.filter((command) => command.includes('${{'))).toEqual([]);
  });

  it('ends the benchmark step after the harness’s own time and before the job’s', () => {
    const step = STEPS.find((text) => text.startsWith('name: Run the benchmark')) ?? '';
    const stepLimit = Number(/^ {8}timeout-minutes: (\d+)$/m.exec(step)?.[1]);
    const [, live = ''] = WORKFLOW.split('\n  live:\n');
    const jobLimit = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(live)?.[1]);
    expect(stepLimit).toBeGreaterThanOrEqual(LIVE_MINUTES + 10);
    expect(jobLimit).toBeGreaterThanOrEqual(stepLimit + 20);
    expect(jobLimit).toBeLessThanOrEqual(360);
  });

  it('runs no install script, and puts the pinned program on the path', () => {
    const installs = [...WORKFLOW.matchAll(/npm (?:ci|install)\b.*/g)].map(([command]) => command);
    expect(installs).toHaveLength(3);
    expect(installs.filter((command) => !command.includes('--ignore-scripts'))).toEqual([]);
    const step = STEPS.find((text) => text.startsWith('name: Install the pinned Claude Code')) ?? '';
    expect(step).toContain("CLAUDE_CODE: '@anthropic-ai/claude-code-linux-x64'\n");
    expect(step).toContain('echo "$RUNNER_TEMP/claude-code/node_modules/$CLAUDE_CODE" >> "$GITHUB_PATH"\n');
  });

  it('scans and uploads what was saved even when the benchmark failed or was cancelled', () => {
    const after = STEPS.filter((step) => step.includes('id: scan') || step.includes('upload-artifact@'));
    expect(after).toHaveLength(4);
    expect(after.filter((step) => !step.includes('if: ${{ always()'))).toEqual([]);
  });

  it('sets only the token or only the key, as the person who starts it chose', () => {
    const step = STEPS.find((text) => text.startsWith('name: Run the benchmark')) ?? '';
    expect(step.match(/^.*secrets\..*$/gm)?.map((line) => line.trim())).toEqual([
      "CLAUDE_CODE_OAUTH_TOKEN: ${{ inputs.paid_by == 'plan' && secrets.BENCH_CLAUDE_OAUTH_TOKEN || '' }}",
      "ANTHROPIC_API_KEY: ${{ inputs.paid_by == 'key' && secrets.BENCH_ANTHROPIC_API_KEY || '' }}",
    ]);
  });

  it('keeps every mode but dry in the protected environment, and names only modes the harness knows', () => {
    const [, modes = ''] = /^ {8}options: \[(dry, .*)\]$/m.exec(WORKFLOW) ?? [];
    expect(modes.split(', ')).toEqual(['dry', 'live', 'dev', 'probe']);
    const [before = '', live = ''] = WORKFLOW.split('\n  live:\n');
    expect(before).toContain("\n    if: inputs.mode == 'dry'\n");
    expect(live).toContain("\n    if: inputs.mode != 'dry'\n");
    expect(live).toContain('\n    environment: benchmark\n');
    expect(live).toContain('npm run bench -- "--$MODE" ');
  });

  it('gives the secrets to one step, and uploads only what passed the scan', () => {
    expect(WORKFLOW.match(/secrets\./g)).toHaveLength(2);
    expect(STEPS.filter((step) => step.includes('secrets.')).map((step) => step.split('\n')[0])).toEqual([
      'name: Run the benchmark',
    ]);
    const uploads = STEPS.filter((step) => step.includes('actions/upload-artifact@'));
    const scanned = { results: 'scan', conversations: 'scan-conversations' };
    expect(uploads).toHaveLength(2);
    for (const [index, [file, scan]] of Object.entries(scanned).entries()) {
      expect(uploads[index]).toContain(`steps.${scan}.outcome == 'success'`);
      expect(uploads[index]).toContain(`/${file}.jsonl\n`);
      expect(uploads[index]).toContain(`name: benchmark-${file}-\${{ github.run_attempt }}\n`);
      const step = STEPS.find((text) => text.includes(`id: ${scan}\n`)) ?? '';
      expect(step).toContain(`check "$RUNNER_TEMP/${file}.jsonl"`);
    }
  });

  it('uploads the conversations of a judged start only, and never those of a trial', () => {
    const upload = STEPS.find((step) => step.includes('name: benchmark-conversations-')) ?? '';
    expect(upload).toContain("&& inputs.mode == 'live' && inputs.runs != '1' &&");
  });
});
