import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../benchmarks/harness/cli.js';
import { fakeBin, stubEnv, tempDir } from './helpers.js';

const FAKE_TOKEN = ['not', 'a', 'real', 'token'].join('-');

const WITHOUT_SIGN_IN = 'const { CLAUDE_CODE_OAUTH_TOKEN, ...env } = process.env;';
const SIGN_IN_CHECK = 'the command that Claude started found no sign-in in its environment';

// Does what the docs say Claude Code does: runs the command, hands a good result to the hook, shows what comes back.
const standIn = (replaces: boolean, environment: string): string => `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const script = /node (\\S+\\.mjs)/.exec(readFileSync(0, 'utf8'))[1];
const command = 'node ' + script;
${environment}
const run = spawnSync(process.execPath, [script], { encoding: 'utf8', env });
const response = { stdout: run.stdout, stderr: '', interrupted: false, isImage: false };
const settings = JSON.parse(readFileSync(process.argv[process.argv.indexOf('--settings') + 1], 'utf8'));
let shown = run.stdout;
if (run.status === 0) {
  const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command }, tool_response: response });
  const hook = spawnSync(settings.hooks.PostToolUse[0].hooks[0].command, { shell: true, input, encoding: 'utf8' });
  if (${String(replaces)}) shown = JSON.parse(hook.stdout).hookSpecificOutput.updatedToolOutput.stdout;
}
const say = (event) => console.log(JSON.stringify(event));
say({ type: 'system', subtype: 'init', claude_code_version: '9.9.9', model: 'm' });
say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } });
say({ type: 'user', message: { content: [{ type: 'tool_result', content: shown }] } });
const result = (shown.match(/(START|MIDDLE|END)-\\d+/g) ?? []).join(', ');
say({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.01, modelUsage: {}, result });
`;

interface Line {
  readonly mode: string;
  readonly probe: string;
  readonly checks: { name: string; pass: boolean }[];
  readonly hook: { response: Record<string, string>; heldMiddle: boolean } | null;
}

function probe(replaces: boolean, environment = WITHOUT_SIGN_IN) {
  stubEnv(
    'PATH',
    `${fakeBin('claude', standIn(replaces, environment))}${path.delimiter}${process.env.PATH ?? ''}`,
  );
  const out = path.join(tempDir(), 'answers.jsonl');
  const env = {
    GITHUB_ACTIONS: 'true',
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    CLAUDE_CODE_OAUTH_TOKEN: FAKE_TOKEN,
  };
  let said = '';
  const stderr = (text: string): void => void (said += text);
  const limits = ['--cap-usd', '12', '--per-run-usd', '0.5'];
  const pinned = ['--model', 'm', '--claude-version', '9.9.9', '--out', out];
  const code = main(['--probe', ...limits, ...pinned], { env, stdout: stderr, stderr });
  const saved = readFileSync(out, 'utf8');
  expect(saved).not.toContain(FAKE_TOKEN);
  const lines = saved
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line) as Line);
  return { code, said, out, lines, io: { env: {}, stdout: stderr, stderr } };
}

describe.skipIf(process.platform === 'win32')('the probe of a replaced tool output', () => {
  it('asks three times each, and says that a hook can replace what Claude sees', () => {
    const { code, said, lines, out, io } = probe(true);
    expect(said).toContain('6 of 6 tries came out as expected.');
    expect(code).toBe(0);
    expect(lines.map((line) => line.probe)).toEqual([
      ...Array<string>(3).fill('tool-output-success'),
      ...Array<string>(3).fill('tool-output-failure'),
    ]);
    expect(lines[0]?.hook).toMatchObject({ response: { stdout: 'string of 82000' }, heldMiddle: true });
    expect(lines[5]?.hook).toBeNull();
    expect(main(['check', out], io)).toBe(0);
    expect(main(['verdict', out], io)).toBe(2);
  });

  it.each([
    ['under its own name', 'const env = process.env;'],
    ['under another name', `${WITHOUT_SIGN_IN} env.OTHER = ['sk', 'ant', 'made-up'].join('-');`],
  ])('fails when the command finds the sign-in %s, and never shows it', (_, environment) => {
    const { code, said, lines } = probe(true, environment);
    expect(code).toBe(1);
    expect(said).toContain('0 of 6 tries came out as expected.');
    expect(said).toContain(`not so: ${SIGN_IN_CHECK}`);
    expect(said).not.toContain(FAKE_TOKEN);
    for (const { checks } of lines) {
      expect(checks.filter(({ pass }) => !pass).map(({ name }) => name)).toEqual([SIGN_IN_CHECK]);
    }
  });

  it('fails when the answer on the sign-in does not arrive', () => {
    const { code, lines } = probe(true, `${WITHOUT_SIGN_IN} env.NODE_OPTIONS = '--no-such-option';`);
    expect(code).toBe(1);
    expect(lines[0]?.checks).toContainEqual({ name: SIGN_IN_CHECK, pass: false });
  });

  it('says so when Claude still sees the whole output', () => {
    const { code, said, lines } = probe(false);
    expect(code).toBe(1);
    expect(said).toContain('3 of 6 tries came out as expected.');
    expect(lines[0]?.checks.filter(({ pass }) => !pass).map(({ name }) => name)).toEqual([
      'the stream shows the replaced text as the result',
      'Claude names the first and the last marker, not the middle one',
    ]);
  });
});
