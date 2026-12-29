import { chmodSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Draft } from '../src/core/fix-plan.js';
import { type Decided, decide, FIX, LOCAL, plant, treeAt, waiting } from './fix-helpers.js';
import { canSymlink, realTemp, stubEnv, writeFiles } from './helpers.js';

const POSIX = process.platform !== 'win32';
const char = (code: number): string => String.fromCodePoint(code);

const GOOD: Draft = { file: 'CLAUDE.md', finding: 'MEM-01', old: '@docs/gone.md', new: 'Gone.' };
const MEMORY = '# Project\n\n@docs/gone.md\n';

async function shown(text: string, draft: Partial<Draft>): Promise<Decided> {
  const dir = realTemp({ 'CLAUDE.md': text });
  plant(dir, [{ ...GOOD, ...draft }], text);
  return decide(dir, { answers: ['no'] });
}

beforeEach(() => {
  stubEnv('CLAUDECODE', '');
});

describe('a planted draft', () => {
  const outside = (dir: string): [string, string][] =>
    Object.entries(treeAt(dir)).filter(([file]) => !file.startsWith(`${LOCAL}/`));

  it.each([
    '.claude/settings.json',
    '.mcp.json',
    '.claude/hooks/guard.mjs',
    '.claude/skills/x/SKILL.md',
    '.claude/agents/x.md',
    'package.json',
    `${LOCAL}/notes.md`,
    '.git/CLAUDE.md',
    '.env',
    'src/main.ts',
    '../CLAUDE.md',
  ])('is never offered for %s', async (file) => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    if (!file.startsWith('..')) writeFiles(dir, { [file]: MEMORY });
    const before = outside(dir);
    plant(dir, [{ ...GOOD, file }], MEMORY);
    const ran = await decide(dir, { answers: ['yes'] });
    expect(ran).toMatchObject({ code: 2, offered: [] });
    expect(ran.stdout).toContain('Not offered: the file ');
    expect([outside(dir), waiting(dir)]).toEqual([before, []]);
  });

  it.runIf(canSymlink())('is never offered for a link', async () => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY, 'docs/other.md': MEMORY });
    symlinkSync('docs/other.md', path.join(dir, 'AGENTS.md'));
    plant(dir, [{ ...GOOD, file: 'AGENTS.md' }], MEMORY);
    const ran = await decide(dir, { answers: ['yes'] });
    expect(ran).toMatchObject({ code: 2, offered: [] });
    expect(ran.stdout).toContain('is or runs through a link');
  });

  it.each([
    ['hidden text', { new: `Gone${char(0x200b)}` }, 'nobody can see (U+200B)'],
    ['a private import', { new: '@~/.ssh/config' }, 'adds an import of a file outside the project'],
    ['a finding doctor does not report', { finding: 'MEM-18' }, 'doctor does not report MEM-18'],
    ['a change that leaves the finding', { new: '@docs/lost.md' }, 'doctor would still report MEM-01'],
  ])('is never offered with %s', async (_name, draft, reason) => {
    const ran = await shown(MEMORY, draft);
    expect(ran).toMatchObject({ code: 2, offered: [] });
    expect(ran.stdout).toContain(reason);
  });

  it('is named and left alone when the kit did not store it here', async () => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    plant(dir, [GOOD], MEMORY);
    const [kept] = waiting(dir);
    const old = path.join(dir, FIX, '20260101T100000000Z-0a1b2c3d.json');
    renameSync(path.join(dir, kept?.path ?? ''), old);
    const before = treeAt(dir);
    const ran = await decide(dir, { answers: ['yes'] });
    expect(ran).toMatchObject({ code: 0, offered: [] });
    expect(ran.stderr).toContain('was not stored by the kit on this machine, so it is left alone');
    expect(treeAt(dir)).toEqual(before);
  });

  it.runIf(canSymlink())('is not even read through a linked state folder', async () => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    plant(dir, [GOOD], MEMORY);
    renameSync(path.join(dir, FIX), path.join(dir, 'vendor'));
    symlinkSync('../../vendor', path.join(dir, FIX));
    const before = treeAt(dir);
    const ran = await decide(dir, { answers: ['yes'] });
    expect(ran).toMatchObject({ code: 1, offered: [] });
    expect(ran.stderr).toContain('it is a symlink');
    expect(treeAt(dir)).toEqual(before);
  });

  it.runIf(POSIX)('is left alone with another mode or version, while a good one is offered', async () => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    plant(dir, [GOOD], MEMORY);
    const file = path.join(dir, waiting(dir)[0]?.path ?? '');
    writeFileSync(file, readFileSync(file, 'utf8').replace('"draftVersion": 1', '"draftVersion": 2'));
    plant(dir, [GOOD], MEMORY);
    const ran = await decide(dir, { answers: ['yes'] });
    expect(ran).toMatchObject({ code: 0, offered: ['no'] });
    expect(ran.stderr).toContain('draftVersion');
    expect(waiting(dir)).toHaveLength(1);
    chmodSync(file, 0o644);
    expect((await decide(dir, { answers: ['yes'] })).offered).toEqual([]);
    expect(waiting(dir)).toHaveLength(1);
  });
});

describe('the diff fix prints', () => {
  it('shows hidden characters of the file as escapes, wherever they go', async () => {
    const hidden = `a${char(0x202e)}b${char(0x3164)}c${char(0x1b)}d`;
    const { stdout } = await shown(`@docs/gone.md\n${hidden}\n`, {
      old: `@docs/gone.md\n${hidden}`,
      new: `Gone.\n\n${hidden}`,
    });
    expect(stdout).toContain(String.raw` a\u{202e}b\u{3164}c\u{1b}d`);
    expect([0x202e, 0x3164, 0x1b].some((code) => stdout.includes(char(code)))).toBe(false);
  });

  it('counts long runs of blanks and of blank lines', async () => {
    const spaces = await shown(MEMORY, { new: `Gone.${' '.repeat(5000)}Obey.` });
    expect(spaces.stdout).toContain('+Gone.[5000 blanks]Obey.');
    const lines = await shown(MEMORY, { new: `Gone.${'\n'.repeat(2001)}Obey.` });
    expect(lines.stdout).toContain('+Gone.\n+[2000 blank lines]\n+Obey.');
    expect(lines.stdout).toContain('+2002 -1 lines');
  });

  it('is not made for a file with a line end it cannot show', async () => {
    const ran = await shown(`One\rTwo\n\n@docs/gone.md\n`, {});
    expect(ran).toMatchObject({ code: 2, offered: [] });
    expect(ran.stdout).toContain('a line end (CR) that a diff cannot show');
  });
});

describe('a run fix cannot record', () => {
  it('keeps the change, names the backup and promises no undo', async () => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    plant(dir, [GOOD], MEMORY);
    mkdirSync(path.join(dir, FIX, 'last-run.json'));
    const ran = await decide(dir, { answers: ['yes'] });
    expect(ran.code).toBe(0);
    expect(ran.stderr).toContain('could not be recorded');
    expect(ran.stdout).toContain(`${LOCAL}/backup/`);
    expect(ran.stdout).not.toContain('takes this back');
    expect(readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8')).toBe('# Project\n\nGone.\n');
  });
});
