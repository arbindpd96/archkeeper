import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { removeDraft } from '../src/cli/fix-store.js';
import { BRAND } from '../src/core/brand.js';
import { type Draft, PROPOSAL_BYTES } from '../src/core/fix-plan.js';
import { exactHash } from '../src/core/hash.js';
import { calmPrograms, editLock, installed } from './doctor-install-helpers.js';
import {
  FIX,
  type FixRan,
  LOCAL,
  propose,
  proposed,
  PROPOSAL,
  treeAt,
  waiting,
  writeProposal,
} from './fix-helpers.js';
import { canSymlink, git, realTemp, tempRepo, writeFiles } from './helpers.js';
import { type InitRan, runDoctor, runInit, runUpdate } from './init-helpers.js';

const POSIX = process.platform !== 'win32';
const char = (code: number): string => String.fromCodePoint(code);

const MEMORY = '# Project\n\n@docs/gone.md\n\nRun the tests.\n';
const GOOD: Draft = { file: 'CLAUDE.md', finding: 'MEM-01', old: '@docs/gone.md\n\n', new: '' };

function lines({ stdout }: FixRan): string[] {
  return stdout.split('\n').filter((line) => /^(?:stored|refused)/.test(line));
}

/** The reason the one draft is refused for, in a project with one broken import. */
function refusal(change: Partial<Draft>, files: Record<string, string> = {}): string {
  const dir = realTemp({ 'CLAUDE.md': MEMORY, ...files });
  const ran = proposed(dir, [{ ...GOOD, ...change }]);
  expect([ran.code, waiting(dir)]).toEqual([2, []]);
  return lines(ran).join('\n');
}

