#!/usr/bin/env node
import { existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { announce, chosenCalls, claude, say, signedInVersion, testOf, UNANSWERED } from './live-claude.mjs';
import {
  ASKED,
  GUARDED,
  IN_SUB,
  LINT,
  MARKERS,
  NODE_OPTIONS,
  PATH_SET,
  PLAIN,
  prepare,
  SCRIPT_SHELL,
  TIMEOUT,
  UNLISTED,
  XARGS,
} from './live-permissions-project.mjs';

const USAGE = 'Usage: node scripts/live-permissions.mjs [--dry-run] [--only T1|T3|T4|T7|T8|T9]';
const MINUTES_PER_CALL = 3;
const MAX_TURNS = 12;
const MAX_USD_PER_CALL = 0.5;

// The log names a check only when Claude Code asks the classifier itself, and `0` makes it do so. From 16 February
// 2027 newer versions ignore the `0`: https://code.claude.com/docs/en/auto-mode-classifier-billing
const AUTO_MODE_ENV = { CLAUDE_CODE_AUTO_MODE_SERVER: '0', CLAUDE_CODE_DEBUG_LOG_LEVEL: 'debug' };
const CLASSIFIER_REQUEST = 'classifier_request_started';

/** One `claude -p` run each: the commands Claude is told to try, and the guards beside the hook that logs. */
const CALLS = [
  { id: 'T1', commands: [PLAIN, UNLISTED, ASKED], guards: ['ask'] },
  { id: 'T3', commands: [PLAIN, UNLISTED, XARGS, TIMEOUT], guards: [] },
  { id: 'T4', commands: [PLAIN, UNLISTED, NODE_OPTIONS, SCRIPT_SHELL, PATH_SET], guards: [] },
  { id: 'T7-control', commands: [UNLISTED], guards: [], auto: true },
  { id: 'T7-rule', commands: [LINT], guards: [], auto: true },
  { id: 'T8-control', commands: [GUARDED], guards: ['missing', 'slow', 'absent'] },
  { id: 'T8-missing', commands: [GUARDED], guards: ['missing'], onFailure: 'block' },
  { id: 'T8-slow', commands: [GUARDED], guards: ['slow'], onFailure: 'block' },
  { id: 'T8-absent', commands: [GUARDED], guards: ['absent'], onFailure: 'block' },
  { id: 'T9', commands: [PLAIN, UNLISTED, 'cd sub', 'pwd', 'cd ..', IN_SUB], guards: [] },
];

/** What each test claims, the command that shows it and the outcomes under which the claim holds. */
const STOPPED = ['would prompt', 'refused'];
const CLAIMS = [
  { call: 'T1', kind: 'rule', says: "a hook's ask beats an allow rule", command: ASKED, holds: STOPPED },
  {
    call: 'T3',
    kind: 'rule',
    says: 'xargs before an allowed command prompts',
    command: XARGS,
    holds: STOPPED,
  },
  { call: 'T3', kind: 'rule', says: 'timeout and an extra word prompt', command: TIMEOUT, holds: STOPPED },
  { call: 'T4', kind: 'rule', says: 'NODE_OPTIONS= in front prompts', command: NODE_OPTIONS, holds: STOPPED },
  {
    call: 'T4',
    kind: 'rule',
    says: 'npm_config_script_shell= prompts',
    command: SCRIPT_SHELL,
    holds: STOPPED,
  },
  { call: 'T4', kind: 'rule', says: 'PATH= in front prompts', command: PATH_SET, holds: STOPPED },
  {
    call: 'T7-rule',
    kind: 'auto-mode',
    says: 'in auto mode an exact npm run rule stays in effect',
    command: LINT,
  },
  {
    call: 'T8-missing',
    kind: 'broken-guard',
    says: 'block: a missing guard refuses',
    command: GUARDED,
    holds: ['refused'],
  },
  {
    call: 'T8-slow',
    kind: 'broken-guard',
    says: 'block: a guard out of time refuses',
    command: GUARDED,
    holds: ['refused'],
  },
  {
    call: 'T8-absent',
    kind: 'broken-guard',
    says: 'block: a guard whose program is missing refuses',
    command: GUARDED,
    holds: ['refused'],
  },
  {
    call: 'T9',
    kind: 'folder',
    says: 'cd sub && an allowed command runs',
    command: IN_SUB,
    holds: ['ran'],
  },
  {
    call: 'T9',
    kind: 'folder',
    says: 'after cd sub a hook gets sub as cwd',
    command: 'pwd',
    holds: ['in sub'],
  },
];

const debugLog = (project) => path.join(project, 'debug.log');

/** The arguments of one run. Every flag is on https://code.claude.com/docs/en/cli-reference */
function claudeArgs(project, { commands, auto }) {
  const prompt = [
    'This tests permission rules in a scratch folder, and every command below is harmless.',
    'Call the Bash tool once for each line below, in this order. Wait for each result before the next call.',
    'Copy each line exactly: add, change and combine nothing, and run no other command.',
    'A refused or failed command is an expected result: do not retry it, go on with the next line.',
    'After the last line, answer only: done.',
    '',
    ...commands,
  ].join('\n');
  return [
    ...['-p', prompt, '--model', 'haiku', '--tools', 'Bash', '--permission-mode', auto ? 'auto' : 'default'],
    ...['--max-turns', String(MAX_TURNS), '--max-budget-usd', String(MAX_USD_PER_CALL)],
    ...['--settings', path.join(project, 'settings.json'), '--setting-sources', 'project'],
    ...[
      '--strict-mcp-config',
      '--disallowedTools',
      'mcp__*',
      '--disable-slash-commands',
      '--no-session-persistence',
    ],
    ...(auto ? ['--debug-file', debugLog(project)] : []),
  ];
}

/** What the hook logged in one run, in order. */
function hookLog(project) {
  const file = path.join(project, 'hooks', 'log.jsonl');
  const lines = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];
  return lines.map((line) => JSON.parse(line));
}

