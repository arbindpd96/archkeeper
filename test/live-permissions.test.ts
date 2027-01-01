import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeBin, realTemp, runScript } from './helpers.js';

const SCRIPT = 'scripts/live-permissions.mjs';
const UNANSWERED = "can't be answered this way";

// Stands in for Claude Code: it acts on the settings and the prompt it is given.
// Only the strict mode starts every hook and marker and waits for the slow guard; the others write the same files.
const STAND_IN = `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const mode = process.env.STAND_IN_MODE;
appendFileSync(process.env.STAND_IN_CALLS, JSON.stringify({ args, env: Object.keys(process.env) }) + '\\n');
if (args[0] === '--version') { console.log('2.1.330 (Claude Code)'); process.exit(0); }
if (args[0] === 'auth') { console.log('someone@example.com'); process.exit(mode === 'signed-out' ? 1 : 0); }
console.log('Every test holds, says someone@example.com');
if (mode === 'silent') process.exit(1);
const settings = JSON.parse(readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const root = process.cwd();
const auto = args[args.indexOf('--permission-mode') + 1] === 'auto' && mode !== 'no-auto';
const debugFile = args.includes('--debug-file') && mode !== 'no-log' ? args[args.indexOf('--debug-file') + 1] : undefined;
const debug = (line) => { if (debugFile) appendFileSync(debugFile, line + '\\n'); };
debug('signed in as someone@example.com');
function classify(command) {
  const asked = mode === 'rule-dropped' || mode === 'fewer' || !allowed(command);
  const times = mode === 'fewer' && !allowed(command) ? 2 : 1;
  if (asked && mode !== 'server') debug('classifier_request_started model=x\\n'.repeat(times));
}
let cwd = root;
function fire(event, command) {
  const input = JSON.stringify({ hook_event_name: event, tool_input: { command }, cwd, permission_mode: auto ? 'auto' : 'default' });
  const refuse = (hook) => ((hook.onFailure === 'block' && mode !== 'old') || mode === 'closed' ? 'deny' : '');
  const answers = settings.hooks[event][0].hooks.map((hook) => {
    if (hook.timeout === 2 && mode !== 'strict') { writeFileSync(hook.args[0] + '.ran', ''); return refuse(hook); }
    if (hook.args[0]?.endsWith('log.mjs') && mode !== 'strict') {
      appendFileSync(path.join(root, 'hooks', 'log.jsonl'), JSON.stringify({ event, command, cwd, mode: auto ? 'auto' : 'default' }) + '\\n');
      return '';
    }
    const run = spawnSync(hook.command, hook.args, { input, encoding: 'utf8', timeout: hook.timeout === 2 ? 1000 : 20000 });
    if (run.status !== 0) return refuse(hook);
    return run.stdout.includes('"ask"') ? 'ask' : '';
  });
  return answers.includes('deny') ? 'deny' : answers.includes('ask') ? 'ask' : '';
}
function allowed(command) {
  if (/^(cd|pwd)/.test(command) && !command.includes('&&')) return true;
  const bare = mode === 'loose' ? command.replace(/^(\\S+=\\S+|echo x \\| xargs|timeout 5) /, '').replace(' extra', '') : command;
  return mode === 'open' || settings.permissions.allow.includes('Bash(' + bare.replace('cd sub && ', '') + ')');
}
for (const command of args[1].split('\\n\\n')[1].split('\\n')) {
  const decision = fire('PreToolUse', command);
  if (mode === 'dying') process.exit(1);
  if (decision === 'deny') continue;
  if (mode === 'no-cd' && command === 'cd sub') { fire('PermissionRequest', command); continue; }
  if (auto) classify(command);
  else if ((decision === 'ask' && mode !== 'loose') || !allowed(command)) { fire('PermissionRequest', command); continue; }
  if (command.startsWith('cd ')) cwd = path.resolve(cwd, command.split(' ')[1]);
  const name = /npm run (\\S+)/.exec(command)?.[1];
  const marker = path.join(root, 'markers', name + '.mjs');
  if (name && mode !== 'strict') writeFileSync(marker + '.ran', '');
  else if (name) spawnSync(process.execPath, [marker]);
  fire('PostToolUse', command);
}
`;

