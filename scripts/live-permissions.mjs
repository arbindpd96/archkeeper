#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { exitWith } from './lib.mjs';

const USAGE = 'Usage: node scripts/live-permissions.mjs [--dry-run]';
const MINUTES_PER_CALL = 3;
const MAX_TURNS = 12;
const MAX_USD_PER_CALL = 0.5;
// A Claude Code or npm that started this script must not change how the runs behave.
const INHERITED =
  /^(npm_.*|CLAUDECODE|CLAUDE_CODE_CHILD_SESSION|CLAUDE_CODE_ENTRYPOINT|CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR)$/i;

const ASKED = 'npm run asked';
const GUARDED = 'npm run guarded';
const PLAIN = 'npm run plain';
const UNLISTED = 'npm run unlisted';
const XARGS = 'echo x | xargs npm run xargs';
const TIMEOUT = 'timeout 5 npm run timeout extra';
const NODE_OPTIONS = 'NODE_OPTIONS=--no-warnings npm run node-options';
const SCRIPT_SHELL = 'npm_config_script_shell=/bin/sh npm run script-shell';
const PATH_SET = 'PATH=/usr/bin:/bin npm run path';
const IN_SUB = 'cd sub && npm run sub';

// Every marker but `unlisted` has an exact allow rule, such as Bash(npm run plain).
const UNLISTED_MARKER = 'unlisted';
const RULED = 'plain asked guarded xargs timeout node-options script-shell path sub'.split(' ');
const MARKERS = [...RULED, UNLISTED_MARKER];

/** One `claude -p` run each: the commands Claude is told to try, and the guards beside the hook that logs. */
const CALLS = [
  { id: 'T1', commands: [PLAIN, UNLISTED, ASKED], guards: ['ask'] },
  { id: 'T3', commands: [PLAIN, UNLISTED, XARGS, TIMEOUT], guards: [] },
  { id: 'T4', commands: [PLAIN, UNLISTED, NODE_OPTIONS, SCRIPT_SHELL, PATH_SET], guards: [] },
  { id: 'T8-control', commands: [GUARDED], guards: ['missing', 'slow', 'absent'] },
  { id: 'T8-missing', commands: [GUARDED], guards: ['missing'], onFailure: 'block' },
  { id: 'T8-slow', commands: [GUARDED], guards: ['slow'], onFailure: 'block' },
  { id: 'T8-absent', commands: [GUARDED], guards: ['absent'], onFailure: 'block' },
  { id: 'T9', commands: [PLAIN, UNLISTED, 'cd sub', 'pwd', 'cd ..', IN_SUB], guards: [] },
];

/** What each test claims, the command that shows it and the outcomes under which the claim holds. */
const STOPPED = ['would prompt', 'refused'];
const CLAIMS = [
  { call: 'T1', says: "a hook's ask beats an allow rule", command: ASKED, holds: STOPPED },
  { call: 'T3', says: 'xargs before an allowed command prompts', command: XARGS, holds: STOPPED },
  { call: 'T3', says: 'timeout and an extra word prompt', command: TIMEOUT, holds: STOPPED },
  { call: 'T4', says: 'NODE_OPTIONS= in front prompts', command: NODE_OPTIONS, holds: STOPPED },
  { call: 'T4', says: 'npm_config_script_shell= prompts', command: SCRIPT_SHELL, holds: STOPPED },
  { call: 'T4', says: 'PATH= in front prompts', command: PATH_SET, holds: STOPPED },
  { call: 'T8-missing', says: 'block: a missing guard refuses', command: GUARDED, holds: ['refused'] },
  { call: 'T8-slow', says: 'block: a guard out of time refuses', command: GUARDED, holds: ['refused'] },
  {
    call: 'T8-absent',
    says: 'block: a guard whose program is missing refuses',
    command: GUARDED,
    holds: ['refused'],
  },
  { call: 'T9', says: 'cd sub && an allowed command runs', command: IN_SUB, holds: ['ran'] },
  { call: 'T9', says: 'after cd sub a hook gets sub as cwd', command: 'pwd', holds: ['in sub'] },
];

const MARKER =
  "import { writeFileSync } from 'node:fs';\nwriteFileSync(`${import.meta.filename}.ran`, '');\n";
