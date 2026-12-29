import { renameSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { calmPrograms, reportOf } from './doctor-install-helpers.js';
import { canSymlink, git, realTemp, writeFiles } from './helpers.js';
import { runDoctor } from './init-helpers.js';

const BROKEN = '@gone-1.md\n\n@gone-2.md\n\n@gone-3.md\n';
const NONE = { value: null, partial: false };
const UNREAD = { value: null, partial: true };

async function run(dir: string, ...args: string[]): Promise<string> {
  return (await runDoctor(dir, args, { brand: BRAND, programs: calmPrograms() })).stdout;
}

async function scoreAt(dir: string): Promise<{ value: number | null; partial: boolean }> {
  const { value, partial } = reportOf(await run(dir, '--json')).score;
  return { value, partial };
}

function whole(value: number): { value: number; partial: boolean } {
  return { value, partial: false };
}

function part(value: number): { value: number; partial: boolean } {
  return { value, partial: true };
}

describe('a project where no memory file loads at launch', () => {
  it.each<readonly [string, Record<string, string>]>([
    ['only .cursorrules', { '.cursorrules': 'Use tabs.\n' }],
    ['only a nested CLAUDE.md', { 'packages/web/CLAUDE.md': '@gone.md\n' }],
    ['only a rule for some paths', { '.claude/rules/a.md': '---\npaths: "gone/**"\n---\nUse tabs.\n' }],
  ])('has no score with %s', async (_name, files) => {
    expect(await scoreAt(realTemp(files))).toEqual(NONE);
  });

  it.each<readonly [string, Record<string, string>]>([
    ['a rule for every path', { '.claude/rules/a.md': 'Use tabs.\n' }],
    ['an AGENTS.md alone', { 'AGENTS.md': 'Use tabs.\n' }],
  ])('is not one with %s', async (_name, files) => {
    expect(await scoreAt(realTemp(files))).toEqual(whole(100));
  });
});

describe('one more problem beside three broken imports', () => {
  it.each<readonly [string, (dir: string, file: string) => void, object]>([
    ['none', () => undefined, whole(51)],
    [
      'settings that leave out the file',
      (dir) => {
        writeFiles(dir, { '.claude/settings.json': '{"claudeMdExcludes":["**/CLAUDE.md"]}' });
      },
      whole(41),
    ],
    [
      'a name in the wrong letter case',
      (dir, file) => {
        renameSync(file, path.join(dir, 'claude.md'));
      },
      whole(49),
    ],
    [
      'a fence that never closes',
      (_dir, file) => {
        writeFileSync(file, `\`\`\`\n${BROKEN}`);
      },
      part(80),
    ],
    [
      'UTF-16',
      (_dir, file) => {
        writeFileSync(file, `\ufeff${BROKEN}`, 'utf16le');
      },
      UNREAD,
    ],
    [
      'bytes that are not UTF-8',
      (_dir, file) => {
        writeFileSync(file, Buffer.from([0xff, 0x41, 0x0a]));
      },
      UNREAD,
    ],
    [
      'more than 4 MiB',
      (_dir, file) => {
        writeFileSync(file, BROKEN + 'x\n'.repeat(2_200_000));
      },
      UNREAD,
    ],
  ])('is never a whole score above 51: %s', async (_name, change, score) => {
    const dir = realTemp({ 'CLAUDE.md': BROKEN });
    change(dir, path.join(dir, 'CLAUDE.md'));
    expect(await scoreAt(dir)).toEqual(score);
  });

  it.runIf(canSymlink())(
    'takes a fifth for a dead link, and gives no score where nothing else loads',
    async () => {
      const dir = realTemp();
      symlinkSync('gone.md', path.join(dir, 'CLAUDE.md'));
      expect(await scoreAt(dir)).toEqual(UNREAD);
      writeFiles(dir, { '.claude/rules/a.md': 'Use tabs.\n' });
      expect(await scoreAt(dir)).toEqual(part(80));
    },
  );

  it.each(['mdc', 'txt'])(
    'takes a fifth for a rule named .%s, and calls the score partial',
    async (extension) => {
      const dir = realTemp({ 'CLAUDE.md': 'Use tabs.\n', [`.claude/rules/a.${extension}`]: BROKEN });
      expect(await scoreAt(dir)).toEqual(part(80));
    },
  );

  it('takes a fifth for an AGENTS.md that nothing imports', async () => {
    const dir = realTemp({ 'CLAUDE.md': 'Use tabs.\n', 'AGENTS.md': 'Use spaces.\n' });
    expect(await scoreAt(dir)).toEqual(whole(80));
  });
});

describe('the files that git ignores', () => {
  it.each<readonly [string, Record<string, string>, Record<string, string>, number]>([
    [
      'settings that leave out files',
      { 'CLAUDE.md': BROKEN },
      { '.claude/settings.local.json': '{"claudeMdExcludes":["**/CLAUDE.md"]}' },
      51,
    ],
    [
      'a CLAUDE.local.md that imports a shared file',
      { 'CLAUDE.md': 'Use tabs.\n', 'docs/a.md': '@gone.md\n' },
      { 'CLAUDE.local.md': '@docs/a.md\n' },
      100,
    ],
    [
      'an AGENTS.md beside a CLAUDE.md',
      { 'CLAUDE.md': 'Use tabs.\n' },
      { 'AGENTS.md': 'Use spaces.\n' },
      100,
    ],
    [
      'a CLAUDE.md beside an AGENTS.md',
      { 'AGENTS.md': 'Use tabs.\n' },
      { 'CLAUDE.md': 'Use spaces.\n' },
      100,
    ],
    [
      'a rule that imports a shared file',
      { 'CLAUDE.md': 'Use tabs.\n', 'docs/a.md': '@gone.md\n' },
      { '.claude/rules/mine.md': '@docs/a.md\n' },
      100,
    ],
    [
      'a document that imports a broken one',
      { 'CLAUDE.md': '@notes.md\n', 'docs/a.md': '@gone.md\n', '.gitignore': 'notes.md\n' },
      { 'notes.md': '@docs/a.md\n' },
      100,
    ],
    [
      'a document that imports the AGENTS.md',
      { 'CLAUDE.md': '@notes.md\n', 'AGENTS.md': 'Use tabs.\n', '.gitignore': 'notes.md\n' },
      { 'notes.md': '@AGENTS.md\n' },
      80,
    ],
    [
      'a CLAUDE.md that keeps an AGENTS.md with an ignored import from loading',
      { 'AGENTS.md': '@notes.md\n', 'docs/a.md': '@gone.md\n', '.gitignore': 'notes.md\n' },
      { 'CLAUDE.md': 'Use tabs.\n', 'notes.md': '@docs/a.md\n' },
      100,
    ],
  ])('do not change the score: %s', async (_name, shared, own, value) => {
    const dir = realTemp(shared);
    git(dir, 'init', '-q');
    expect(await scoreAt(dir)).toEqual(whole(value));
    writeFiles(dir, { ...own, '.gitignore': `${Object.keys(own).join('\n')}\n` });
    expect(await scoreAt(dir)).toEqual(whole(value));
  });

  it('are still reported, and the last line says that they do not count', async () => {
    const dir = realTemp({ 'CLAUDE.md': '@gone.md\n', '.gitignore': 'CLAUDE.md\n' });
    git(dir, 'init', '-q');
    const alone = await run(dir);
    expect(alone).toContain('(MEM-01) (local)');
    expect(alone).toContain(
      'No score, since this folder has no shared memory file that loads at launch. Problems that come',
    );
    writeFiles(dir, { '.claude/rules/a.md': 'Use tabs.\n' });
    expect(await run(dir)).toContain(
      'score 100 of 100. Problems that come from files only you have do not count.',
    );
  });
});

describe('a problem in a shared file that only an own file imports', () => {
  it('is listed, and the last line says why it does not count', async () => {
    const dir = realTemp({
      'CLAUDE.md': 'Use tabs.\n',
      'CLAUDE.local.md': '@docs/a.md\n',
      'docs/a.md': '@gone.md\n',
    });
    const text = await run(dir);
    expect(text).toMatch(/docs\/a\.md:1: .+ \(MEM-01\)\n/u);
    expect(text).toContain('score 100 of 100. Problems that come from files only you have do not count.');
  });
});

describe('a check that finds more than a report lists', () => {
  it('counts every finding, in the text as in --json', async () => {
    const lines = Array.from({ length: 130 }, (_, index) => `- See \`docs/gone-${String(index)}.md\`.`);
    const dir = realTemp({ 'CLAUDE.md': `${lines.join('\n')}\n`, 'docs/a.md': '' });
    expect(await scoreAt(dir)).toEqual(whole(0));
    const text = await run(dir);
    expect(text).toContain('this check found 30 more');
    expect(text).toContain('Memory files score 0 of 100');
  });
});