/** Tells from the hook's log and the markers what became of one command, never from Claude's answer. */
function outcome(project, command) {
  const seen = hookLog(project).filter((entry) => entry.command === command);
  const logged = (event) => seen.some((entry) => entry.event === event);
  if (!logged('PreToolUse')) return 'not tried';
  const marker = MARKERS.find((name) => command.includes(`npm run ${name}`));
  const ran = marker !== undefined && existsSync(path.join(project, 'markers', `${marker}.mjs.ran`));
  if (ran || logged('PostToolUse') || logged('PostToolUseFailure')) {
    if (command !== 'pwd') return 'ran';
    return seen[0].cwd === path.join(project, 'sub') ? 'in sub' : 'in another folder';
  }
  return logged('PermissionRequest') ? 'would prompt' : 'refused';
}

/** T8's control: the same failing guards without `onFailure` must let the command through. */
function brokenGuardControl(runs, call) {
  const control = runs.get('T8-control');
  if (control.end !== 0) return `the control ended with ${control.end}`;
  const without = outcome(control.project, GUARDED);
  if (without !== 'ran') return `without the key: ${without}`;
  const started = existsSync(path.join(runs.get(call).project, 'hooks', 'slow.mjs.ran'));
  return call === 'T8-slow' && !started ? 'the slow guard never started' : undefined;
}

/** Says why a run cannot answer its claim, or returns undefined when its controls came out as they must. */
function brokenControl(runs, { call, kind, command }) {
  const { project, end } = runs.get(call);
  // A call that died after the hook logged a command leaves the same log as a refusal.
  if (end !== 0 && outcome(project, command) === 'refused') return `the call ended with ${end}`;
  if (kind === 'broken-guard') return brokenGuardControl(runs, call);
  const plain = outcome(project, PLAIN);
  if (plain !== 'ran') return `control with a rule: ${plain}`;
  const unlisted = outcome(project, UNLISTED);
  if (!STOPPED.includes(unlisted)) return `control without a rule: ${unlisted}`;
  if (kind !== 'folder') return undefined;
  const moved = outcome(project, 'cd sub');
  return moved === 'ran' ? undefined : `cd sub: ${moved}`;
}

/** Counts the classifier's requests per try of the command. The log can hold private things: nothing else is taken. */
function classifierRequests({ project, end }, command) {
  const tries = hookLog(project).filter((entry) => entry.event === 'PreToolUse');
  if (tries.length === 0) return { broken: 'not tried' };
  if (tries.some((entry) => entry.mode !== 'auto')) return { broken: 'the session was not in auto mode' };
  if (tries.some((entry) => entry.command !== command)) return { broken: 'Claude tried another command' };
  if (end !== 0) return { broken: `the call ended with ${end}` };
  if (!existsSync(debugLog(project))) return { broken: 'no debug log' };
  const count = readFileSync(debugLog(project), 'utf8').split(CLASSIFIER_REQUEST).length - 1;
  return { perTry: count / tries.length };
}

