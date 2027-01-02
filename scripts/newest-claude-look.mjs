import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const LIMIT_MS = 60_000;
const ASK = ['-p', 'hello', '--model', 'haiku', '--max-turns', '1', '--max-budget-usd', '0.01'];
const STREAM = ['--output-format', 'stream-json', '--verbose', '--include-hook-events'];
const ALONE = ['--strict-mcp-config', '--no-session-persistence'];
// Nobody may be signed in, and a program of the day gets nothing of the workflow's own.
const KEPT_BACK = /^(?:ANTHROPIC|CLAUDE|GITHUB|ACTIONS|GH)_/i;
const EVENTS = ['SessionStart', 'UserPromptSubmit'];
// The fields that the kit's hooks read, as far as a start without a sign-in shows them.
const WE_READ = { SessionStart: ['session_id', 'source'] };
const TOOL_EVENTS = ['PreToolUse', 'PostToolUse'];

const FIELD_NAMES_HOOK = `import { appendFileSync, readFileSync } from 'node:fs';
const input = JSON.parse(readFileSync(0, 'utf8'));
const line = JSON.stringify({ event: input.hook_event_name, fields: Object.keys(input) });
appendFileSync(process.argv[2], line + '\\n');
`;

function jsonOf(line) {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

const recordsIn = (text) =>
  text
    .split('\n')
    .map(jsonOf)
    .filter((record) => typeof record === 'object' && record !== null);

/** An empty home whose personal settings hold one hook: it writes down the names of the fields it was given. */
function prepareHome(work) {
  const config = path.join(work, 'config');
  mkdirSync(config, { recursive: true });
  const [hook, fields] = [path.join(work, 'field-names.mjs'), path.join(work, 'fields.jsonl')];
  writeFileSync(hook, FIELD_NAMES_HOOK);
  const entry = { hooks: [{ type: 'command', command: 'node', args: [hook, fields] }] };
  const hooks = Object.fromEntries(EVENTS.map((event) => [event, [entry]]));
  writeFileSync(path.join(config, 'settings.json'), JSON.stringify({ hooks }));
  const kept = Object.entries(process.env).filter(([name]) => !KEPT_BACK.test(name));
  const quiet = { DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };
  const home = { HOME: work, USERPROFILE: work, CLAUDE_CONFIG_DIR: config };
  return { fields, env: { ...Object.fromEntries(kept), ...quiet, ...home } };
}

/**
 * Starts Claude Code once in a project, signed out, and returns what its stream and its hooks showed.
 * It calls the start hooks before it refuses, so this needs no model. `work` is an empty folder for the home.
 */
export function lookAt({ command: [program, ...first], project, work }) {
  const { fields, env } = prepareHome(work);
  const args = [...first, ...ASK, ...STREAM, ...ALONE];
  // Its exit code says nothing: it is 1 whether the hooks ran or not, since nobody is signed in.
  const options = { cwd: project, env, encoding: 'utf8', timeout: LIMIT_MS, maxBuffer: 64 * 1024 * 1024 };
  const { stdout, error } = spawnSync(program, args, options);
  const events = recordsIn(stdout ?? '').filter(({ type }) => type === 'system');
  const init = events.find(({ subtype }) => subtype === 'init');
  const given = existsSync(fields) ? recordsIn(readFileSync(fields, 'utf8')) : [];
  return {
    problem: error?.message,
    version: init?.claude_code_version,
    init: Object.keys(init ?? {}),
    tools: init?.tools ?? [],
    hooks: Object.fromEntries(given.map((one) => [one.event, one.fields])),
    answers: events
      .filter(({ subtype }) => subtype === 'hook_response')
      .map(({ hook_event: event, exit_code: exitCode, output = '', stderr = '' }) => {
        return { event, exitCode, output, stderr };
      }),
  };
}

const saysSomething = ({ output }) =>
  typeof jsonOf(output)?.hookSpecificOutput?.additionalContext === 'string';
const oneLine = (text) => text.replaceAll(/\s+/g, ' ').trim().slice(0, 300);

function startHookProblems(answers) {
  const started = answers.filter(({ event }) => event === 'SessionStart');
  const failed = started.filter(({ exitCode }) => exitCode !== 0);
  if (failed.length > 0) {
    return failed.map(
      ({ exitCode, stderr }) => `A start hook ended with ${String(exitCode)}: ${oneLine(stderr)}`,
    );
  }
  return started.some(saysSomething)
    ? []
    : ["The kit's start hook was not called, or its answer did not arrive."];
}

/** The matchers for tools in a project's settings of which Claude Code offers not a single name. */
function unmatched(settings, tools) {
  const matchers = TOOL_EVENTS.flatMap((event) => settings.hooks?.[event] ?? []).map(
    ({ matcher }) => matcher,
  );
  const named = [...new Set(matchers)].filter((matcher) => matcher !== undefined && matcher !== '');
  // Old names may stay in a matcher, such as MultiEdit, so one that is offered is enough.
  return named.filter((matcher) => !matcher.split('|').some((name) => tools.includes(name)));
}

function missingFields(hooks) {
  return Object.entries(WE_READ).flatMap(([event, names]) =>
    names
      .filter((name) => !(hooks[event] ?? []).includes(name))
      .map((name) => `${event} no longer gives the field ${name}, which our hooks read.`),
  );
}

function changes(what, before, now) {
  const fresh = now.filter((name) => !before.includes(name));
  const gone = before.filter((name) => !now.includes(name));
  return [
    ...(fresh.length > 0 ? [`New ${what}: ${fresh.join(', ')}`] : []),
    ...(gone.length > 0 ? [`Gone ${what}: ${gone.join(', ')}`] : []),
  ];
}

/** What is broken for the kit, and what is only different from the recorded file. Only the first is a failure. */
export function judge(seen, recorded, settings) {
  if (seen.version === undefined) {
    return { broken: [`Claude Code printed no init line. ${seen.problem ?? ''}`.trim()], different: [] };
  }
  const broken = [
    ...startHookProblems(seen.answers),
    ...missingFields(seen.hooks),
    ...unmatched(settings, seen.tools).map(
      (matcher) => `Claude Code offers no tool of the matcher ${matcher}.`,
    ),
  ];
  const different = [
    ...(seen.version === recorded.version
      ? []
      : [`Version ${seen.version}, recorded was ${recorded.version}`]),
    ...changes('keys in the init line', recorded.init, seen.init),
    ...changes('tools', recorded.tools, seen.tools),
    ...EVENTS.flatMap((event) =>
      changes(`fields for ${event}`, recorded.hooks[event] ?? [], seen.hooks[event] ?? []),
    ),
  ];
  return { broken, different };
}