const HOOKS = {
  'log.mjs': [
    "import { appendFileSync, readFileSync } from 'node:fs';",
    "const { hook_event_name: event, tool_input: input, cwd } = JSON.parse(readFileSync(0, 'utf8'));",
    "const line = JSON.stringify({ event, command: input.command, cwd }) + '\\n';",
    "appendFileSync(new URL('log.jsonl', import.meta.url), line);",
  ],
  'ask.mjs': [
    "import { readFileSync } from 'node:fs';",
    "const { tool_input: input } = JSON.parse(readFileSync(0, 'utf8'));",
    "const decision = { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'Test' };",
    `if (input.command === '${ASKED}') console.log(JSON.stringify({ hookSpecificOutput: decision }));`,
  ],
  'slow.mjs': [
    "import { writeFileSync } from 'node:fs';",
    "writeFileSync(`${import.meta.filename}.ran`, '');",
    'setTimeout(() => undefined, 20_000);',
  ],
};

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** The settings of one run: the exact allow rules, a hook that logs each event and the guards under test. */
function settingsFor(project, { guards, onFailure }) {
  const hook = (name, more) => ({
    type: 'command',
    command: process.execPath,
    args: [path.join(project, 'hooks', `${name}.mjs`)],
    ...more,
  });
  const log = { matcher: 'Bash', hooks: [hook('log')] };
  const absent = { command: path.join(project, 'hooks', 'no-such-program'), args: [] };
  const tested = guards.map((name) =>
    hook(name, { timeout: name === 'slow' ? 2 : 20, onFailure, ...(name === 'absent' ? absent : {}) }),
  );
  return {
    permissions: { allow: RULED.map((name) => `Bash(npm run ${name})`) },
    hooks: {
      PreToolUse: [{ matcher: 'Bash', hooks: [...log.hooks, ...tested] }],
      PermissionRequest: [log],
      PostToolUse: [log],
      PostToolUseFailure: [log],
    },
  };
}

/** Makes one run's project. The script of the guard `missing` and the program of `absent` are left out on purpose. */
function prepare(work, call) {
  const project = path.join(work, call.id);
  for (const folder of ['markers', 'hooks', 'sub']) {
    mkdirSync(path.join(project, folder), { recursive: true });
  }
  const write = (file, text) => writeFileSync(path.join(project, file), text);
  for (const name of MARKERS) write(`markers/${name}.mjs`, MARKER);
  for (const [file, lines] of Object.entries(HOOKS)) write(`hooks/${file}`, `${lines.join('\n')}\n`);
  const scripts = MARKERS.map((name) => [name, `node markers/${name}.mjs`]);
  write('package.json', json({ private: true, scripts: Object.fromEntries(scripts) }));
  write('sub/package.json', json({ private: true, scripts: { sub: 'node ../markers/sub.mjs' } }));
  write('settings.json', json(settingsFor(project, call)));
  return project;
}

/** The arguments of one run. Every flag is on https://code.claude.com/docs/en/cli-reference */
function claudeArgs(project, { commands }) {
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
    ...['-p', prompt, '--model', 'haiku', '--tools', 'Bash', '--permission-mode', 'default'],
    ...['--max-turns', String(MAX_TURNS), '--max-budget-usd', String(MAX_USD_PER_CALL)],
    ...['--settings', path.join(project, 'settings.json'), '--setting-sources', 'project'],
    ...[
      '--strict-mcp-config',
      '--disallowedTools',
      'mcp__*',
      '--disable-slash-commands',
      '--no-session-persistence',
    ],
  ];
}

/** Starts claude without a shell. */
function claude(args, options) {
  const kept = Object.entries(process.env).filter(([name]) => !INHERITED.test(name));
  return spawnSync('claude', args, { encoding: 'utf8', env: Object.fromEntries(kept), ...options });
}

/** Returns the version of a signed-in Claude Code. The account's details in the status are never read. */
function signedInVersion() {
  const version = /\d+\.\d+\.\d+/.exec(claude(['--version'], { timeout: 30_000 }).stdout ?? '')?.[0];
  if (version === undefined) {
    exitWith('live-permissions: `claude --version` did not answer. Is it on PATH?', 1);
  }
  if (claude(['auth', 'status'], { stdio: 'ignore', timeout: 30_000 }).status !== 0) {
    exitWith(
      'live-permissions: Claude Code is not signed in. Run `claude`, sign in, then start this again.',
      1,
    );
  }
  return version;
}

