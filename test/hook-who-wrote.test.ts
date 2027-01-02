import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exactHash } from '../src/core/hash.js';
import type { Payload } from '../src/hooks/runtime/io.js';
import { LEDGER } from '../src/hooks/runtime/proof/ledger.js';
import { listState, removeState, writeState } from '../src/hooks/runtime/state.js';
import { turn } from '../src/hooks/runtime/turn/turn.js';
import { WATCHED } from '../src/hooks/runtime/turn/who-wrote.js';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';
import { blockReason } from './hook-helpers.js';
import { failed, linesOf, project, projectWithNotes, ran, save, SOURCE, stop } from './hook-turn-helpers.js';

const QUESTION = 'code changed and no test, type check, lint or build has passed since.';
const NOTES = 'feature memory:';
const SETTINGS = '.claude/settings.json';
const DAY = 24 * 3_600_000;

const settingsOf = (matcher: string): string => JSON.stringify({ hooks: { PostToolUse: [{ matcher }] } });

/** The project, with settings that start the hook after edits too. */
function watched(dir = project()): string {
  writeFiles(dir, { [SETTINGS]: settingsOf(WATCHED) });
  return dir;
}

/** Tells the hook that a session's edit of this file is done. */
function wrote(dir: string, file = SOURCE, session = 's1', more: Payload = {}): void {
  const input = { hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: file } };
  turn.answer({ payload: { session_id: session, ...input, ...more } }, { projectDir: dir, home: tempDir() });
}

const asked = (dir: string, message?: string, extra: Payload = {}): string | undefined =>
  blockReason(stop(dir, message, extra));
const writersOf = (dir: string): string[] => listState(dir, 'wrote', /./).map(({ name }) => name);

afterEach(() => vi.useRealTimers());

describe('a session that wrote nothing since proof asked about its work or found it checked', () => {
  it('is asked for neither a check nor notes while the person has work of their own open', () => {
    const dir = watched(projectWithNotes());
    expect(asked(dir, 'The total is a sum of all lines.')).toBeUndefined();
    save(dir, 'src/cart.ts', linesOf(30, 'b'));
    ran(dir, 'git status && grep -rn total src | head -20');
    expect(asked(dir, 'The cart calls it.')).toBeUndefined();
  });

  it('is asked for no notes when it only ran the tests, and still answered when they failed', () => {
    const dir = watched(projectWithNotes());
    ran(dir, 'npm test');
    expect(asked(dir, 'I ran them.')).toBeUndefined();
    failed(dir, 'npm test');
    const reason = asked(dir, 'I ran them.');
    expect(reason).toContain('the last test run with a clear result failed');
    expect(reason).not.toContain(NOTES);
  });

  it('is asked for both once it wrote, and then no more for what the person goes on with', () => {
    const dir = watched(projectWithNotes());
    wrote(dir);
    const reason = asked(dir);
    expect(reason).toContain(QUESTION);
    expect(reason).toContain(NOTES);
    save(dir, 'src/cart.ts', linesOf(30, 'b'), -0.001);
    vi.useFakeTimers({ now: Date.now() + 1_000, toFake: ['Date'] });
    expect(asked(dir)).toBeUndefined();
    wrote(dir, 'src/cart.ts');
    expect(asked(dir)).toContain(QUESTION);
  });

  it('is not asked for the work of another window, which is', () => {
    const dir = watched();
    wrote(dir, SOURCE, 's2');
    expect(asked(dir)).toBeUndefined();
    expect(asked(dir, 'Rounded.', { session_id: 's2' })).toContain(QUESTION);
  });

  it('tells the person of a large change only once it wrote', () => {
    const dir = watched();
    save(dir, 'src/cart.ts', linesOf(450, 'b'));
    expect(JSON.stringify(stop(dir))).not.toContain('lines in');
    wrote(dir, 'src/cart.ts');
    expect(JSON.stringify(stop(dir))).toContain('lines in 2 files');
  });

  it('is answered as ever when it claims that the tests pass', () => {
    expect(asked(watched(), 'All tests pass.')).toContain('no test run has passed since the last change');
  });

  it('is asked where nobody can tell: older or changed settings, none at all, or no session', () => {
    const dir = watched();
    expect(asked(dir, 'Rounded.', { session_id: undefined })).toContain(QUESTION);
    for (const matcher of ['Bash', 'Bash|Edit']) {
      const other = watched();
      writeFiles(other, { [SETTINGS]: settingsOf(matcher) });
      expect(asked(other), matcher).toContain(QUESTION);
    }
    const none = watched();
    rmSync(path.join(none, SETTINGS));
    expect(asked(none)).toContain(QUESTION);
  });
});

