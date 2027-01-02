import { appendFileSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';
import type { Answer } from '../src/hooks/runtime/io.js';
import { git, tempRepo, writeFiles } from './helpers.js';
import { blockReason, setModified } from './hook-helpers.js';
import { failed, linesOf, LOCK, lockOf, ran, stop } from './hook-turn-helpers.js';

const MINUTE = 60_000;
const START = Date.UTC(2027, 0, 2, 12);
const FILES = ['a', 'b', 'c'];
const SAYS = {
  asked: 'code changed and no test',
  claimed: 'you wrote that the tests pass',
  failed: 'the last test run with a clear result failed',
};

/** What one step works on: the repository and the session that does it. */
interface Scene {
  readonly dir: string;
  readonly session: { readonly session_id: string };
}

/** What a stop said, in one word. */
function wordOf(answer: Answer): string {
  const reason = blockReason(answer) ?? '';
  const found = Object.entries(SAYS).find(([, text]) => reason.includes(text));
  return found?.[0] ?? (reason === '' ? 'silent' : reason);
}

const fileOf = (name: string): string => `src/${name}.ts`;

function commit({ dir, session }: Scene, names: readonly string[], ...how: string[]): void {
  git(dir, 'add', '-A', '--', ...(names.length > 0 ? names.map(fileOf) : ['.']));
  git(dir, 'commit', '-q', '-m', 'work', ...how);
  ran(dir, 'git commit -m work', session);
}

/** Makes a commit for each file, all in one command line. */
function commitEach({ dir, session }: Scene, names: readonly string[]): void {
  for (const name of names) git(dir, 'commit', '-q', '-m', name, '--', fileOf(name));
  ran(dir, names.map((name) => `git commit -m ${name} -- ${fileOf(name)}`).join(' && '), session);
}

const STEPS: Readonly<Record<string, (scene: Scene, names: readonly string[]) => void>> = {
  commit,
  each: commitEach,
  amend: (scene, names) => {
    commit(scene, names, '--amend');
  },
  recommit: ({ dir, session }) => {
    ran(dir, 'git commit -m work || true', session);
  },
  check: ({ dir, session }) => {
    ran(dir, 'npm test', session);
  },
  fail: ({ dir, session }) => {
    failed(dir, 'npm test', '1 test failed', session);
  },
  remove: ({ dir }, names) => {
    for (const name of names) rmSync(path.join(dir, fileOf(name)));
    setModified(dir, 'src', 0);
  },
};

const STOPS: Readonly<Record<string, string>> = {
  stop: 'The total is rounded now.',
  claim: 'All tests pass.',
  admit: 'One test still fails.',
};

function change(dir: string, name: string, lines: number, savedIn: number): void {
  const added = linesOf(lines, `${name}${String(Date.now())}x`);
  appendFileSync(path.join(dir, fileOf(name)), added);
  setModified(dir, fileOf(name), savedIn);
}

/** Takes one step, and returns what was said when it was a stop. */
function take(dir: string, step: string): string | undefined {
  const [, text = '', session = '1'] = /^(.*?)(?:@(\d))?$/.exec(step) ?? [];
  const scene = { dir, session: { session_id: `s${session}` } };
  const edit = /^(\w)\+(\d+)( later)?$/.exec(text);
  if (edit !== null) {
    change(dir, edit[1] ?? '', Number(edit[2]), edit[3] === undefined ? 0 : 60 * MINUTE);
    return undefined;
  }
  const [name = '', ...names] = text.split(' ');
  const message = STOPS[name];
  if (message !== undefined) return wordOf(stop(dir, message, scene.session));
  const does = STEPS[name];
  if (does === undefined) throw new Error(`no such step: ${step}`);
  does(scene, names);
  return undefined;
}

/**
 * Plays a course of events through the hook, a minute apart, and returns it with what each stop really said.
 * `a+300` saves 300 more lines in a file, and `@2` is the second session in the same folder.
 */
export function played(course: string): string {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  const files = Object.fromEntries(FILES.map((name) => [fileOf(name), linesOf(20, name)]));
  const dir = realpathSync.native(tempRepo(files));
  writeFiles(dir, { [LOCK]: lockOf() });
  ran(dir, 'ls');
  const steps = course.split(', ').map((step) => step.replace(/: \w+$/, ''));
  const told = steps.map((step) => {
    vi.setSystemTime(Date.now() + MINUTE);
    const said = take(dir, step);
    return said === undefined ? step : `${step}: ${said}`;
  });
  return told.join(', ');
}