describe('fix propose', () => {
  it('stores a good draft with the hash of the exact bytes, and changes no other file', () => {
    const text = `${char(0xfeff)}${MEMORY.replaceAll('\n', '\r\n')}`;
    const dir = realTemp({ 'CLAUDE.md': text });
    const ran = proposed(dir, [GOOD]);
    expect(ran).toMatchObject({ code: 0, stderr: '' });
    expect(lines(ran)).toEqual(['stored   "CLAUDE.md" MEM-01']);
    expect(ran.stdout).toContain(`npx ${BRAND.npmName} fix in your own terminal`);
    const [kept, ...more] = waiting(dir);
    expect(more).toEqual([]);
    expect(kept).toMatchObject({ draft: { ...GOOD, draftVersion: 1, baseHash: exactHash(text) } });
    expect(Object.keys(treeAt(dir)).sort()).toEqual([`${LOCAL}/.gitignore`, kept?.path, 'CLAUDE.md'].sort());
    expect(readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8')).toBe(text);
    if (POSIX) expect(lstatSync(path.join(dir, kept?.path ?? '')).mode & 0o777).toBe(0o600);
  });

  it('stores the good ones in the order drafted, names each refusal and exits 2', () => {
    const imports = Array.from({ length: 12 }, (_, index) => `@docs/gone-${String(index)}.md`);
    const dir = realTemp({ 'CLAUDE.md': `${imports.join('\n\n')}\n` });
    const drafts = imports.map((old) => ({ ...GOOD, old, new: 'Gone.' }));
    const ran = proposed(dir, [...drafts, { ...GOOD, old: 'Nothing.' }]);
    expect(ran.code).toBe(2);
    expect(lines(ran).at(-1)).toBe(
      'refused  "CLAUDE.md" MEM-01: the draft has an "old" that is not in the file',
    );
    expect(waiting(dir).map((kept) => 'draft' in kept && kept.draft.old)).toEqual(imports);
  });

  it.each([
    ['a file that is not a memory file', { file: '.claude/settings.json' }, 'the file is not a memory file'],
    ['a path outside', { file: '../CLAUDE.md' }, 'the file has a ".." segment'],
    ['a file that is not there', { file: 'AGENTS.md' }, 'the file is not there'],
    ['a document that nothing imports', { file: 'docs/other.md' }, 'the file is not a memory file'],
    ['hidden text', { new: `Gone${char(0x202e)}` }, 'nobody can see (U+202E)'],
    ['a likely secret', { new: `npm_${'a'.repeat(36)}` }, 'holds a likely secret (npm token)'],
    ['a private import', { new: '@.env\n' }, 'adds an import of a private file'],
    ['a finding doctor does not report', { finding: 'MEM-18' }, 'doctor does not report MEM-18 in that file'],
    ['a change that leaves the finding', { new: '@docs/lost.md\n\n' }, 'doctor would still report MEM-01'],
    ['a change of other lines', { old: 'Run', new: 'Do' }, 'doctor would still report MEM-01 there'],
    ['a change of nothing', { new: GOOD.old }, 'the draft changes nothing'],
  ])('refuses %s', (_name, change, reason) => {
    expect(refusal(change, { 'docs/other.md': MEMORY })).toContain(reason);
  });

  it('refuses the second of two drafts that make a secret together, or change the same lines', () => {
    const dir = realTemp({ 'CLAUDE.md': '@docs/a.md\n@docs/b.md\n' });
    const half = { ...GOOD, old: '@docs/a.md\n', new: `npm_${'a'.repeat(20)}` };
    const rest = { ...GOOD, old: '@docs/b.md', new: 'a'.repeat(16) };
    const ran = proposed(dir, [half, rest, { ...half, new: '' }]);
    expect(lines(ran)).toEqual([
      'stored   "CLAUDE.md" MEM-01',
      'refused  "CLAUDE.md" MEM-01: after the drafts above, the draft holds a likely secret (npm token)',
      'refused  "CLAUDE.md" MEM-01: after the drafts above, the draft has an "old" that is not in the file',
    ]);
    expect(lines(proposed(dir, [rest]))).toEqual(['stored   "CLAUDE.md" MEM-01']);
  });

  it('takes a document that a memory file imports, and prints a hostile file name escaped', () => {
    const files = { 'CLAUDE.md': '@docs/a.md\n', 'docs/a.md': 'See:\n\n@./gone.md\n' };
    const dir = realTemp(files);
    const ran = proposed(dir, [
      { ...GOOD, file: 'docs/a.md', old: '@./gone.md', new: 'nothing.' },
      { ...GOOD, file: `${char(0x1b)}[31m${char(0x202e)}.md` },
    ]);
    expect(lines(ran)[0]).toBe('stored   "docs/a.md" MEM-01');
    expect(lines(ran)[1]).toContain(String.raw`"\u001b[31m\u202e.md"`);
    expect([char(0x1b), char(0x202e)].some((one) => ran.stdout.includes(one))).toBe(false);
  });

  it('refuses text between the kit markers and a file the lock lists as the kit’s', async () => {
    const dir = await installed();
    writeFiles(dir, { 'docs/mine.md': '@./gone.md\n' });
    const memory = `${readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8')}\n@docs/mine.md\n\n@docs/gone.md\n`;
    writeFiles(dir, { 'CLAUDE.md': memory });
    const drafts = [
      { ...GOOD, old: '@docs/gone.md', new: 'Gone.' },
      { ...GOOD, old: '@AGENTS.md', new: 'Gone.' },
      { ...GOOD, file: 'docs/mine.md', old: '@./gone.md', new: 'Gone.' },
    ];
    expect(lines(proposed(dir, drafts)).map((line) => line.split(' ', 1)[0])).toEqual([
      'stored',
      'refused',
      'stored',
    ]);
    editLock(dir, (lock) => {
      const entry = { module: 'base', strategy: 'owned', base: 'a'.repeat(64) };
      return { ...lock, files: { ...lock.files, 'docs/mine.md': entry } };
    });
    const again = lines(proposed(dir, drafts));
    expect(again[1]).toContain("between the kit's markers");
    expect(again[2]).toContain('the file is written by the kit');
  });
});

describe('a proposal that is not one', () => {
  const cases: [string, string, string][] = [
    ['invalid JSON', `{"draftVersion":1,${char(0x202e)}${char(0x1b)}`, 'is not valid JSON'],
    ['another version', JSON.stringify({ draftVersion: 2, drafts: [GOOD] }), 'draftVersion'],
    ['an unknown key', JSON.stringify({ draftVersion: 1, drafts: [{ ...GOOD, why: 'x' }] }), 'drafts[0].why'],
    ['too many drafts', JSON.stringify({ draftVersion: 1, drafts: Array(101).fill(GOOD) }), 'at most 100'],
    ['over 1 MiB', ' '.repeat(PROPOSAL_BYTES + 1), 'at most 1 MiB'],
  ];

  it.each(cases)('exits 1, stores nothing and leaves it there: %s', (_name, text, reason) => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY, [PROPOSAL]: text });
    const ran = propose(dir);
    expect(ran).toMatchObject({ code: 1, stdout: '' });
    expect(ran.stderr).toContain(reason);
    expect([char(0x1b), char(0x202e)].some((one) => ran.stderr.includes(one))).toBe(false);
    expect(Object.keys(treeAt(dir)).sort()).toEqual([`${LOCAL}/.gitignore`, PROPOSAL, 'CLAUDE.md'].sort());
  });

  it('exits 1 without one, and writes nothing', () => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    expect(propose(dir)).toMatchObject({ code: 1, stdout: '' });
    expect(Object.keys(treeAt(dir))).toEqual(['CLAUDE.md']);
  });

  it.each([{ yes: true }, { json: true }])('refuses %o before it writes anything', (flags) => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    writeProposal(dir, [GOOD]);
    const before = treeAt(dir);
    const ran = propose(dir, flags);
    expect([ran.code, treeAt(dir)]).toEqual([1, before]);
    expect(ran.stderr).toContain('cannot be used with fix propose');
  });

  it.runIf(canSymlink())('is never read through a link, nor is anything stored through one', () => {
    const outside = realTemp({ 'p.json': JSON.stringify({ draftVersion: 1, drafts: [GOOD] }) });
    const linked = realTemp({ 'CLAUDE.md': MEMORY, [`${FIX}/x`]: '' });
    symlinkSync(path.join(outside, 'p.json'), path.join(linked, PROPOSAL));
    expect(propose(linked).stderr).toContain('is not a regular UTF-8 file');
    const inside = realTemp({ 'CLAUDE.md': MEMORY, [`${LOCAL}/x`]: '', 'vendor/x': '' });
    symlinkSync('../../vendor', path.join(inside, FIX));
    writeFiles(inside, { 'vendor/proposal.json': JSON.stringify({ draftVersion: 1, drafts: [GOOD] }) });
    const before = treeAt(inside);
    expect(propose(inside).stderr).toContain('it is a symlink');
    expect(treeAt(inside)).toEqual(before);
  });
});

