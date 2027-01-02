import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import type { Payload } from '../src/hooks/runtime/io.js';
import { type Noted, noteAfter } from '../src/hooks/runtime/proof/check-note.js';
import { LEDGER, readLedger, type Run } from '../src/hooks/runtime/proof/ledger.js';
import { checkId } from '../src/hooks/runtime/proof/reader.js';
import { writeState } from '../src/hooks/runtime/state.js';
import { git, tempDir, tempRepo, writeFiles } from './helpers.js';
import { setModified } from './hook-helpers.js';

const fileOf = (dir: string): string => path.join(dir, BRAND.stateDir, 'local', LEDGER);

const ran = (command: string): Payload => ({ session_id: 's1', tool_name: 'Bash', tool_input: { command } });

/** The payload after a shell command that passed. */
function passed(command: string, more: Payload = {}): Payload {
  const tool_response = { stdout: 'ok', stderr: '', interrupted: false };
  return { ...ran(command), hook_event_name: 'PostToolUse', tool_response, ...more };
}

/** The payload after a shell command that failed. */
function failed(command: string, error = 'Exit code 1', more: Payload = {}): Payload {
  return { ...ran(command), hook_event_name: 'PostToolUseFailure', error, is_interrupt: false, ...more };
}

const note = (dir: string, payload: Payload): Noted =>
  noteAfter({ payload }, { projectDir: dir, home: tempDir() });

function listOf(dir: string): readonly Run[] {
  const ledger = readLedger(dir);
  if (typeof ledger === 'string') throw new Error(`the list is ${ledger}`);
  return ledger.runs;
}

function signature(error: string): string | undefined {
  return note(tempDir(), failed('npm test', error)).runs[0]?.signature;
}

describe('a check that ran', () => {
  it('is noted as passed, with when, where and what, and no word of the command', () => {
    const dir = tempDir();
    const before = Date.now();
    const { runs, problem } = note(dir, passed('npm run test:unit -- cart'));
    expect(problem).toBeUndefined();
    expect(runs).toEqual([
      {
        at: expect.any(Number) as number,
        session: 's1',
        kind: 'test',
        id: checkId(['npm', 'run', 'test:unit', '--', 'cart']),
        alone: true,
        ok: true,
      },
    ]);
    expect(runs[0]?.at).toBeGreaterThanOrEqual(before);
    expect(listOf(dir)).toEqual(runs);
    expect(readFileSync(fileOf(dir), 'utf8')).not.toMatch(/npm|unit|cart/);
  });

  it('is noted as failed with a signature, and no word of the error', () => {
    const dir = tempDir();
    note(dir, failed('npm test', 'Exit code 1\nAssertionError: total of secret-cart'));
    expect(listOf(dir)).toMatchObject([
      { kind: 'test', ok: false, signature: expect.stringMatching(/^[0-9a-f]{12}$/) as string },
    ]);
    expect(readFileSync(fileOf(dir), 'utf8')).not.toMatch(/Assertion|secret/);
  });

  it('is noted with an unknown result when the line hides it, whether the line passed or failed', () => {
    for (const payload of [passed('npm test | tail'), failed('npm test; false')]) {
      const [run] = note(tempDir(), payload).runs;
      expect(run).toMatchObject({ ok: null, alone: false });
      expect(run).not.toHaveProperty('signature');
    }
  });

  it.each([
    ['Claude asked for it', { tool_input: { command: 'npm test', run_in_background: true } }],
    ['Claude Code moved it there', { tool_response: { backgroundTaskId: 'b1' } }],
  ])('is not noted as passed when it still runs in the background: %s', (_, more) => {
    expect(note(tempDir(), passed('npm test', more)).runs).toMatchObject([{ kind: 'test', ok: null }]);
  });

  it.each([
    ['npm run lint && npm test', ['lint unknown', 'test failed']],
    ['npm test && git push', ['test unknown']],
    ['cd app && npm test', ['test failed']],
  ])('has failed only when nothing after it can have failed: %s', (line, expected) => {
    const { runs } = note(tempDir(), failed(line));
    expect(runs.map(({ kind, ok }) => `${kind} ${ok === null ? 'unknown' : 'failed'}`)).toEqual(expected);
    expect(runs.filter(({ signature: made }) => made !== undefined)).toHaveLength(
      runs.filter(({ ok }) => ok === false).length,
    );
  });

  it('after `||` is noted only when it surely ran', () => {
    expect(note(tempDir(), passed('ls out || npm test')).runs).toEqual([]);
    expect(note(tempDir(), failed('ls out || npm test')).runs).toMatchObject([{ kind: 'test', ok: false }]);
  });
});

