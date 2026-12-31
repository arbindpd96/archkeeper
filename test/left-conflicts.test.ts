import { describe, expect, it } from 'vitest';
import { fixtureCopy } from './helpers.js';
import { runInit, runModules, runUpdate } from './init-helpers.js';
import { edit, kitWith, NEXT, read } from './update-helpers.js';
import { WHY } from './update-merge-paths.js';

const LEFT = 'still holds a conflict in text the kit no longer writes';
const TO_DO = 'keep what you want of it and delete the <<<<<<<, |||||||, ======= and >>>>>>> lines';
const HEADING = '## Decisions';
const MAP_HEADING = '## Architecture map';
const GIT_CONFLICT = '<<<<<<< HEAD\nUse tabs.\n=======\nUse spaces.\n>>>>>>> origin/main';
const NEXT_BLOCK = {
  version: '1.1.0',
  catalog: kitWith({
    'modules/knowledge/files/agents-knowledge.md': (text) => text.replace(HEADING, `${HEADING} so far`),
    'modules/architecture-map/files/agents-architecture-map.md': (text) =>
      text.replace(MAP_HEADING, `${MAP_HEADING} today`),
  }),
};

async function project(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

/** A project whose why skill holds a marked conflict at its end, where the next kit adds a line. */
async function withConflict(): Promise<string> {
  const dir = await project();
  edit(dir, WHY, (text) => `${text}\nMine.\n`);
  expect((await runUpdate(dir, ['--yes'], NEXT)).code).toBe(2);
  expect(read(dir, WHY)).toContain('<<<<<<< yours');
  return dir;
}

/** Turns the knowledge module off, then updates: both name AGENTS.md once, for the conflict that git left. */
async function expectOnlyGits(dir: string, lines: string): Promise<void> {
  const before = read(dir, 'AGENTS.md');
  const disabled = await runModules(dir, ['disable', 'knowledge', '--yes'], NEXT_BLOCK);
  const updated = await runUpdate(dir, ['--yes'], NEXT_BLOCK);
  for (const { code, stdout, stderr } of [disabled, updated]) {
    expect(code).toBe(2);
    const rows = stdout.split('\n').filter((line) => line.startsWith('  waits     AGENTS.md:'));
    expect(rows).toEqual([expect.stringContaining(lines)]);
    expect(stderr).not.toContain(LEFT);
  }
  expect(read(dir, 'AGENTS.md')).toBe(before);
}

describe('a conflict in a file the kit stops writing', () => {
  it.each([
    ['init --skills plugin', runInit, ['--yes', '--skills', 'plugin']],
    ['modules disable', runModules, ['disable', 'knowledge', '--yes']],
  ] as const)('is named by %s, with what to do, and stays as it is', async (_name, run, args) => {
    const dir = await withConflict();
    const before = read(dir, WHY);
    const { code, stderr } = await run(dir, args, NEXT);
    expect(code).toBe(0);
    expect(stderr).toContain(`${WHY} ${LEFT}`);
    expect(stderr).toContain(TO_DO);
    expect(read(dir, WHY)).toBe(before);
  });

  it('is named by later updates until it is resolved, and never by --check', async () => {
    const dir = await withConflict();
    await runModules(dir, ['disable', 'knowledge', '--yes'], NEXT);
    expect((await runUpdate(dir, ['--yes'], NEXT)).stderr).toContain(LEFT);
    const check = await runUpdate(dir, ['--check'], NEXT);
    expect(check.code).toBe(0);
    expect(check.stderr).not.toContain(LEFT);
    edit(dir, WHY, (text) => text.replace(/^(?:<{7}|\|{7}|={7}|>{7}).*\n/gmu, ''));
    expect((await runUpdate(dir, ['--yes'], NEXT)).stderr).not.toContain(LEFT);
  });

  it('is named for a block of AGENTS.md too', async () => {
    const dir = await project();
    edit(dir, 'AGENTS.md', (text) => text.replace(HEADING, '## Our decisions'));
    expect((await runUpdate(dir, ['--yes'], NEXT_BLOCK)).code).toBe(2);
    const { stderr } = await runModules(dir, ['disable', 'knowledge', '--yes'], NEXT_BLOCK);
    expect(stderr).toContain(`AGENTS.md ${LEFT}`);
  });

  it('is named only once the conflict in a block that is still written is resolved', async () => {
    const dir = await project();
    edit(dir, 'AGENTS.md', (text) =>
      text.replace(HEADING, '## Our decisions').replace(MAP_HEADING, '## Our map'),
    );
    expect((await runUpdate(dir, ['--yes'], NEXT_BLOCK)).code).toBe(2);
    const disabled = await runModules(dir, ['disable', 'knowledge', '--yes'], NEXT_BLOCK);
    const updated = await runUpdate(dir, ['--yes'], NEXT_BLOCK);
    for (const { code, stdout, stderr } of [disabled, updated]) {
      expect(code).toBe(2);
      expect(stdout).toContain('waits     AGENTS.md: a conflict from before, to resolve');
      expect(stderr).not.toContain(LEFT);
    }
    edit(dir, 'AGENTS.md', (text) => text.replace(/<{7} yours\n(## Our map\n)[^]*?\n>{7}.*\n/u, '$1'));
    const { code, stderr } = await runUpdate(dir, ['--yes'], NEXT_BLOCK);
    expect(code).toBe(0);
    expect(stderr).toContain(`AGENTS.md ${LEFT}`);
  });

  it("is not named beside git's own conflict in that block, which waits", async () => {
    const dir = await project();
    edit(dir, 'AGENTS.md', (text) => text.replace(HEADING, GIT_CONFLICT));
    await expectOnlyGits(dir, 'yours: line');
  });

  it("is named only once git's own conflict elsewhere in the file is resolved", async () => {
    const dir = await project();
    edit(dir, 'AGENTS.md', (text) => text.replace(HEADING, '## Our decisions'));
    expect((await runUpdate(dir, ['--yes'], NEXT_BLOCK)).code).toBe(2);
    edit(dir, 'AGENTS.md', (text) => `${GIT_CONFLICT}\n${text}`);
    await expectOnlyGits(dir, 'yours: line 2, theirs: line 4');
    edit(dir, 'AGENTS.md', (text) => text.replace(`${GIT_CONFLICT}\n`, ''));
    const { code, stderr } = await runUpdate(dir, ['--yes'], NEXT_BLOCK);
    expect(code).toBe(0);
    expect(stderr).toContain(`AGENTS.md ${LEFT}`);
  });

  it('is not claimed for a file with no conflict, nor for one that is still written', async () => {
    const edited = await project();
    edit(edited, WHY, (text) => `${text}\nMine.\n`);
    const { stderr } = await runInit(edited, ['--yes', '--skills', 'plugin']);
    expect(stderr).toContain(`${WHY} is not as the kit wrote it`);
    expect(stderr).not.toContain(LEFT);
    const waiting = await withConflict();
    expect((await runUpdate(waiting, ['--yes'], NEXT)).stderr).not.toContain(LEFT);
  });
});
