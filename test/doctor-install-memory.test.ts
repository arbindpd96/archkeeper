import { appendFileSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { calmPrograms, installed, LOCK, reportOf, rowOf } from './doctor-install-helpers.js';
import { fixtureCopy, realTemp, writeFiles } from './helpers.js';
import { existingClaudeSetup, runDoctor, runInit } from './init-helpers.js';
import { SECRET_SAMPLES } from './secret-samples.js';
import { edit } from './update-helpers.js';

type Report = ReturnType<typeof reportOf>;

const PROJECTS: readonly (readonly [name: string, make: () => string])[] = [
  ...['ts-app', 'py-app', 'mixed'].map((name) => [name, () => fixtureCopy(name).dir] as const),
  ['existing-claude-setup', existingClaudeSetup],
];
const TABLE = PROJECTS.flatMap(([name, make]) =>
  ['small', 'medium', 'full'].map((preset) => [name, preset, make] as const),
);

const [, SECRET] = SECRET_SAMPLES.find(([kind]) => kind === 'AWS access key') ?? ['', ''];

/** Problems of MEM-01 to MEM-19, of the audit and of the heuristics, each a paragraph. */
const PROBLEMS = [
  '@docs/gone.md',
  '@docs',
  `The key is ${SECRET}.`,
  'a\u200b\u200bb',
  'Run `make deploy`.',
  'Write clean code.',
].join('\n\n');
const PROBLEM_FILES = {
  Makefile: 'build:\n',
  'docs/a.md': '',
  '.cursorrules': 'Use tabs.\n',
  '.claude/rules/mine.md': '---\nglobs: src/**\n---\n\nUse tabs.\n',
  '.claude/rules/old.mdc': 'Use tabs.\n',
};

async function doctorAt(dir: string): Promise<Report> {
  return reportOf((await runDoctor(dir, ['--json'], { brand: BRAND, programs: calmPrograms() })).stdout);
}

function addProblems(dir: string): void {
  writeFiles(dir, PROBLEM_FILES);
  appendFileSync(path.join(dir, 'CLAUDE.md'), `\n${PROBLEMS}\n`);
}

/** Takes the kit's record and hooks away, so that doctor sees the same memory files in a project without the kit. */
function withoutKit(dir: string): void {
  for (const folder of [BRAND.stateDir, BRAND.hookDir]) {
    renameSync(path.join(dir, folder), path.join(realTemp(), 'away'));
  }
}

function memoryRows({ findings }: Report): string[] {
  return findings.filter(({ id }) => id.startsWith('MEM-')).map(rowOf);
}

describe('the memory files of an install get every check', () => {
  it.each(TABLE)('and a fresh one gives nothing but the estimate: %s, %s', async (_name, preset, make) => {
    const dir = make();
    await runInit(dir, ['--yes', '--preset', preset], { brand: BRAND });
    const report = await doctorAt(dir);
    expect(memoryRows(report).filter((row) => !row.startsWith('MEM-13 info'))).toEqual([]);
    expect(report.score).toEqual({ version: 2, value: 100, partial: false });
  });

  it.each(TABLE)('and the score they have without the kit: %s, %s', async (_name, preset, make) => {
    const dir = make();
    addProblems(dir);
    const before = await doctorAt(dir);
    await runInit(dir, ['--yes', '--preset', preset], { brand: BRAND });
    const withKit = await doctorAt(dir);
    withoutKit(dir);
    const after = await doctorAt(dir);
    expect(withKit.score.value).toBeLessThan(60);
    expect([before.score, after.score]).toEqual([withKit.score, withKit.score]);
    expect(memoryRows(withKit)).toEqual(memoryRows(after));
    // init puts text of the kit above the user's, so only the line may differ.
    const withoutLine = (report: Report): string[] =>
      memoryRows(report)
        .filter((row) => !row.startsWith('MEM-13 info'))
        .map((row) => row.replace(/:[^:]*$/u, ''));
    expect(withoutLine(withKit)).toEqual(withoutLine(before));
    const ids = memoryRows(withKit).map((row) => row.slice(0, 6));
    expect(ids).toEqual(
      expect.arrayContaining([
        ...['MEM-01', 'MEM-20', 'MEM-22', 'MEM-23', 'MEM-26', 'MEM-27', 'MEM-28', 'MEM-31', 'MEM-37'],
      ]),
    );
  });
});

describe('a user’s text in and beside a kit block', () => {
  const lineOf = (dir: string, file: string, text: string): number =>
    readFileSync(path.join(dir, file), 'utf8').split('\n').indexOf(text) + 1;

  it('is checked at its own file and line, and only the text inside gets the fix for a block', async () => {
    const dir = await installed();
    const inside = 'Ask before you run `make inside`.';
    const beside = 'Ask before you run `make beside`.';
    writeFiles(dir, { Makefile: 'build:\n' });
    edit(dir, 'AGENTS.md', (text) => text.replace('## Principles', `## Principles\n\n${inside}`));
    appendFileSync(path.join(dir, 'AGENTS.md'), `\n${beside}\n`);
    const found = (await doctorAt(dir)).findings.filter(({ id }) => id === 'MEM-28');
    expect(found.map(rowOf)).toEqual(
      [inside, beside].map((text) => `MEM-28 warn AGENTS.md:${String(lineOf(dir, 'AGENTS.md', text))}`),
    );
    expect(found[0]?.fix).toMatch(/^correct the name, .+; or, for the kit's own text, delete the block /u);
    expect(found[1]?.fix).toMatch(/^correct the name, or add the target; the file has build\.$/u);
  });

  it('keeps the advice on a leaked key where the lock is broken', async () => {
    const dir = await installed();
    edit(dir, 'AGENTS.md', (text) => text.replace('## Principles', `## Principles\n\nThe key is ${SECRET}.`));
    writeFiles(dir, { [LOCK]: '{' });
    const [found] = (await doctorAt(dir)).findings.filter(({ id }) => id === 'MEM-26');
    expect(found?.fix).toMatch(/^take it out and replace the secret where it was issued; /u);
    expect(found?.fix).toContain(`run npx ${BRAND.npmName} update`);
  });

  it('gets no fix that names a command of the kit where the kit is not installed', async () => {
    const dir = await installed();
    writeFiles(dir, { Makefile: 'build:\n' });
    edit(dir, 'AGENTS.md', (text) => text.replace('## Principles', '## Principles\n\nRun `make inside`.'));
    withoutKit(dir);
    const { findings } = await doctorAt(dir);
    expect(findings.map(({ id }) => id)).toContain('MEM-28');
    for (const { fix } of findings) expect(fix).not.toContain(BRAND.npmName);
  });
});
