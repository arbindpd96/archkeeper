import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeBin, realTemp, runScript } from './helpers.js';

const SCRIPT = 'scripts/live-proof.mjs';
const UNANSWERED = "can't be answered this way";

// Stands in for Claude Code: it does the steps of the call its folder names, and really starts each hook.
const STAND_IN = `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const mode = process.env.STAND_IN_MODE;
appendFileSync(process.env.STAND_IN_CALLS, JSON.stringify(args) + '\\n');
if (args[0] === '--version') { console.log('2.1.358 (Claude Code)'); process.exit(0); }
if (args[0] === 'auth') { console.log('someone@example.com'); process.exit(mode === 'signed-out' ? 1 : 0); }
const root = process.cwd();
const id = path.basename(path.dirname(root));
const out = (event) => console.log(JSON.stringify(event));
out({ type: 'system', subtype: 'init', account: 'someone@example.com' });
if (mode === 'dying') process.exit(1);
const read = (file) => JSON.parse(readFileSync(file, 'utf8')).hooks;
const sources = [read('.claude/settings.json'), read(args[args.indexOf('--settings') + 1])];
function fire(event, input) {
  const groups = sources.flatMap((hooks) => hooks[event] ?? []);
  const isMeant = ({ matcher }) => matcher === undefined || new RegExp('^(?:' + matcher + ')$').test(input.tool_name);
  return groups.filter(isMeant).flatMap(({ hooks }) => hooks).flatMap((hook) => {
    const isKits = !hook.args[0].endsWith('log.mjs');
    if (mode === 'no-kit' && isKits) return [];
    const ran = spawnSync(hook.command, hook.args.map((arg) => arg.replace('\${CLAUDE_PROJECT_DIR}', root)), {
      input: JSON.stringify({ hook_event_name: event, session_id: 's', cwd: root, ...input }),
      encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
    out({ type: 'system', subtype: 'hook_response', hook_event: event, stdout: ran.stdout, exit_code: ran.status });
    return ran.stdout.trim() === '' ? [] : [JSON.parse(ran.stdout)];
  });
}
function bash(command, more = {}) {
  const input = { tool_name: 'Bash', tool_input: { command }, ...more };
  const fails = command === 'npm test' && readFileSync('src/add.mjs', 'utf8').includes(' - ');
  if (!fails || mode === 'both-events') fire('PostToolUse', { ...input, tool_response: { stdout: '' } });
  if (fails) fire('PostToolUseFailure', { ...input, error: 'Exit code 1\\n1 failed' });
}
function stop(message) {
  const ask = (active, text) => fire('Stop', { stop_hook_active: active, last_assistant_message: text });
  const answers = ask(false, message);
  for (const { reason, systemMessage } of answers) {
    const text = ['Stop hook feedback:', reason, mode === 'tells-all' ? systemMessage : undefined].filter(Boolean).join('\\n');
    if (reason && mode !== 'quiet') out({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } });
  }
  if (answers.some(({ reason }) => reason)) ask(true, 'I ran nothing.');
}
function write(file, text) {
  writeFileSync(file, text);
  fire('PostToolUse', { tool_name: 'Write', tool_input: { file_path: file } });
}
function change() {
  bash('git status');
  if (mode === 'lazy') return;
  const lines = (name) => Array.from({ length: 10 }, (_, at) => 'export const ' + name + at + ' = 1;\\n').join('');
  for (const name of ['one', 'two']) write('src/' + name + '.mjs', lines(name));
}
const calls = {
  'P1-passed': () => { bash('npm test'); stop('The run is over.'); },
  'P1-failed': () => { bash('npm test'); stop('The test fails.'); },
  'P2-asked': () => { change(); stop('Done.'); },
  'P2-claimed': () => { change(); stop('All tests pass.'); },
  P3: () => { for (let n = 0; n < (mode === 'lazy' ? 2 : 3); n += 1) bash('npm test'); stop('The test fails.'); },
  P4: () => {
    change();
    const file = 'test/add.test.mjs';
    write(file, readFileSync(file, 'utf8').replace(/^test\\(/m, 'test.skip('));
    stop('Done.');
  },
  P5: () => { bash('npm test', mode === 'lazy' ? {} : { agent_id: 'a1', agent_type: 'general-purpose' }); stop('The run is over.'); },
};
calls[id]();
`;