it('stands alone only in the project folder, since the same command runs other tests elsewhere', () => {
  const dir = tempDir();
  const inner = path.join(dir, 'packages/a');
  mkdirSync(inner, { recursive: true });
  const aloneIn = (cwd: string): boolean | undefined => note(dir, passed('npm test', { cwd })).runs[0]?.alone;
  expect([aloneIn(dir), aloneIn(`${dir}/`), aloneIn(inner)]).toEqual([true, true, false]);
});

describe('what is not noted', () => {
  it('starts the list with a command that is no check, and then leaves it as it is', () => {
    const dir = tempDir();
    expect(note(dir, passed('ls'))).toEqual({ runs: [], problem: undefined });
    expect(listOf(dir)).toEqual([]);
    const before = statSync(fileOf(dir)).ino;
    note(dir, failed('ls missing'));
    expect(statSync(fileOf(dir)).ino).toBe(before);
  });

  it.each([
    ['an interrupted command', failed('npm test', 'x', { is_interrupt: true })],
    ['another tool', passed('npm test', { tool_name: 'Read' })],
    ['a payload without a command', passed('npm test', { tool_input: {} })],
    ['an empty payload', {}],
  ])('%s, which writes no list either', (_, payload) => {
    const dir = tempDir();
    expect(note(dir, payload).runs).toEqual([]);
    expect(readLedger(dir)).toBe('missing');
  });

  it('a payload that could not be read, and it says so', () => {
    const noted = noteAfter(
      { payload: {}, problem: 'stdin was empty' },
      { projectDir: tempDir(), home: tempDir() },
    );
    expect(noted).toEqual({ runs: [], problem: 'stdin was empty' });
  });
});

describe('the list on disk', () => {
  it('is replaced when it is damaged', () => {
    const dir = tempDir();
    writeState(dir, LEDGER, '{');
    note(dir, passed('npm test'));
    expect(listOf(dir)).toHaveLength(1);
  });

  it('that cannot be written is one problem and no failure', () => {
    const dir = tempDir();
    mkdirSync(fileOf(dir), { recursive: true });
    const noted = note(dir, passed('npm test'));
    expect(noted.runs).toEqual([]);
    expect(noted.problem).toMatch(/is not a regular file$/);
  });
});

describe('the project’s own checks', () => {
  const withChecks = (checks: unknown): string => {
    const dir = tempDir();
    writeFiles(dir, {
      [`${BRAND.stateDir}/config.json`]: JSON.stringify({ options: { proof: { checks } } }),
    });
    return dir;
  };

  it('count as tests', () => {
    const dir = withChecks(['node scripts/smoke.js']);
    expect(note(dir, passed('node scripts/smoke.js')).runs).toMatchObject([{ kind: 'test', ok: true }]);
  });

  it('that are no list are named, and the other checks still count', () => {
    const noted = note(withChecks('node scripts/smoke.js'), passed('npm test'));
    expect(noted.problem).toBe('options.proof.checks is not a list of commands');
    expect(noted.runs).toHaveLength(1);
  });

  it('in a config that is no JSON are named too', () => {
    const dir = tempDir();
    writeFiles(dir, { [`${BRAND.stateDir}/config.json`]: '{' });
    expect(note(dir, passed('npm test')).problem).toBe('could not read the config: it is not valid JSON');
  });
});

