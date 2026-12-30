import { realpathSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { memoryStop } from '../src/hooks/runtime/memory/memory-stop.js';
import { proofStop } from '../src/hooks/runtime/proof/proof-stop.js';
import { stopCheck } from '../src/hooks/runtime/stop/stop-check.js';
import { tempDir, tempRepo, writeFiles } from './helpers.js';
import { agreeTo, blockReason, memoryText, setModified } from './hook-helpers.js';

const LOGIN = 'docs/features/login/MEMORY.md';
const REPORT = '**What changed:** the total.\n**What I ran:** npm test, all passed.';
// Fails while src/a.ts says broken, and leaves a report of its own behind, as a coverage tool does. While src/a.ts says
// meanwhile, it also changes src/b.ts, as a user who edits during the run.
const RUNNER = `const fs = require('node:fs');
const source = fs.readFileSync('src/a.ts', 'utf8');
fs.mkdirSync('coverage', { recursive: true });
fs.writeFileSync('coverage/lcov.info', 'x');
if (source.includes('meanwhile')) fs.writeFileSync('src/b.ts', 'edited');
process.exit(source.includes('broken') ? 1 : 0);
`;

/** A project with an active feature and an agreed test command, whose src/a.ts changed since the last commit. */
function project(source: string): string {
  const dir = tempRepo({
    '.gitignore': 'node_modules/\n',
    'src/a.ts': 'export {};\n',
    'src/b.ts': 'export {};\n',
    [LOGIN]: memoryText(),
  });
  writeFiles(dir, {
    [`${BRAND.stateDir}/config.json`]: '{"options":{"stop-check":{"checks.stop":["checker"]}}}',
    'node_modules/checker/package.json': '{"name":"checker","bin":"./check.js"}',
    'node_modules/checker/check.js': RUNNER,
  });
  agreeTo(dir, ['checker']);
  setModified(dir, LOGIN, -3_600_000);
  writeFiles(dir, { 'src/a.ts': source });
  return realpathSync.native(dir);
}

/** The hooks that keep Claude working at one stop. The test run ends last, as it does beside the two quick ones. */
function blocking(projectDir: string, message: string, active = false): string[] {
  const payload = { session_id: 's1', stop_hook_active: active, last_assistant_message: message };
  const hooks = { proof: proofStop, memory: memoryStop, tests: stopCheck };
  return Object.entries(hooks)
    .filter(
      ([, hook]) => blockReason(hook.answer({ payload }, { projectDir, home: tempDir() })) !== undefined,
    )
    .map(([name]) => name);
}

describe('the Stop hooks on the same stop', () => {
  it('ask for the report and the memory again once a failed test run made them out of date', () => {
    const dir = project('broken\n');
    expect(blocking(dir, REPORT)).toEqual(['memory', 'tests']);
    writeFiles(dir, { 'src/a.ts': 'fixed\n' });
    expect(blocking(dir, 'Fixed the test.', true)).toEqual([]);
    expect(blocking(dir, 'You are welcome.')).toEqual(['proof', 'memory']);
    expect(blocking(dir, 'You are welcome.')).toEqual([]);
  });

  it('take a report given after the fix, and ask for no other', () => {
    const dir = project('broken\n');
    blocking(dir, REPORT);
    writeFiles(dir, { 'src/a.ts': 'fixed\n' });
    expect(blocking(dir, REPORT, true)).toEqual([]);
    expect(blocking(dir, 'You are welcome.')).not.toContain('proof');
  });

  it('block at most three times in a row while the tests keep failing', () => {
    const dir = project('broken 0\n');
    const rounds = [1, 2, 3, 4].map((round) => {
      const found = blocking(dir, 'Done.', round > 1);
      writeFiles(dir, { 'src/a.ts': `broken ${String(round)}\n` });
      return found;
    });
    expect(rounds).toEqual([['proof', 'memory', 'tests'], ['tests'], ['tests'], []]);
  });

  it('ask for a report over a tracked file edited while the tests ran', () => {
    const dir = project('meanwhile\n');
    expect(blocking(dir, REPORT)).toEqual(['memory']);
    expect(blocking(dir, 'It adds two numbers.')).toContain('proof');
  });

  it('ask for no report over files that only the test run left behind', () => {
    const dir = project('works\n');
    expect(blocking(dir, REPORT)).toEqual(['memory']);
    expect(blocking(dir, 'It adds two numbers.')).toEqual([]);
    writeFiles(dir, { 'src/new.ts': 'export {};\n' });
    expect(blocking(dir, 'Done.')).toEqual(['proof']);
  });
});
