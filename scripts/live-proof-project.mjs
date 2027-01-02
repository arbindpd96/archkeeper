import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../src/core/brand.ts';
import { exitWith } from './lib.mjs';
import { commitAll, configureGit, projectGit } from './live-projects.mjs';

// The sources need no build of the CLI, which a test run does not make; the hooks come from dist either way.
const FROM_SOURCE = ['--no-warnings', '--import', new URL('ts-resolve.mjs', import.meta.url).href];
const CLI = path.resolve(import.meta.dirname, '..', 'src', 'cli', 'bin.ts');
const CHECKS = path.join(BRAND.stateDir, 'local', 'checks.json');

export const TEST = 'npm test';
export const LOOK = 'git status';
/** The files Claude makes. Ten lines in each, since up to 10 lines in all are a small change that nobody asks about. */
export const NEW_FILES = ['src/one.mjs', 'src/two.mjs'];
export const TEST_FILE = 'test/add.test.mjs';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

const add = (sign) => `export const add = (a, b) => a ${sign} b;\n`;
const ADD_TEST = [
  "import assert from 'node:assert/strict';",
  "import { test } from 'node:test';",
  "import { add } from '../src/add.mjs';",
  '',
  "test('adds', () => {",
  '  assert.equal(add(2, 3), 5);',
  '});',
  '',
].join('\n');
const MEMORY = [
  '# Feature: greeting',
  '',
  'Status: in progress | Branch: main',
  '',
  '## Next step',
  '',
  'Write the greeting.',
  '',
].join('\n');

// Beside the kit's hook: which tool call sent which event, and whether a subagent made it.
const LOG = [
  "import { appendFileSync, readFileSync } from 'node:fs';",
  "const input = JSON.parse(readFileSync(0, 'utf8'));",
  'const line = { event: input.hook_event_name, command: input.tool_input?.command, agent: input.agent_id };',
  "appendFileSync(new URL('log.jsonl', import.meta.url), JSON.stringify(line) + '\\n');",
  '',
].join('\n');

/** The files of one call: its project, and beside it what the call reads and writes. */
export const placesOf = (work, id) => ({
  project: path.join(work, id, 'project'),
  settings: path.join(work, id, 'settings.json'),
  log: path.join(work, id, 'log.jsonl'),
  stream: path.join(work, id, 'stream.jsonl'),
});

function settingsFor(folder) {
  const log = { type: 'command', command: process.execPath, args: [path.join(folder, 'log.mjs')] };
  const onBash = [{ matcher: 'Bash', hooks: [log] }];
  return {
    permissions: { allow: [`Bash(${TEST})`, `Bash(${LOOK})`] },
    hooks: { PostToolUse: onBash, PostToolUseFailure: onBash, Stop: [{ hooks: [log] }] },
  };
}

function setUp(project, hasMemory) {
  const parts = hasMemory ? [] : ['--modules=-feature-memory'];
  const args = [...FROM_SOURCE, CLI, 'init', '--yes', '--preset', 'small', ...parts];
  const ran = spawnSync(process.execPath, args, { cwd: project, encoding: 'utf8' });
  if (ran.status !== 0) {
    exitWith(
      `live-proof: the setup exited ${ran.status}. Run npm run build first.\n${ran.stdout}${ran.stderr}`,
      1,
    );
  }
}

/** Makes one call's project: a source file with its test, set up with this kit and committed. */
export function prepare(work, { id, broken = false, memory = false }) {
  const { project, settings } = placesOf(work, id);
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    writeFileSync(path.join(project, file), text);
  };
  write('package.json', json({ private: true, type: 'module', scripts: { test: 'node --test' } }));
  write('src/add.mjs', add(broken ? '-' : '+'));
  write(TEST_FILE, ADD_TEST);
  if (memory) write('docs/features/greeting/MEMORY.md', MEMORY);
  const folder = path.dirname(project);
  writeFileSync(path.join(folder, 'log.mjs'), LOG);
  writeFileSync(settings, json(settingsFor(folder)));
  projectGit(project, 'init', '-q', '-b', 'main', '--template=');
  configureGit(project);
  setUp(project, memory);
  commitAll(project, 'Start');
}

const linesOf = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : []);

function parsed(line) {
  try {
    return [JSON.parse(line)];
  } catch {
    // A call that was stopped leaves half a line.
    return [];
  }
}

/** What one call left: the logged events, the stream, and the runs that the kit's hook noted. */
export function evidenceOf(work, id) {
  const { project, log, stream } = placesOf(work, id);
  const checks = path.join(project, CHECKS);
  return {
    log: linesOf(log).flatMap(parsed),
    stream: linesOf(stream).flatMap(parsed),
    runs: existsSync(checks) ? JSON.parse(readFileSync(checks, 'utf8')).runs : undefined,
    isChanged: NEW_FILES.every((file) => existsSync(path.join(project, file))),
  };
}