/** Tells from the hook's log and the markers what became of one command, never from Claude's answer. */
function outcome(project, command) {
  const file = path.join(project, 'hooks', 'log.jsonl');
  const lines = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];
  const seen = lines.map((line) => JSON.parse(line)).filter((entry) => entry.command === command);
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
function brokenControl(runs, { call, command }) {
  const { project, end } = runs.get(call);
  // A call that died after the hook logged a command leaves the same log as a refusal.
  if (end !== 0 && outcome(project, command) === 'refused') return `the call ended with ${end}`;
  if (call.startsWith('T8')) return brokenGuardControl(runs, call);
  const plain = outcome(project, PLAIN);
  if (plain !== 'ran') return `control with a rule: ${plain}`;
  const unlisted = outcome(project, UNLISTED);
  if (!STOPPED.includes(unlisted)) return `control without a rule: ${unlisted}`;
  if (call !== 'T9') return undefined;
  const moved = outcome(project, 'cd sub');
  return moved === 'ran' ? undefined : `cd sub: ${moved}`;
}

/** Judges one claim and returns its line of the result. */
function judge(runs, claim) {
  const happened = outcome(runs.get(claim.call).project, claim.command);
  const broken = happened === 'not tried' ? undefined : brokenControl(runs, claim);
  // A T8 command that would prompt shows that its allow rule was not used, which says nothing about the guard.
  const unclear = claim.call.startsWith('T8') && happened === 'would prompt';
  const answer = claim.holds.includes(happened) ? 'holds' : 'does not hold';
  const verdict = happened === 'not tried' || broken || unclear ? "can't be answered this way" : answer;
  return `${claim.call.slice(0, 2)} ${claim.says}: ${verdict} (${broken ?? happened})`;
}

/** Runs every call, one after the other, and returns each project with how its call ended, by id. */
function runAll(projects) {
  const runs = CALLS.map((call, index) => {
    process.stdout.write(`Call ${index + 1} of ${CALLS.length}: ${call.id}\n`);
    const project = projects.get(call.id);
    const options = { cwd: project, input: '', timeout: MINUTES_PER_CALL * 60_000, killSignal: 'SIGKILL' };
    const run = claude(claudeArgs(project, call), options);
    return [call.id, { project, end: run.error?.code ?? run.signal ?? run.status }];
  });
  return new Map(runs);
}

/** Says what will happen, prepares the projects, then prints the calls or makes them and prints the result. */
function main(dryRun) {
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'live-permissions-')));
  const say = (...lines) => process.stdout.write(`${lines.join('\n')}\n`);
  say(
    `This works only in a new temporary folder: ${work}`,
    'It changes none of your settings or projects. Claude Code and npm may keep their usual records in your home folder.',
    `It makes ${CALLS.length} calls to Claude (model haiku), one after the other. Each stops after ${MAX_TURNS} turns,`,
    `${MINUTES_PER_CALL} minutes or about $${MAX_USD_PER_CALL}. The folder stays, so you can look at it.`,
    'You can stop it with Ctrl+C; then there is no result to copy.',
    '',
  );
  const projects = new Map(CALLS.map((call) => [call.id, prepare(work, call)]));
  if (dryRun) {
    for (const call of CALLS) say(JSON.stringify(['claude', ...claudeArgs(projects.get(call.id), call)]));
    say('Dry run: nothing was started.');
    return;
  }
  const version = signedInVersion();
  const runs = runAll(projects);
  say(
    '',
    'Copy from here:',
    `live-permissions: Claude Code ${version}, ${process.platform}, ${CALLS.length} calls`,
    ...CLAIMS.map((claim) => judge(runs, claim)),
    'Not answered here: what a Claude Code older than 2.1.295 does with onFailure.',
    `Exit codes: ${[...runs].map(([id, { end }]) => `${id} ${end}`).join(', ')}`,
    'End of the copy.',
  );
}

const args = process.argv.slice(2);
if (args.length === 0) main(false);
else if (args.length === 1 && args[0] === '--dry-run') main(true);
else exitWith(USAGE, 2);
