import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { installAt, installed, installRows, onlyFinding } from './doctor-install-helpers.js';
import { fixtureCopy, git, writeFiles } from './helpers.js';
import { runInit, runUninstall, runUpdate } from './init-helpers.js';
import { edit, kitWith, read } from './update-helpers.js';

const SHARED = '.claude/agent-memory';
const LOCAL = '.claude/agent-memory-local';
const SHARE_LINE = `!${SHARED}/`;
const NOTES = { [`${SHARED}/tester/MEMORY.md`]: 'hunter2\n', [`${LOCAL}/tester/MEMORY.md`]: 'hunter2\n' };
const NOTES_STAY = `The notes of your own agents in ${SHARED}/ and ${LOCAL}/ stay: they are yours`;
const KIT_LINES = `${SHARED}/\n${LOCAL}/\n`;

/** The kit before it ignored the notes. */
const EARLIER = {
  version: '0.9.0',
  catalog: kitWith({
    'modules/base/module.json': (text) =>
      text.replace(`    "${SHARED}/",\n`, '').replace(`    "${LOCAL}/",\n`, ''),
  }),
};

const share = (dir: string): void => {
  edit(dir, '.gitignore', (text) => `${text}\n${SHARE_LINE}\n`);
};

const isIgnored = (dir: string, folder: string): boolean =>
  git(dir, 'status', '--porcelain', '--ignored', '-uall', '--', folder).startsWith('!! ');

async function initialised(kit?: typeof EARLIER): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  git(dir, 'init', '-q');
  expect((await runInit(dir, ['--yes'], kit)).code).toBe(0);
  writeFiles(dir, NOTES);
  return dir;
}

describe("the kit's .gitignore block and the notes of the user's agents (ADR-0021)", () => {
  it('ignores both folders', async () => {
    const dir = await initialised();
    expect([isIgnored(dir, SHARED), isIgnored(dir, LOCAL)]).toEqual([true, true]);
  });

  it("gets the lines with an update, which leaves a team's line to share the notes alone", async () => {
    const dir = await initialised(EARLIER);
    expect(read(dir, '.gitignore')).not.toContain('agent-memory');
    share(dir);
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    const text = read(dir, '.gitignore');
    expect(text).toContain(KIT_LINES);
    expect(text.indexOf(SHARE_LINE)).toBeGreaterThan(text.indexOf(`:end base`));
    expect([isIgnored(dir, SHARED), isIgnored(dir, LOCAL)]).toEqual([false, true]);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
    expect(read(dir, '.gitignore')).toBe(text);
  });
});

describe("INS-18: notes of the user's agents that git shares (ADR-0021)", () => {
  it('is silent while git ignores them', async () => {
    const dir = await installed();
    writeFiles(dir, NOTES);
    expect(installRows(dir)).toEqual([]);
  });

  it('is a note for the team where git tracks them, without a line of them', async () => {
    const dir = await installed();
    writeFiles(dir, NOTES);
    git(dir, 'add', '-f', SHARED);
    const found = onlyFinding(dir, 'INS-18');
    expect(found).toMatchObject({ severity: 'info', file: SHARED, line: null, local: false });
    expect(found.problem).toBe('git tracks notes that your agents wrote in this folder.');
    expect(found.fix).toContain(`run git rm -r --cached ${SHARED} and commit`);
    expect(JSON.stringify(installAt(dir))).not.toContain('hunter2');
  });

  it('is a note where the next git add would share them', async () => {
    const dir = await installed();
    writeFiles(dir, NOTES);
    edit(dir, '.gitignore', (text) => text.replace(KIT_LINES, ''));
    const found = installAt(dir).findings.filter(({ id }) => id === 'INS-18');
    expect(found.map(({ file }) => file)).toEqual([SHARED, LOCAL]);
    expect(found[0]?.problem).toContain('git does not ignore');
    expect(found[0]?.fix).toMatch(/^add \.claude\/agent-memory\/ to \.gitignore; or, to share them, /);
    expect(found[1]?.fix).toBe(`add ${LOCAL}/ to .gitignore.`);
  });

  it('is silent for a folder a team shares on purpose, and only for that one', async () => {
    const dir = await installed();
    writeFiles(dir, NOTES);
    share(dir);
    git(dir, 'add', '-f', SHARED, LOCAL);
    expect(installRows(dir)).toEqual([`INS-18 info ${LOCAL}:-`]);
  });

  it('is silent for an empty folder', async () => {
    const dir = await installed();
    edit(dir, '.gitignore', (text) => text.replace(KIT_LINES, ''));
    mkdirSync(path.join(dir, SHARED), { recursive: true });
    expect(installRows(dir).filter((row) => row.startsWith('INS-18'))).toEqual([]);
  });

  it('is silent where there is no repository', () => {
    const { dir: bare } = fixtureCopy('ts-app');
    writeFiles(bare, NOTES);
    expect(installRows(bare).filter((row) => row.startsWith('INS-18'))).toEqual([]);
  });
});

describe("uninstall and the notes of the user's agents (ADR-0021)", () => {
  it.each([[['--yes']], [['--yes', '--force']]])(
    'leaves them with %j, and says so in one line',
    async (flags) => {
      const dir = await initialised();
      const { code, stdout } = await runUninstall(dir, flags);
      expect(code).toBe(0);
      expect(stdout).toContain(
        `${NOTES_STAY}, and git status may show them once the kit's .gitignore lines are gone.\n`,
      );
      for (const [file, text] of Object.entries(NOTES)) expect(read(dir, file)).toBe(text);
    },
  );

  it("says that the lines go from the user's own .gitignore too", async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { ...NOTES, '.gitignore': 'dist/\n' });
    await runInit(dir, ['--yes']);
    const { stdout } = await runUninstall(dir, ['--yes']);
    expect(stdout).toContain(`${NOTES_STAY}, and git status may show them`);
    expect(read(dir, '.gitignore')).toBe('dist/\n');
  });

  it('speaks of no lines that go while the block stays, and of no notes where there are none', async () => {
    const dir = await initialised();
    writeFiles(dir, { 'CLAUDE.local.md': 'Mine.\n' });
    const { stdout } = await runUninstall(dir, ['--yes']);
    expect(stdout).toContain(`  kept      .gitignore base: `);
    expect(stdout).toContain(`${NOTES_STAY}.\n`);
    const { dir: other } = fixtureCopy('ts-app');
    await runInit(other, ['--yes']);
    expect((await runUninstall(other, ['--yes'])).stdout).not.toContain('notes of your own agents');
  });
});
