import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const ASKED = 'npm run asked';
export const GUARDED = 'npm run guarded';
export const PLAIN = 'npm run plain';
export const UNLISTED = 'npm run unlisted';
export const LINT = 'npm run lint';
export const XARGS = 'echo x | xargs npm run xargs';
export const TIMEOUT = 'timeout 5 npm run timeout extra';
export const NODE_OPTIONS = 'NODE_OPTIONS=--no-warnings npm run node-options';
export const SCRIPT_SHELL = 'npm_config_script_shell=/bin/sh npm run script-shell';
export const PATH_SET = 'PATH=/usr/bin:/bin npm run path';
export const IN_SUB = 'cd sub && npm run sub';

// Every marker but `unlisted` has an exact allow rule, such as Bash(npm run plain).
const UNLISTED_MARKER = 'unlisted';
const RULED = 'plain asked guarded lint xargs timeout node-options script-shell path sub'.split(' ');
export const MARKERS = [...RULED, UNLISTED_MARKER];

const MARKER =
  "import { writeFileSync } from 'node:fs';\nwriteFileSync(`${import.meta.filename}.ran`, '');\n";
const HOOKS = {
  'log.mjs': [
    "import { appendFileSync, readFileSync } from 'node:fs';",
    "const { hook_event_name: event, tool_input: input, cwd, permission_mode: mode } = JSON.parse(readFileSync(0, 'utf8'));",
    "const line = JSON.stringify({ event, command: input.command, cwd, mode }) + '\\n';",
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
export function prepare(work, call) {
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