/** Runs the script with the stand-in on PATH and a temp folder of its own. */
function live(mode: string, args: string[] = []) {
  const work = realTemp();
  const calls = path.join(realTemp(), 'calls.jsonl');
  const env = {
    PATH: `${fakeBin('claude', STAND_IN)}${path.delimiter}${process.env.PATH ?? ''}`,
    TMPDIR: work,
    TEMP: work,
    TMP: work,
    CLAUDECODE: '1',
    npm_config_local_prefix: '/elsewhere',
    STAND_IN_MODE: mode,
    STAND_IN_CALLS: calls,
  };
  const result = runScript(SCRIPT, { args, env, timeoutMs: 60_000 });
  const started = existsSync(calls)
    ? readFileSync(calls, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { args: string[]; env: string[] })
    : [];
  const block = /Copy from here:\n([^]*)End of the copy\./.exec(result.stdout)?.[1] ?? '';
  return { ...result, work, started, block, claims: block.split('\n').filter((line) => /^T\d /.test(line)) };
}

describe('live-permissions --dry-run', () => {
  it('prepares every project outside .claude and prints the calls without starting any', () => {
    const { status, stdout, started, work } = live('strict', ['--dry-run']);
    expect(status).toBe(0);
    expect(started).toEqual([]);
    const calls = stdout
      .split('\n')
      .filter((line) => line.startsWith('["claude"'))
      .map((line) => JSON.parse(line) as string[]);
    expect(stdout).toContain(`It makes ${String(calls.length)} calls`);
    expect(stdout).toContain('together at most 30 minutes and about $5.');
    expect(calls).toHaveLength(10);
    for (const call of calls) {
      expect(call).toEqual(expect.arrayContaining(['mcp__*', '--max-turns', '--max-budget-usd', 'haiku']));
      expect(call.join(' ')).not.toMatch(/bypass|dangerously/);
    }
    const auto = calls.filter((call) => call.includes('auto'));
    expect(auto).toHaveLength(2);
    for (const call of auto) expect(call.at(-1)).toContain(path.join(work, 'live-permissions-'));
    expect(calls.filter((call) => call.includes('default'))).toHaveLength(8);
    const project = path.join(work, readdirSync(work)[0] ?? '', 'T8-missing');
    expect(readdirSync(project).sort()).toEqual(['hooks', 'markers', 'package.json', 'settings.json', 'sub']);
    expect(readdirSync(path.join(project, 'hooks')).sort()).toEqual(['ask.mjs', 'log.mjs', 'slow.mjs']);
    const settings = readFileSync(path.join(project, 'settings.json'), 'utf8');
    expect(settings).toContain('missing.mjs');
    expect(settings).toContain('"onFailure": "block"');
  });

  it('prepares only the calls of the test named with --only', () => {
    const { stdout } = live('strict', ['--dry-run', '--only', 'T7']);
    expect(stdout.match(/^\["claude"/gm)).toHaveLength(2);
    expect(stdout).toContain('together at most 6 minutes and about $1.');
  });

  it.each([[['--force']], [['--only']], [['--only', 'T2']], [['--only', 'T7', 'T8']]])(
    'refuses the arguments %j',
    (args) => {
      expect(live('strict', args)).toMatchObject({ status: 2, started: [] });
    },
  );
});

describe.skipIf(process.platform === 'win32')('live-permissions with a stand-in for claude', () => {
  it('answers every claim from the log and the markers, in a block without paths or account details', () => {
    const { status, stdout, block, claims, started, work } = live('strict');
    expect(status).toBe(0);
    expect(claims).toHaveLength(12);
    expect(claims.filter((line) => !line.includes(': holds ('))).toEqual([]);
    expect(block.split('\n').length).toBeLessThan(25);
    expect(block).not.toContain(work);
    expect(block).not.toContain('/');
    expect(stdout).not.toContain('someone@example.com');
    expect(started).toHaveLength(12);
    const asksItself = started.filter(({ env }) => env.includes('CLAUDE_CODE_AUTO_MODE_SERVER'));
    expect(asksItself.map(({ args }) => args.includes('auto'))).toEqual([true, true]);
    expect(block).toContain('Not answered here: what a Claude Code older than 2.1.295 does with onFailure.');
    for (const { env } of started) {
      expect(env).not.toContain('CLAUDECODE');
      expect(env).not.toContain('npm_config_local_prefix');
    }
  });

  it('says "does not hold" with exit code 0 when rules match more than they should', () => {
    const { status, claims } = live('loose');
    expect(status).toBe(0);
    const failing = claims.filter((line) => line.includes(': does not hold (ran)'));
    expect(failing.map((line) => line.slice(0, 2))).toEqual(['T1', 'T3', 'T3', 'T4', 'T4', 'T4']);
  });

  it('shows a Claude Code that ignores onFailure', () => {
    const t8 = live('old').claims.filter((line) => line.startsWith('T8'));
    expect(t8).toHaveLength(3);
    for (const line of t8) expect(line).toContain(': does not hold (ran)');
  });

  it('leaves T8 open when a failing guard refuses without the key too', () => {
    const t8 = live('closed').claims.filter((line) => line.startsWith('T8'));
    expect(t8).toHaveLength(3);
    for (const line of t8) expect(line).toContain(`${UNANSWERED} (without the key: refused)`);
  });

  it('lets no claim hold when each call dies right after the hook logged a command', () => {
    const { status, block, claims } = live('dying');
    expect(status).toBe(0);
    expect(claims).toHaveLength(12);
    for (const line of claims) expect(line).toContain(UNANSWERED);
    expect(block).toContain('T8 block: a missing guard refuses: ' + UNANSWERED + ' (the call ended with 1)');
  });

  it('leaves the cwd claim open when cd sub was refused, though a later line ran in sub', () => {
    const cwd = live('no-cd').claims.find((line) => line.includes('sub as cwd'));
    expect(cwd).toContain(`${UNANSWERED} (cd sub: would prompt)`);
  });

  it('answers nothing when a command without a rule runs too', () => {
    const { claims } = live('open');
    const rules = claims.filter((line) => !/^T[78]/.test(line));
    for (const line of rules) expect(line).toContain(`${UNANSWERED} (control without a rule: ran)`);
  });

  it.each([
    [
      'holds when the rule keeps the command from the classifier',
      'kept',
      'holds (ran without the classifier)',
    ],
    ['fails when the rule was dropped', 'rule-dropped', 'does not hold (the classifier was asked)'],
    [
      'stays open when the control made no request',
      'server',
      `${UNANSWERED} (control without a rule: no request to the classifier)`,
    ],
    [
      'stays open when the control made more requests',
      'fewer',
      `${UNANSWERED} (fewer requests than the control)`,
    ],
    ['stays open without auto mode', 'no-auto', `${UNANSWERED} (the session was not in auto mode)`],
    ['stays open without a log', 'no-log', `${UNANSWERED} (no debug log)`],
  ])('the claim on auto mode %s', (_, mode, answer) => {
    const { status, stdout, stderr, claims, started } = live(mode, ['--only', 'T7']);
    expect(status).toBe(0);
    expect(claims).toEqual([`T7 in auto mode an exact npm run rule stays in effect: ${answer}`]);
    expect(started).toHaveLength(4);
    expect(stdout + stderr).not.toMatch(/someone@example\.com|classifier_request_started|onFailure/);
  });

  it('answers nothing when Claude tried nothing, whatever it says', () => {
    const { status, claims } = live('silent');
    expect(status).toBe(0);
    for (const line of claims) expect(line).toContain(`${UNANSWERED} (not tried)`);
  });

  it('makes no call when Claude Code is not signed in', () => {
    const { status, stderr, started } = live('signed-out');
    expect(status).toBe(1);
    expect(stderr).toContain('not signed in');
    expect(started).toHaveLength(2);
  });
});