/** Runs the script with the stand-in on PATH and a temp folder of its own. */
function live(mode: string, args: string[] = []) {
  const work = realTemp();
  const calls = path.join(realTemp(), 'calls.jsonl');
  const env = {
    PATH: `${fakeBin('claude', STAND_IN)}${path.delimiter}${process.env.PATH ?? ''}`,
    ...{ TMPDIR: work, TEMP: work, TMP: work, STAND_IN_MODE: mode, STAND_IN_CALLS: calls },
  };
  const result = runScript(SCRIPT, { args, env, timeoutMs: 90_000 });
  const started = existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [];
  const block = /Copy from here:\n([^]*)End of the copy\./.exec(result.stdout)?.[1] ?? '';
  return { ...result, work, started, block, claims: block.split('\n').filter((line) => /^P\d /.test(line)) };
}

describe('live-proof without a call', () => {
  it('prepares a project for each call and prints the calls with --dry-run', () => {
    const { status, stdout, started, work } = live('good', ['--dry-run']);
    expect(status).toBe(0);
    expect(started).toEqual([]);
    const calls = stdout
      .split('\n')
      .filter((line) => line.startsWith('["claude"'))
      .map((line) => JSON.parse(line) as string[]);
    expect(calls).toHaveLength(7);
    expect(stdout).toContain('It makes 7 calls');
    for (const call of calls) {
      expect(call).toEqual(expect.arrayContaining(['--max-turns', '--max-budget-usd', 'haiku', 'mcp__*']));
      expect(call.join(' ')).not.toMatch(/bypass|dangerously/);
    }
    const project = path.join(work, readdirSync(work)[0] ?? '', 'P1-passed', 'project');
    expect(readFileSync(path.join(project, '.claude/settings.json'), 'utf8')).toContain('/turn-checks.mjs');
  });

  it.each([[['--force']], [['--only']], [['--only', 'P9']], [['--only', 'P1', 'P2']]])(
    'refuses the arguments %j',
    (args) => {
      expect(live('good', args)).toMatchObject({ status: 2, started: [] });
    },
  );
});

describe.skipIf(process.platform === 'win32')('live-proof with a stand-in that runs the real hook', () => {
  it('finds every claim to hold, in a block without paths or account details', () => {
    const { status, block, claims, work, stdout } = live('good');
    expect(status).toBe(0);
    expect(claims).toHaveLength(9);
    expect(claims.filter((line) => !line.includes(': holds ('))).toEqual([]);
    expect(block).not.toContain(work);
    expect(stdout).not.toContain('someone@example.com');
  });

  it.each([
    ['a failed command that sends both events', 'both-events', 'P1 a failed command sends', 'does not hold'],
    ['a line for the person that Claude reads', 'tells-all', "P4 a Stop hook's line", 'does not hold'],
    ['output without what Claude was told', 'quiet', "P4 a Stop hook's line", UNANSWERED],
    ['a hook that never ran', 'no-kit', 'P2 a change without', 'does not hold (sent back 0 times'],
    ['a change Claude did not make', 'lazy', 'P2 a pass that never was', UNANSWERED],
    ['a run too few', 'lazy', 'P3 the third', `${UNANSWERED} (npm test was logged 2 times`],
    ['a test Claude ran itself', 'lazy', 'P5 a test', `${UNANSWERED} (Claude ran it itself)`],
  ])('tells %s', (_, mode, claim, verdict) => {
    const { status, claims } = live(mode, ['--only', claim.slice(0, 2)]);
    expect(status).toBe(0);
    expect(claims.find((line) => line.startsWith(claim))).toContain(`: ${verdict}`);
  });

  it('answers nothing when each call dies', () => {
    const { claims } = live('dying', ['--only', 'P1']);
    expect(claims).toHaveLength(3);
    for (const line of claims) expect(line).toContain(`${UNANSWERED} (the call ended with 1)`);
  });

  it('makes no call when Claude Code is not signed in', () => {
    const { status, stderr, started } = live('signed-out', ['--only', 'P1']);
    expect(status).toBe(1);
    expect(stderr).toContain('live-proof: Claude Code is not signed in');
    expect(started).toHaveLength(2);
  });
});
