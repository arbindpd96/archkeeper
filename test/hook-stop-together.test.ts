import { existsSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import type { Answer } from '../src/hooks/runtime/io.js';
import { noteRuns } from '../src/hooks/runtime/proof/ledger.js';
import { checkId } from '../src/hooks/runtime/proof/reader.js';
import { commitFiles, git, writeFiles } from './helpers.js';
import { agreeTo, blockReason, messageOf, setModified } from './hook-helpers.js';
import { failed, LOGIN, projectWithNotes, ran, save, SOURCE, stop } from './hook-turn-helpers.js';

const COMMAND = ['npm', 'test'];
const CHECKER = ['checker'];
// A stand-in test runner that logs each run and leaves a report behind, as a coverage tool does. A word in the changed
// file decides the rest: `meanwhile` plays a user who edits during the run.
const RUNNER = `const fs = require('node:fs');
fs.appendFileSync(__filename + '.log', 'x');
const source = fs.readFileSync('${SOURCE}', 'utf8');
fs.mkdirSync('coverage', { recursive: true });
fs.writeFileSync('coverage/lcov.info', 'x');
if (source.includes('meanwhile')) {
  fs.writeFileSync('src/cart.ts', 'edited');
  fs.utimesSync('src/cart.ts', new Date(Date.now() + 60000), new Date(Date.now() + 60000));
}
process.exit(source.includes('broken') ? 1 : 0);
`;

/** A project with an active feature and an agreed test command, whose work file holds `source`. */
function project(source: string, command: readonly string[] = CHECKER): string {
  const dir = projectWithNotes();
  const options = { 'stop-check': { 'checks.stop': command } };
  writeFiles(dir, {
    [`${BRAND.stateDir}/config.json`]: JSON.stringify({ options }),
    'node_modules/checker/package.json': '{"name":"checker","bin":"./check.js"}',
    'node_modules/checker/check.js': RUNNER,
    'package.json': '{"scripts":{"test":"node node_modules/checker/check.js"}}',
    '.gitignore': 'node_modules/\n',
  });
  commitFiles(dir, {}, { message: 'tools' });
  agreeTo(dir, command);
  setModified(dir, LOGIN, -3_600_000);
  save(dir, SOURCE, source);
  return dir;
}

function runs(dir: string): number {
  const log = path.join(dir, 'node_modules/checker/check.js.log');
  return existsSync(log) ? readFileSync(log, 'utf8').length : 0;
}

/** The parts that send Claude back at one stop, by the words that name them. */
function speaking(answer: Answer): string[] {
  const reason = blockReason(answer) ?? '';
  return ['stop check', 'proof', 'feature memory'].filter((part) =>
    reason.includes(`${BRAND.displayName} ${part}:`),
  );
}

describe('the tests, the proof and the notes at one stop', () => {
  it('leave the whole message to a failed test run, and then speak about work that is done', () => {
    const dir = project('broken\n');
    expect(speaking(stop(dir, 'Done.'))).toEqual(['stop check']);
    save(dir, SOURCE, 'fixed\n');
    expect(speaking(stop(dir, 'Fixed the test.', { stop_hook_active: true }))).toEqual([]);
    expect(speaking(stop(dir, 'You are welcome.'))).toEqual(['feature memory']);
    expect(speaking(stop(dir, 'You are welcome.'))).toEqual([]);
  });

  it('take a test run of the stop itself for proof, with the files it left behind', () => {
    const dir = project('works\n');
    expect(speaking(stop(dir, 'All tests pass.'))).toEqual(['feature memory']);
    expect(runs(dir)).toBe(1);
    expect(stop(dir, 'All tests pass.')).toEqual({ kind: 'done' });
  });

  it('ask for a check after an edit made while the tests ran', () => {
    const dir = project('meanwhile\n');
    expect(speaking(stop(dir, 'Done.'))).toEqual(['proof', 'feature memory']);
  });

  it('send Claude back at most three times in a row, and then tell the person how to go back', () => {
    const dir = project('broken 0\n');
    const rounds = [1, 2, 3, 4].map((round) => {
      const answer = stop(dir, 'Done.', { stop_hook_active: round > 1 });
      save(dir, SOURCE, `broken ${String(round)}\n`);
      return answer;
    });
    expect(rounds.map(speaking)).toEqual([['stop check'], ['stop check'], ['stop check'], []]);
    expect(messageOf(rounds.at(-1) ?? { kind: 'done' })).toContain('/rewind (or Esc twice)');
  });

  it('say nothing to a goodbye once the person was told that the tests fail, and answer a claim', () => {
    const dir = project('broken\n');
    expect(speaking(stop(dir, 'The total is rounded.'))).toEqual(['stop check']);
    setModified(dir, LOGIN, 0);
    const end = stop(dir, 'The total is rounded.', { stop_hook_active: true });
    expect(messageOf(end)).toContain('still fails and nothing changed since');
    expect(stop(dir, 'You are welcome. See you tomorrow!')).toEqual({ kind: 'done' });
    expect(speaking(stop(dir, 'All tests pass.'))).toEqual(['proof']);
  });

  it('say once more what was said about work that then failed its tests', () => {
    const dir = project('works\n');
    rmSync(path.join(dir, 'coverage'), { recursive: true, force: true });
    expect(speaking(stop(dir, 'Done.'))).toEqual(['feature memory']);
    save(dir, SOURCE, 'broken\n');
    expect(speaking(stop(dir, 'Done.'))).toEqual(['stop check']);
    save(dir, SOURCE, 'fixed\n');
    expect(speaking(stop(dir, 'Done.'))).toEqual(['feature memory']);
  });
});

describe('the line about a check that still fails', () => {
  const LINE = `${BRAND.displayName}: the last test run failed, and none has passed since.`;

  it('waits while the notes send Claude back, and comes when the turn ends', () => {
    const dir = projectWithNotes();
    failed(dir, 'npm test');
    setModified(dir, LOGIN, 0);
    expect(speaking(stop(dir, 'Done.'))).toEqual(['proof']);
    // As if that stop had not seen the work in the notes.
    rmSync(path.join(dir, BRAND.stateDir, 'local/memory-stop.json'));
    setModified(dir, LOGIN, -3_600_000);
    const answer = stop(dir, 'Done.');
    expect(speaking(answer)).toEqual(['feature memory']);
    expect(messageOf(answer)).toBeUndefined();
    expect(messageOf(stop(dir, 'Done.', { stop_hook_active: true }))).toBe(LINE);
    expect(stop(dir, 'Done.')).toEqual({ kind: 'done' });
  });

  it('comes once in each session whose own check failed', () => {
    const dir = projectWithNotes(['proof']);
    const other = { session_id: 's2' };
    failed(dir, 'npm test');
    expect(speaking(stop(dir, 'Done.'))).toEqual(['proof']);
    expect(messageOf(stop(dir, 'Done.'))).toBe(LINE);
    failed(dir, 'npm test', '1 test failed', other);
    // The failure was named in the first session, so the second sends nobody back.
    expect(stop(dir, 'Done.', other)).toEqual({ kind: 'done', output: { systemMessage: LINE } });
    expect(stop(dir, 'Done.')).toEqual({ kind: 'done' });
    expect(stop(dir, 'Done.', other)).toEqual({ kind: 'done' });
  });
});

describe("the stop's test command", () => {
  it('does not start when Claude ran the same one alone and it passed after the last change', () => {
    const dir = project('works\n', COMMAND);
    ran(dir, 'npm test');
    expect(speaking(stop(dir, 'Done.'))).toEqual(['feature memory']);
    expect(runs(dir)).toBe(0);
  });

  it.each([
    ['in a line with another command', (dir: string) => ran(dir, 'cd src && npm test')],
    ['with other arguments', (dir: string) => ran(dir, 'npm test -- total')],
    ['with a failure', (dir: string) => failed(dir, 'npm test')],
    [
      'before the last change',
      (dir: string) => {
        ran(dir, 'npm test');
        save(dir, SOURCE, 'works too\n', -1);
      },
    ],
    [
      'before a file was removed',
      (dir: string) => {
        ran(dir, 'npm test');
        rmSync(path.join(dir, 'src/cart.ts'));
        setModified(dir, 'src', 60_000);
      },
    ],
    [
      'before the kit’s own settings changed',
      (dir: string) => {
        ran(dir, 'npm test');
        save(dir, '.claude/settings.json', '{}\n', -1);
      },
    ],
  ])('starts when Claude ran it %s', (_how, before) => {
    const dir = project('works\n', COMMAND);
    before(dir);
    stop(dir, 'Done.');
    expect(runs(dir)).toBe(1);
  });

  it.each([
    ['whose name is too long for the disk', `src/${'n'.repeat(300)}.ts`],
    ['behind a link that points to itself', 'src/loop/total.ts'],
  ])('starts after a change also where git lists a file %s', (_what, file) => {
    const dir = project('works\n', COMMAND);
    ran(dir, 'npm test');
    save(dir, SOURCE, 'broken\n', -1);
    symlinkSync('loop', path.join(dir, 'src/loop'));
    git(dir, 'update-index', '--add', '--cacheinfo', `100644,${'1'.repeat(40)},${file}`);
    expect(speaking(stop(dir, 'All tests pass.'))).toEqual(['stop check']);
  });

  it('starts when the only pass in the list is of next year', () => {
    const dir = project('works\n', COMMAND);
    const pass = { session: 'other', kind: 'test', id: checkId(COMMAND), alone: true, ok: true } as const;
    noteRuns(dir, [{ ...pass, at: Date.now() + 365 * 24 * 3_600_000 }]);
    stop(dir, 'Done.');
    expect(runs(dir)).toBe(1);
  });

  it("forgets its own failure once Claude's run passed", () => {
    const dir = project('broken\n', COMMAND);
    expect(speaking(stop(dir, 'Done.'))).toEqual(['stop check']);
    save(dir, SOURCE, 'works\n');
    ran(dir, 'npm test');
    expect(stop(dir, 'Fixed.', { stop_hook_active: true })).toEqual({ kind: 'done' });
    commitFiles(dir, {}, { message: 'fixed' });
    expect(messageOf(stop(dir, 'Committed.', { stop_hook_active: true }))).toBeUndefined();
  });
});