/** Agrees to nothing: the state of a test check that sent this session back in the turn that now ends. */
function testsSentBack(dir: string): void {
  writeState(dir, 'stop-check.json', JSON.stringify({ blocks: { s1: 1 } }));
}

/** Moves the clock past the save that the next line of a test makes. */
function saveLater(dir: string, file: string, lines: number): void {
  save(dir, file, linesOf(lines, 'b'), -0.001);
  vi.useFakeTimers({ now: Date.now() + 1_000, toFake: ['Date'] });
}

describe('work that a stop let pass', () => {
  it('is asked about later when no command had run in the project yet', () => {
    const dir = watched();
    removeState(dir, LEDGER);
    wrote(dir);
    expect(asked(dir)).toBeUndefined();
    ran(dir, 'ls');
    expect(asked(dir, 'These are the files.')).toContain(QUESTION);
  });

  it('is asked about later when it was small then, and no more once a check passed', () => {
    const dir = watched();
    save(dir, SOURCE, linesOf(3));
    wrote(dir);
    expect(asked(dir)).toBeUndefined();
    expect(writersOf(dir)).toHaveLength(1);
    ran(dir, 'npm test');
    expect(asked(dir)).toBeUndefined();
    expect(writersOf(dir)).toEqual([]);
    saveLater(dir, 'src/cart.ts', 30);
    expect(asked(dir, 'The cart calls it.')).toBeUndefined();
  });

  it.each([
    ['a check that failed, which Claude names', 'One test still fails.'],
    ['its own "not run"', 'What I ran: not run, there is no test for it.'],
  ])('is settled by %s', (name, message) => {
    const dir = watched();
    wrote(dir);
    if (name.startsWith('a check')) failed(dir, 'npm test');
    expect(asked(dir, message)).toBeUndefined();
    saveLater(dir, 'src/cart.ts', 30);
    expect(asked(dir, 'The cart calls it.')).toBeUndefined();
  });

  it('is asked about for the notes when its tests first sent Claude back', () => {
    const dir = watched(projectWithNotes());
    wrote(dir);
    ran(dir, 'npm test');
    testsSentBack(dir);
    expect(asked(dir, 'Mended.', { stop_hook_active: true })).toBeUndefined();
    writeState(dir, 'stop-check.json', '{}');
    expect(asked(dir)).toContain(NOTES);
  });

  it('counts for the notes alone where proof is off', () => {
    const dir = watched(projectWithNotes(['base', 'feature-memory']));
    expect(asked(dir)).toBeUndefined();
    wrote(dir);
    expect(asked(dir)).toContain(NOTES);
    expect(writersOf(dir)).toEqual([]);
  });
});

describe('the note that a session wrote', () => {
  it('is an empty file by the hash of the session, and goes once its work is settled', () => {
    const dir = watched();
    wrote(dir);
    wrote(dir, SOURCE, 's2');
    expect(writersOf(dir).sort()).toEqual([exactHash('s1'), exactHash('s2')].sort());
    stop(dir);
    expect(writersOf(dir)).toEqual([exactHash('s2')]);
  });

  it('goes after a week when its session never came back', () => {
    const dir = watched();
    ran(dir, 'npm test');
    wrote(dir, SOURCE, 's2');
    vi.useFakeTimers({ now: Date.now() + 6 * DAY, toFake: ['Date'] });
    stop(dir);
    expect(writersOf(dir)).toHaveLength(1);
    vi.setSystemTime(Date.now() + 2 * DAY);
    stop(dir);
    expect(writersOf(dir)).toEqual([]);
  });

  it.each([
    ['Write', { file_path: SOURCE }],
    ['MultiEdit', { file_path: SOURCE }],
    ['NotebookEdit', { notebook_path: 'a.ipynb' }],
    ['Edit', { file_path: 'src/gone-again.ts' }],
    ['PowerShell', { command: 'Get-ChildItem' }],
    ['mcp__files__move', { from: 'a.ts', to: 'b.ts' }],
    ['mcp__files__find_and_replace', {}],
    ['mcp__files__getOrCreate', {}],
    ['mcp__get__write_file', {}],
    ['mcp__files__reader', {}],
  ])('comes after %s of %j', (tool_name, tool_input) => {
    const dir = watched();
    wrote(dir, '', 's1', { tool_name, tool_input });
    expect(writersOf(dir)).toHaveLength(1);
  });

  it.each([
    'mcp__tracker__get_issue',
    'mcp__docs__searchPages',
    'mcp__my__db__list-tables',
    'mcp__web__fetch',
  ])('does not come after %s, which looks something up', (tool_name) => {
    const dir = watched();
    wrote(dir, '', 's1', { tool_name, tool_input: {} });
    expect(writersOf(dir)).toEqual([]);
  });

  it('finds a file by the folder Claude is in, and by its full path', () => {
    const dir = watched();
    writeFiles(dir, { 'docs/plan.md': '# Plan\n' });
    wrote(dir, '../docs/plan.md', 's1', { cwd: path.join(dir, 'src') });
    expect(writersOf(dir)).toEqual([]);
    wrote(dir, '../src/total.ts', 's1', { cwd: path.join(dir, 'docs') });
    wrote(dir, path.join(dir, SOURCE), 's2');
    expect(writersOf(dir)).toHaveLength(2);
  });

  it.each(['docs/plan.md', 'README.md', SETTINGS])('leaves out %s, which is no code', (file) => {
    const dir = watched();
    writeFiles(dir, { [file]: '{}\n' });
    wrote(dir, file);
    expect(writersOf(dir)).toEqual([]);
  });

  it('leaves out a file of another project', () => {
    const dir = watched();
    wrote(dir, path.join(watched(), SOURCE));
    expect(writersOf(dir)).toEqual([]);
  });
});