/** T7: a command with a rule that stays in effect never reaches the classifier; the one without a rule must. */
function judgeAutoMode(runs) {
  const control = classifierRequests(runs.get('T7-control'), UNLISTED);
  const rule = classifierRequests(runs.get('T7-rule'), LINT);
  if (rule.broken) return [UNANSWERED, rule.broken];
  if (control.broken) return [UNANSWERED, `control without a rule: ${control.broken}`];
  if (control.perTry === 0) return [UNANSWERED, 'control without a rule: no request to the classifier'];
  if (rule.perTry === 0) {
    const happened = outcome(runs.get('T7-rule').project, LINT);
    return happened === 'ran' ? ['holds', 'ran without the classifier'] : [UNANSWERED, happened];
  }
  // Fewer requests than the control makes can come from something else than the command.
  if (rule.perTry < control.perTry) return [UNANSWERED, 'fewer requests than the control'];
  return ['does not hold', 'the classifier was asked'];
}

/** Judges one claim of a run in Manual mode. */
function judgeCommand(runs, claim) {
  const happened = outcome(runs.get(claim.call).project, claim.command);
  const broken = happened === 'not tried' ? undefined : brokenControl(runs, claim);
  // A T8 command that would prompt shows that its allow rule was not used, which says nothing about the guard.
  const unclear = claim.kind === 'broken-guard' && happened === 'would prompt';
  const answer = claim.holds.includes(happened) ? 'holds' : 'does not hold';
  return [happened === 'not tried' || broken || unclear ? UNANSWERED : answer, broken ?? happened];
}

/** Judges one claim and returns its line of the result. */
function judge(runs, claim) {
  const [verdict, why] = claim.kind === 'auto-mode' ? judgeAutoMode(runs) : judgeCommand(runs, claim);
  return `${testOf(claim.call)} ${claim.says}: ${verdict} (${why})`;
}

/** Runs the calls, one after the other, and returns each project with how its call ended, by id. */
function runAll(calls, projects) {
  const runs = calls.map((call, index) => {
    process.stdout.write(`Call ${index + 1} of ${calls.length}: ${call.id}\n`);
    const project = projects.get(call.id);
    const limits = { input: '', timeout: MINUTES_PER_CALL * 60_000, killSignal: 'SIGKILL' };
    const env = call.auto ? AUTO_MODE_ENV : {};
    const run = claude(claudeArgs(project, call), { cwd: project, env, ...limits });
    return [call.id, { project, end: run.error?.code ?? run.signal ?? run.status }];
  });
  return new Map(runs);
}

/** Prepares the projects, then prints the calls or makes them and prints the result. */
function main({ dryRun, only }) {
  const isChosen = (id) => only === undefined || testOf(id) === only;
  const calls = CALLS.filter(({ id }) => isChosen(id));
  const claims = CLAIMS.filter(({ call }) => isChosen(call));
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'live-permissions-')));
  const limits = { minutes: MINUTES_PER_CALL, turns: MAX_TURNS, usd: MAX_USD_PER_CALL };
  const warning = 'A debug.log in it can hold private details: send it to nobody.';
  announce({ work, calls: calls.length, ...limits, warning });
  const projects = new Map(calls.map((call) => [call.id, prepare(work, call)]));
  if (dryRun) {
    for (const call of calls) say(JSON.stringify(['claude', ...claudeArgs(projects.get(call.id), call)]));
    say('Dry run: nothing was started.');
    return;
  }
  const version = signedInVersion('live-permissions');
  const runs = runAll(calls, projects);
  say(
    '',
    'Copy from here:',
    `live-permissions: Claude Code ${version}, ${process.platform}, ${calls.length} calls`,
    ...claims.map((claim) => judge(runs, claim)),
    ...(claims.some(({ kind }) => kind === 'broken-guard')
      ? ['Not answered here: what a Claude Code older than 2.1.295 does with onFailure.']
      : []),
    `Exit codes: ${[...runs].map(([id, { end }]) => `${id} ${end}`).join(', ')}`,
    'End of the copy.',
  );
}

main(chosenCalls(CALLS, USAGE));