describe('what fix propose leaves behind', () => {
  // What a command says and does, but for what changes with every run.
  const said = ({ code, stdout, stderr }: InitRan): unknown[] => [code, stdout, stderr];

  async function answers(dir: string): Promise<unknown[]> {
    const setup = { brand: BRAND, programs: calmPrograms() };
    return [
      said(await runDoctor(dir, [], setup)),
      said(await runInit(dir, ['--dry-run', '--yes'], setup)),
      said(await runUpdate(dir, ['--check'], setup)),
    ];
  }

  it.each([
    ['stored', GOOD],
    ['refused', { ...GOOD, old: 'Nothing.' }],
  ])('nothing git, doctor, init or update sees in a project without the kit: %s', async (_name, draft) => {
    const dir = tempRepo({ 'CLAUDE.md': MEMORY, 'package.json': '{}\n' });
    const before = await answers(dir);
    proposed(dir, [draft]);
    expect(git(dir, 'status', '--porcelain')).toBe('');
    expect(await answers(dir)).toEqual(before);
    const added = Object.keys(treeAt(dir)).filter((file) => !['CLAUDE.md', 'package.json'].includes(file));
    expect(added.every((file) => file.startsWith(`${LOCAL}/`))).toBe(true);
  });

  it('changes only local/ of an install', async () => {
    const dir = await installed();
    writeFiles(dir, { 'CLAUDE.local.md': '@docs/gone.md\n' });
    const outside = (): [string, string][] =>
      Object.entries(treeAt(dir)).filter(([file]) => !file.startsWith(`${LOCAL}/`));
    const before = outside();
    expect(proposed(dir, [{ ...GOOD, file: 'CLAUDE.local.md', old: '@docs/gone.md', new: '' }]).code).toBe(0);
    expect(outside()).toEqual(before);
  });

  it('still lets doctor tell an install that lost its config and its lock', async () => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY, [`${LOCAL}/x`]: '', [`${BRAND.stateDir}/base/x`]: '' });
    const ran = await runDoctor(dir, [], { brand: BRAND });
    expect([ran.code, ran.stderr]).toEqual([1, expect.stringContaining('there is no install to check')]);
    writeProposal(dir, [GOOD]);
    expect(propose(dir)).toMatchObject({ code: 1, stdout: '' });
    expect(waiting(dir)).toEqual([]);
  });
});

describe('the drafts that wait', () => {
  const NAME = '20261229T100000000Z-0a1b2c3d.json';

  function stored(): { dir: string; file: string; text: string } {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    proposed(dir, [GOOD]);
    const [kept] = waiting(dir);
    const file = path.join(dir, kept?.path ?? '');
    return { dir, file, text: readFileSync(file, 'utf8') };
  }

  it('hold no planted one: another name, date, mode, version or text', () => {
    const { dir, file, text } = stored();
    const now = new Date();
    writeFiles(dir, { [`${FIX}/${NAME}`]: text, [`${FIX}/mine.json`]: text });
    chmodSync(path.join(dir, FIX, NAME), 0o600);
    utimesSync(path.join(dir, FIX, NAME), now, now);
    const problems = (): unknown[] =>
      waiting(dir).map((kept) => ('problem' in kept ? kept.problem : 'offered'));
    expect(problems()).toEqual(['was not stored by the kit on this machine', 'offered']);
    writeFileSync(file, text.replace('"draftVersion": 1', '"draftVersion": 2'));
    expect(problems()[1]).toContain('draftVersion');
    writeFileSync(file, Buffer.from([0xff]));
    expect(problems()[1]).toBe('is not a draft the kit stores');
    if (!POSIX) return;
    writeFileSync(file, text);
    chmodSync(file, 0o644);
    expect(problems()[1]).toBe('was not stored by the kit on this machine');
  });

  it('go one at a time, and nothing outside their folder does', () => {
    const { dir } = stored();
    const [kept] = waiting(dir);
    expect(() => {
      removeDraft(dir, BRAND, 'CLAUDE.md');
    }).toThrow('is no draft');
    removeDraft(dir, BRAND, kept?.path ?? '');
    expect(waiting(dir)).toEqual([]);
    expect(Object.keys(treeAt(dir)).sort()).toEqual([`${LOCAL}/.gitignore`, 'CLAUDE.md'].sort());
  });

  it('are none without the folder', () => {
    const dir = realTemp();
    mkdirSync(path.join(dir, LOCAL), { recursive: true });
    expect(waiting(dir)).toEqual([]);
  });
});
