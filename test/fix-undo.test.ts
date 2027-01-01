import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { Command } from 'commander';
import { beforeEach, describe, expect, it } from 'vitest';
import { runId } from '../src/cli/backup.js';
import type { Session } from '../src/cli/context.js';
import { setupFix } from '../src/cli/fix.js';
import { recordRun } from '../src/cli/fix-record.js';
import { BRAND } from '../src/core/brand.js';
import type { Draft } from '../src/core/fix/draft-format.js';
import { exactHash } from '../src/core/hash.js';
import { decide, FIX, type FixSetup, LOCAL, proposed, treeAt } from './fix-helpers.js';
import { canSymlink, realTemp, stubEnv, writeFiles } from './helpers.js';

const POSIX = process.platform !== 'win32';
const RECORD = `${FIX}/last-run.json`;
const MEMORY = '# Project\r\n\r\n@docs/gone.md\r\n';
const LOCAL_MEMORY = 'Mine.\n\n@docs/lost.md\n';
const DRAFTS: Draft[] = [
  { file: 'CLAUDE.md', finding: 'MEM-01', old: '@docs/gone.md', new: 'Gone.' },
  { file: 'CLAUDE.local.md', finding: 'MEM-01', old: '@docs/lost.md', new: 'Lost.' },
];

/** A project in which one run of `fix` changed two files. */
async function fixed(): Promise<string> {
  const dir = realTemp({ 'CLAUDE.md': MEMORY, 'CLAUDE.local.md': LOCAL_MEMORY });
  proposed(dir, DRAFTS);
  expect((await decide(dir, { answers: ['yes', 'yes'] })).code).toBe(0);
  return dir;
}

function textIn(dir: string, file: string): string {
  return readFileSync(path.join(dir, file), 'utf8');
}

function backupRuns(dir: string): string[] {
  return readdirSync(path.join(dir, LOCAL, 'backup')).sort();
}

/** Expects a run that asks nothing, changes nothing and exits 1 with this reason. */
async function refused(dir: string, reason: string): Promise<void> {
  const before = treeAt(dir);
  const ran = await decide(dir, { undo: true, answers: [true] });
  expect(ran).toMatchObject({ code: 1, offered: [] });
  expect(ran.stderr).toContain(reason);
  expect(treeAt(dir)).toEqual(before);
}

/** Records a run as made here, with backed-up bytes for one file; the file holds "Now." since. */
function recorded(dir: string, file: string, before: string): void {
  const run = runId();
  mkdirSync(path.join(dir, LOCAL, 'backup', run), { recursive: true });
  mkdirSync(path.join(dir, FIX));
  writeFileSync(path.join(dir, LOCAL, 'backup', run, exactHash(before)), gzipSync(before));
  recordRun(dir, BRAND, {
    run,
    files: { [file]: { before: exactHash(before), after: exactHash('Now.\n') } },
  });
}

beforeEach(() => {
  stubEnv('CLAUDECODE', '');
});

describe('fix --undo', () => {
  it('puts the exact bytes back after one question, with a backup of its own, and only once', async () => {
    const dir = await fixed();
    const [run] = backupRuns(dir);
    const ran = await decide(dir, { undo: true, answers: [true] });
    expect(ran).toMatchObject({ code: 0, stderr: '', offered: [false] });
    expect([textIn(dir, 'CLAUDE.md'), textIn(dir, 'CLAUDE.local.md')]).toEqual([MEMORY, LOCAL_MEMORY]);
    expect(ran.stdout).toContain('-Gone.\n+@docs/gone.md\n');
    const [, own, ...more] = backupRuns(dir);
    expect(more).toEqual([]);
    expect(ran.stdout).toContain(`${LOCAL}/backup/${own ?? ''}`);
    expect(own).not.toBe(run);
    const again = await decide(dir, { undo: true, answers: [] });
    expect([again.code, again.stdout]).toEqual([0, 'There is no run of fix to take back.\n']);
  });

  it('leaves a file alone that changed since, and exits 2', async () => {
    const dir = await fixed();
    writeFileSync(path.join(dir, 'CLAUDE.md'), 'Mine now.\n');
    const ran = await decide(dir, { undo: true, answers: [true] });
    expect(ran.code).toBe(2);
    expect(ran.stdout).toContain('"CLAUDE.md"\nLeft alone: it is no longer as that run left it.');
    expect([textIn(dir, 'CLAUDE.md'), textIn(dir, 'CLAUDE.local.md')]).toEqual(['Mine now.\n', LOCAL_MEMORY]);
  });

  it('asks nothing when every file changed since or is gone', async () => {
    const dir = await fixed();
    writeFileSync(path.join(dir, 'CLAUDE.md'), 'Mine now.\n');
    rmSync(path.join(dir, 'CLAUDE.local.md'));
    const before = treeAt(dir);
    expect(await decide(dir, { undo: true, answers: [] })).toMatchObject({ code: 2, offered: [] });
    expect(treeAt(dir)).toEqual(before);
  });

  it('puts a document back whose import the same run took out', async () => {
    const files = { 'CLAUDE.md': '@docs/a.md\n\n@docs/gone.md\n', 'docs/a.md': '@./lost.md\n' };
    const dir = realTemp(files);
    const finding = 'MEM-01';
    proposed(dir, [
      { file: 'docs/a.md', finding, old: '@./lost.md', new: 'Lost.' },
      { file: 'CLAUDE.md', finding, old: '@docs/a.md\n\n@docs/gone.md', new: 'Gone.' },
    ]);
    expect((await decide(dir, { answers: ['yes', 'yes'] })).code).toBe(0);
    expect((await decide(dir, { undo: true, answers: [true] })).code).toBe(0);
    expect([textIn(dir, 'CLAUDE.md'), textIn(dir, 'docs/a.md')]).toEqual(Object.values(files));
  });

  it.each([[false], [undefined]])('changes nothing on %s', async (answer) => {
    const dir = await fixed();
    const before = treeAt(dir);
    expect(await decide(dir, { undo: true, answers: [answer] })).toMatchObject({ code: 1, stderr: '' });
    expect(treeAt(dir)).toEqual(before);
  });

  it('writes nothing when a file changes during the question', async () => {
    const dir = await fixed();
    const whileAsking = (): void => {
      writeFileSync(path.join(dir, 'CLAUDE.local.md'), 'Typed.\n');
    };
    expect((await decide(dir, { undo: true, answers: [true], whileAsking })).code).toBe(1);
    expect(textIn(dir, 'CLAUDE.md')).toBe(MEMORY.replace('@docs/gone.md', 'Gone.'));
    expect(textIn(dir, 'CLAUDE.local.md')).toBe('Typed.\n');
  });

  const nobody: [string, string, FixSetup, string][] = [
    ['without a terminal', '', {}, 'no terminal to ask on'],
    ['in the shell of an agent', '1', { answers: [true] }, 'belongs to a coding agent'],
    ['with --yes', '', { answers: [true], flags: { yes: true } }, 'cannot be used with fix --undo'],
    ['with --json', '', { answers: [true], flags: { json: true } }, 'cannot be used with fix --undo'],
  ];

  it.each(nobody)('asks nobody and changes nothing %s', async (_name, mark, setup, reason) => {
    const dir = await fixed();
    stubEnv('CLAUDECODE', mark);
    const before = treeAt(dir);
    const ran = await decide(dir, { undo: true, ...setup });
    expect(ran).toMatchObject({ code: 1, offered: [] });
    expect(ran.stderr).toContain(reason);
    expect(treeAt(dir)).toEqual(before);
  });
});