describe('a shell command', () => {
  it.each([
    'ls -la src',
    'cat src/total.ts | head -40',
    'cd src && grep -rn "=> sum" . 2>/dev/null',
    'find . -name "*.ts" | sort | uniq -c',
    "sed -n '1,80p' src/total.ts",
    'git status --short; git log --oneline -5; git -C . diff HEAD~1',
    'git show HEAD:src/total.ts 2>&1 | wc -l',
    'node --version && npm -v',
    'rg total src > /dev/null',
    '# nothing at all',
    'cat package.json | jq .scripts && npm ls --depth=0',
    'tree -L 2 src; du -sh src; file src/total.ts; stat src/total.ts; date +%F',
    "awk '{ print $1 }' src/total.ts",
    'git remote -v && git rev-parse HEAD',
    'npm test -- cart 2>&1 | tail -20',
    'npx tsc --noEmit && npx eslint src && npx prettier --check .',
    'pytest -v',
  ])('that plainly reads or checks is no writing: %s', (command) => {
    const dir = watched();
    ran(dir, command);
    expect(writersOf(dir)).toEqual([]);
  });

  it.each([
    "sed -i '' s/a/b/ src/total.ts",
    "sed -n '1,80p' src/total.ts > src/part.ts",
    'cat <<EOF > src/total.ts\nexport {};\nEOF',
    'echo a>src/total.ts',
    'echo a >> src/total.ts',
    'find . -name "*.ts" -delete',
    'find . -name "*.ts" -exec touch {} +',
    'sort -o src/total.ts src/total.ts',
    'tree -o src/tree.txt',
    `awk '{ print > "src/part.ts" }' src/total.ts`,
    `awk 'BEGIN { system("touch src/new.ts") }'`,
    `awk '{ print | "sh" }' src/total.ts`,
    'awk -i inplace 1 src/total.ts',
    'git remote add other ../other',
    'ls $(touch src/new.ts)',
    'git log --output=src/total.ts',
    'git status && git stash pop',
    'git commit -m work',
    'cat src/total.ts | tee src/copy.ts',
    'python3 mend.py',
    'npm install',
    'npx eslint --fix src',
    'npm run lint:fix',
    'npx vitest run -u',
    'npx vitest run --update',
    'npx biome check --write src',
    'npm test > src/out.ts',
    'npm test && python3 mend.py',
    "echo 'not closed",
  ])('that may write is one: %s', (command) => {
    const dir = watched();
    ran(dir, command);
    expect(writersOf(dir)).toHaveLength(1);
  });

  it('that failed may have written before it did', () => {
    const dir = watched();
    failed(dir, 'python3 mend.py && npm test');
    expect(writersOf(dir)).toHaveLength(1);
  });
});

it('is asked for after every tool that writes a file, in the background', () => {
  const text = readFileSync(path.join(REPO_ROOT, 'modules/turn/module.json'), 'utf8');
  const { hooks } = JSON.parse(text) as { hooks: { event: string; matcher?: string; async?: boolean }[] };
  const after = hooks.filter(({ event }) => event === 'PostToolUse');
  expect(after).toMatchObject([{ matcher: WATCHED, async: true }]);
  // Claude Code tests a matcher with such characters as a pattern, anywhere in the name.
  const starts = (name: string): boolean => new RegExp(WATCHED).test(name);
  expect(['Bash', 'PowerShell', 'Edit', 'NotebookEdit', 'mcp__files__move'].filter(starts)).toHaveLength(5);
  expect(['TodoWrite', 'BashOutput', 'Read', 'Grep'].filter(starts)).toEqual([]);
});