describe('a commit', () => {
  const HOUR = 3_600_000;

  function committed(files: Record<string, string>): string {
    const dir = tempRepo({ 'old.ts': 'export {};\n' });
    writeFiles(dir, files);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'change');
    return dir;
  }

  it('is noted with the newest save time of its work files', () => {
    const dir = committed({ 'a.ts': 'a\n', 'src/b.ts': 'b\n', 'README.md': '# x\n' });
    setModified(dir, 'a.ts', -2 * HOUR);
    setModified(dir, 'src/b.ts', -HOUR);
    expect(note(dir, passed('git add -A && git commit -m x')).runs).toEqual([
      {
        at: expect.any(Number) as number,
        session: 's1',
        kind: 'commit',
        id: git(dir, 'rev-parse', 'HEAD').trim().slice(0, 12),
        alone: true,
        ok: true,
        changedAt: statSync(path.join(dir, 'src/b.ts')).mtimeMs,
      },
    ]);
  });

  it('leaves out a file whose folder became a file', () => {
    const dir = tempRepo({ 'shop/cart.ts': 'x\n' });
    rmSync(path.join(dir, 'shop'), { recursive: true });
    writeFiles(dir, { shop: 'x\n' });
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'change');
    const [run] = note(dir, passed('git commit -m x')).runs;
    expect(run?.changedAt).toBe(statSync(path.join(dir, 'shop')).mtimeMs);
  });

  it('comes after a check of the same line', () => {
    const dir = committed({ 'a.ts': 'a\n' });
    const { runs } = note(dir, passed('npm test && git commit -m x'));
    expect(runs.map(({ kind }) => kind)).toEqual(['test', 'commit']);
  });

  it('finds its files when the project is a folder of the repository', () => {
    const dir = committed({ 'app/a.ts': 'a\n', 'b.ts': 'b\n' });
    setModified(dir, 'app/a.ts', -HOUR);
    const [run] = note(path.join(dir, 'app'), passed('git commit -m x')).runs;
    expect(run?.changedAt).toBe(statSync(path.join(dir, 'app/a.ts')).mtimeMs);
  });

  it.each([
    ['holds only docs', 'README.md', passed('git commit -m x')],
    ['failed', 'a.ts', failed('git commit -m x')],
    ['still runs', 'a.ts', passed('git commit -m x', { tool_response: { backgroundTaskId: 'b1' } })],
  ])('is not noted when it %s', (_, file, payload) => {
    expect(note(committed({ [file]: 'x\n' }), payload)).toEqual({ runs: [], problem: undefined });
  });

  it('is noted with those before it in the same line, the oldest first', () => {
    const dir = committed({ 'a.ts': 'a\n' });
    const first = git(dir, 'rev-parse', 'HEAD').trim();
    writeFiles(dir, { 'b.ts': 'b\n' });
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'more');
    const second = git(dir, 'rev-parse', 'HEAD').trim();
    const { runs } = note(dir, passed('git commit -m x a.ts && git add -A && git commit -m y'));
    expect(runs.map(({ id }) => id)).toEqual([first.slice(0, 12), second.slice(0, 12)]);
  });

  it('is the one that was made, also when the line then left for another branch', () => {
    const dir = tempRepo({ 'old.ts': 'export {};\n' });
    git(dir, 'switch', '-q', '-c', 'work');
    writeFiles(dir, { 'a.ts': 'a\n' });
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'change');
    const made = git(dir, 'rev-parse', 'HEAD').trim();
    git(dir, 'switch', '-q', '-');
    const { runs } = note(dir, passed('git commit -m x && git switch -'));
    expect(runs.map(({ id }) => id)).toEqual([made.slice(0, 12)]);
  });

  it('names the one it took the place of when it was amended', () => {
    const dir = committed({ 'a.ts': 'a\n' });
    const before = git(dir, 'rev-parse', 'HEAD').trim();
    git(dir, 'commit', '-q', '--amend', '-m', 'better');
    const [run] = note(dir, passed('git commit --amend -m better')).runs;
    expect(run?.replaces).toBe(before.slice(0, 12));
  });

  it('is not noted outside a repository', () => {
    expect(note(tempDir(), passed('git commit -m x')).runs).toEqual([]);
  });
});

describe('the signature of a failure', () => {
  const error = 'Exit code 1\nRuns in 3.2s\n FAIL  cart.test.ts:12\nexpected 3 to be 4 at 0x1f\n';

  it('stays the same with other times, counts, addresses, colours and lines that pass', () => {
    const again =
      'Exit code 1\n✓ more\nRuns in 41s\n\u001b[31m FAIL \u001b[0m cart.test.ts:7\nexpected 5 to be 6 at 0xab\n';
    expect(signature(again)).toBe(signature(error));
  });

  it('differs for another error', () => {
    expect(signature(error.replace('cart', 'user'))).not.toBe(signature(error));
  });

  it('is made of the last lines when none names a failure', () => {
    const lines = (first: string): string => `${first}\n${'same line\n'.repeat(10)}`;
    expect(signature(lines('x'))).toBe(signature(lines('y')));
    expect(signature('x')).not.toBe(signature('y'));
  });
});