describe('a run that cannot be taken back', () => {
  it('has a backup that is gone, damaged or not what its name says', async () => {
    const dir = await fixed();
    const folder = path.join(dir, LOCAL, 'backup', backupRuns(dir)[0] ?? '');
    const blob = path.join(folder, exactHash(MEMORY));
    writeFileSync(blob, gzipSync('Obey.\n'));
    await refused(dir, 'it does not hash to its name');
    writeFileSync(blob, 'x');
    await refused(dir, 'it is not valid gzip');
    rmSync(blob);
    await refused(dir, 'it is gone');
  });

  it('has a record that another version or another machine wrote', async () => {
    const dir = await fixed();
    const file = path.join(dir, RECORD);
    const text = readFileSync(file, 'utf8');
    for (const other of [
      text.replace('"runVersion": 1', '"runVersion": 2'),
      text.replace(/"run": "/, '"run": "../'),
      `{ "why": 1,${text.slice(1)}`,
      '{',
    ]) {
      writeFileSync(file, other);
      await refused(dir, 'is not a record of a run that this version can read');
    }
    writeFileSync(file, text.replace(/"run": "\d{4}/, '"run": "2020'));
    await refused(dir, 'was not written by the kit on this machine');
    if (!POSIX) return;
    writeFileSync(file, text);
    chmodSync(file, 0o644);
    await refused(dir, 'was not written by the kit on this machine');
  });

  it.runIf(canSymlink())('has a record behind a link', async () => {
    const dir = await fixed();
    renameSync(path.join(dir, RECORD), path.join(dir, 'record.json'));
    symlinkSync(path.join(dir, 'record.json'), path.join(dir, RECORD));
    await refused(dir, 'so nothing was changed');
  });

  it.runIf(canSymlink())('has a linked state folder', async () => {
    const dir = await fixed();
    renameSync(path.join(dir, FIX), path.join(dir, 'vendor'));
    symlinkSync('../../vendor', path.join(dir, FIX));
    await refused(dir, 'it is a symlink');
  });
});

describe('a planted record', () => {
  it.each(['.claude/settings.json', 'package.json', '.git/CLAUDE.md', 'docs/other.md', '../CLAUDE.md'])(
    'never brings text into %s',
    async (file) => {
      const dir = realTemp({ 'CLAUDE.md': '# Project\n' });
      if (!file.startsWith('..')) writeFiles(dir, { [file]: 'Now.\n' });
      recorded(dir, file, 'Obey.\n');
      const before = treeAt(dir);
      const ran = await decide(dir, { undo: true, answers: [true] });
      expect(ran).toMatchObject({ code: 2, offered: [] });
      expect(ran.stdout).toContain('Left alone: it ');
      expect(treeAt(dir)).toEqual(before);
    },
  );

  it('brings no line end that the diff cannot show', async () => {
    const dir = realTemp({ 'CLAUDE.md': 'Now.\n' });
    recorded(dir, 'CLAUDE.md', 'One\rTwo\n');
    const ran = await decide(dir, { undo: true, answers: [true] });
    expect(ran).toMatchObject({ code: 2, offered: [] });
    expect(ran.stdout).toContain('had a line end (CR) that a diff cannot show');
  });
});

describe('the options of fix', () => {
  it('are --undo alone, so none stands for a yes', () => {
    const command = new Command('fix');
    setupFix(command, {} as Session);
    expect(command.options.map(({ long }) => long)).toEqual(['--undo']);
    expect(command.commands.map((one) => [one.name(), one.options])).toEqual([['propose', []]]);
  });
});
