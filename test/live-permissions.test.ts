import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeBin, realTemp, runScript } from './helpers.js';

const SCRIPT = 'scripts/live-permissions.mjs';
const UNANSWERED = "can't be answered this way";

// Stands in for Claude Code: it runs the real hooks of the settings it is given, and the real markers.
const STAND_IN = `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const { appendFileSync, readFileSync } = require('node:fs');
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
let cwd = root;
function fire(event, command) {
  const input = JSON.stringify({ hook_event_name: event, tool_input: { command }, cwd });
  const answers = settings.hooks[event][0].hooks.map((hook) => {
    const run = spawnSync(hook.command, hook.args, { input, encoding: 'utf8', timeout: hook.timeout === 2 ? 1000 : 20000 });
    if (run.status !== 0) return (hook.onFailure === 'block' && mode !== 'old') || mode === 'closed' ? 'deny' : '';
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
  if (decision === 'deny') continue;
  if ((decision === 'ask' && mode !== 'loose') || !allowed(command)) { fire('PermissionRequest', command); continue; }
  if (command.startsWith('cd ')) cwd = path.resolve(cwd, command.split(' ')[1]);
  const name = /npm run (\\S+)/.exec(command)?.[1];
  if (name) spawnSync(process.execPath, [path.join(root, 'markers', name + '.mjs')]);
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
    expect(calls).toHaveLength(7);
    for (const call of calls) {
      expect(call).toEqual(expect.arrayContaining(['--max-turns', '--max-budget-usd', 'haiku', 'default']));
      expect(call.join(' ')).not.toMatch(/bypass|dangerously/);
    }
    const project = path.join(work, readdirSync(work)[0] ?? '', 'T8-missing');
    expect(readdirSync(project).sort()).toEqual(['hooks', 'markers', 'package.json', 'settings.json', 'sub']);
    expect(readdirSync(path.join(project, 'hooks')).sort()).toEqual(['ask.mjs', 'log.mjs', 'slow.mjs']);
    const settings = readFileSync(path.join(project, 'settings.json'), 'utf8');
    expect(settings).toContain('missing.mjs');
    expect(settings).toContain('"onFailure": "block"');
  });

  it('refuses an argument it does not know', () => {
    expect(runScript(SCRIPT, { args: ['--force'] })).toMatchObject({ status: 2 });
  });
});

describe.skipIf(process.platform === 'win32')('live-permissions with a stand-in for claude', () => {
  it('answers every claim from the log and the markers, in a block without paths or account details', () => {
    const { status, stdout, block, claims, started, work } = live('strict');
    expect(status).toBe(0);
    expect(claims).toHaveLength(10);
    expect(claims.filter((line) => !line.includes(': holds ('))).toEqual([]);
    expect(block.split('\n').length).toBeLessThan(25);
    expect(block).not.toContain(work);
    expect(block).not.toContain('/');
    expect(stdout).not.toContain('someone@example.com');
    expect(started).toHaveLength(9);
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
    expect(t8).toHaveLength(2);
    for (const line of t8) expect(line).toContain(': does not hold (ran)');
  });

  it('leaves T8 open when a failing guard refuses without the key too', () => {
    const t8 = live('closed').claims.filter((line) => line.startsWith('T8'));
    expect(t8).toHaveLength(2);
    for (const line of t8) expect(line).toContain(`${UNANSWERED} (without the key: refused)`);
  });

  it('answers nothing when a command without a rule runs too', () => {
    const { claims } = live('open');
    const rules = claims.filter((line) => !line.startsWith('T8'));
    for (const line of rules) expect(line).toContain(`${UNANSWERED} (control without a rule: ran)`);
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
