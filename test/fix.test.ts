import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { readBackupBlob } from '../src/cli/backup.js';
import { RESTART_STEP } from '../src/cli/plan-lines.js';
import { BRAND } from '../src/core/brand.js';
import type { Draft } from '../src/core/fix/draft-format.js';
import { exactHash } from '../src/core/hash.js';
import { installed } from './doctor-install-helpers.js';
import { decide, FIX, LOCAL, plant, proposed, treeAt, waiting } from './fix-helpers.js';
import { realTemp, stubEnv, writeFiles } from './helpers.js';
import { runCommand } from './init-helpers.js';

const MEMORY = '# Project\n\n@docs/a.md\n\n@docs/b.md\n\n@docs/c.md\n';
const RECORD = `${FIX}/last-run.json`;

function change(name: string, added: string): Draft {
  return { file: 'CLAUDE.md', finding: 'MEM-01', old: `@docs/${name}.md`, new: added };
}

const THREE = [change('a', 'Use A.'), change('b', 'Use B.'), change('c', 'Use C.')];

function drafted(drafts: readonly Draft[] = THREE, files: Record<string, string> = {}): string {
  const dir = realTemp({ 'CLAUDE.md': MEMORY, ...files });
  expect(proposed(dir, drafts).stderr).toBe('');
  expect(waiting(dir)).toHaveLength(drafts.length);
  return dir;
}

function memoryOf(dir: string): string {
  return readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
}

function backupRuns(dir: string): string[] {
  return readdirSync(path.join(dir, LOCAL, 'backup'));
}

beforeEach(() => {
  // A coding agent that runs these tests has its mark set, and `fix` refuses there.
  stubEnv('CLAUDECODE', '');
});

describe('fix', () => {
  it('writes what was approved in one apply, with no preselected each time', async () => {
    const dir = drafted();
    const ran = await decide(dir, { answers: ['yes', 'no', 'yes'] });
    expect(ran).toMatchObject({ code: 0, stderr: '', offered: ['no', 'no', 'no'] });
    const after = MEMORY.replace('@docs/a.md', 'Use A.').replace('@docs/c.md', 'Use C.');
    expect(memoryOf(dir)).toBe(after);
    const runs = backupRuns(dir);
    expect(runs).toHaveLength(1);
    const backup = `${LOCAL}/backup/${runs[0] ?? ''}`;
    expect(readBackupBlob(dir, backup, exactHash(MEMORY)).toString()).toBe(MEMORY);
    expect(waiting(dir)).toEqual([]);
    expect(JSON.parse(readFileSync(path.join(dir, RECORD), 'utf8'))).toEqual({
      ...{ runVersion: 1, run: runs[0] },
      files: { 'CLAUDE.md': { before: exactHash(MEMORY), after: exactHash(after) } },
    });
    for (const said of ['Changed: "CLAUDE.md"', backup, 'fix --undo takes this back', RESTART_STEP]) {
      expect(ran.stdout).toContain(said);
    }
  });

  it('shows the finding in the words of doctor, the size and the diff', async () => {
    const { stdout } = await decide(drafted([change('a', 'Use A.\nAlways.')]), { answers: ['no'] });
    expect(stdout).toContain('Draft 1 of 1: "CLAUDE.md" MEM-01\n  CLAUDE.md:3: ');
    expect(stdout).toContain('  Why: ');
    expect(stdout).toContain('+2 -1 lines\n--- a/CLAUDE.md\n+++ b/CLAUDE.md\n@@ -1,6 +1,7 @@\n # Project\n');
    expect(stdout).toContain('\n-@docs/a.md\n+Use A.\n+Always.\n');
    expect(stdout).toContain('No change was approved, so nothing was written.');
  });

  it('names what else doctor would report with the change', async () => {
    const files = { 'docs/new.md': 'See:\n\n@./lost.md\n' };
    const ran = await decide(drafted([change('a', '@docs/new.md')], files), { answers: ['no'] });
    expect(ran.stdout).toMatch(/With this change, check would also report:\n {2}docs\/new\.md:3: .*MEM-01/);
  });

  it.each([['quit'], [undefined]])('changes nothing and keeps every draft on %s', async (last) => {
    const dir = drafted();
    const before = treeAt(dir);
    expect(await decide(dir, { answers: ['yes', last] })).toMatchObject({ code: 1, stderr: '' });
    expect(treeAt(dir)).toEqual(before);
  });

  it('says so when nothing waits, also without a terminal', async () => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    const ran = await decide(dir, {});
    expect(ran.code).toBe(0);
    expect(ran.stdout).toContain('No draft waits. In Claude Code, the fix skill drafts fixes');
    expect(treeAt(dir)).toEqual(treeAt(realTemp({ 'CLAUDE.md': MEMORY })));
  });

  it('names the command in a project that is set up', async () => {
    const config = JSON.stringify({ version: 1, preset: 'small' });
    const dir = realTemp({ 'CLAUDE.md': MEMORY, [`${BRAND.stateDir}/config.json`]: config });
    expect((await decide(dir, {})).stdout).toContain('In Claude Code, /fix drafts fixes');
    const person = await runCommand('fix', dir, [], { brand: BRAND, interactive: true, columns: 80 });
    expect(person.stdout).toMatch(/^ .* fix {2}\S+\n\n +\S No draft waits\.\n +In Claude Code, \/fix /u);
  });

  it('leaves the lock, the base files and all else of an install alone', async () => {
    const dir = await installed();
    writeFiles(dir, { 'CLAUDE.local.md': '@docs/gone.md\n' });
    const outside = (): Record<string, string> =>
      Object.fromEntries(Object.entries(treeAt(dir)).filter(([file]) => !file.startsWith(`${LOCAL}/`)));
    const before = outside();
    proposed(dir, [{ file: 'CLAUDE.local.md', finding: 'MEM-01', old: '@docs/gone.md', new: 'Gone.' }]);
    expect((await decide(dir, { answers: ['yes'] })).code).toBe(0);
    expect(outside()).toEqual({ ...before, 'CLAUDE.local.md': Buffer.from('Gone.\n').toString('base64') });
  });
});

describe('fix where nobody can answer', () => {
  it.each([
    ['without a terminal', '', undefined, 'no terminal to ask on'],
    ['in the shell of an agent', '1', ['yes', 'yes', 'yes'], 'belongs to a coding agent'],
  ])('only shows the drafts %s', async (_name, mark, answers, reason) => {
    stubEnv('CLAUDECODE', mark);
    const dir = drafted();
    const before = treeAt(dir);
    const ran = await decide(dir, answers === undefined ? {} : { answers });
    expect(ran).toMatchObject({ code: 1, offered: [] });
    expect(ran.stdout).toContain('+Use C.');
    expect(ran.stderr).toContain(reason);
    expect(ran.stderr).toContain(`npx ${BRAND.npmName} fix in your own terminal`);
    expect(treeAt(dir)).toEqual(before);
  });

  it.each([{ yes: true }, { json: true }])('takes no %o for an answer', async (flags) => {
    const dir = drafted();
    const before = treeAt(dir);
    const ran = await decide(dir, { flags, answers: ['yes', 'yes', 'yes'] });
    expect(ran).toMatchObject({ code: 1, stdout: '', offered: [] });
    expect(ran.stderr).toContain('cannot be used with fix');
    expect(treeAt(dir)).toEqual(before);
  });
});

describe('fix on a file that changed', () => {
  it('drops the draft when it changed before the question', async () => {
    const dir = drafted([change('a', 'Use A.')]);
    writeFileSync(path.join(dir, 'CLAUDE.md'), `${MEMORY}\nMore.\n`);
    const ran = await decide(dir, { answers: [] });
    expect(ran).toMatchObject({ code: 2, offered: [] });
    expect(ran.stdout).toContain('Not offered: the file changed after this was drafted.');
    expect([memoryOf(dir), waiting(dir)]).toEqual([`${MEMORY}\nMore.\n`, []]);
  });

  it('writes nothing and keeps every draft when it changes during a question', async () => {
    const files = { 'CLAUDE.local.md': '@docs/d.md\n' };
    const dir = drafted(
      [change('a', 'Use A.'), { ...change('d', 'Use D.'), file: 'CLAUDE.local.md' }],
      files,
    );
    let asked = 0;
    const whileAsking = (): void => {
      asked += 1;
      if (asked === 2) writeFileSync(path.join(dir, 'CLAUDE.md'), 'Mine.\n');
    };
    const ran = await decide(dir, { answers: ['yes', 'yes'], whileAsking });
    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('CLAUDE.md');
    expect([memoryOf(dir), readFileSync(path.join(dir, 'CLAUDE.local.md'), 'utf8')]).toEqual([
      'Mine.\n',
      '@docs/d.md\n',
    ]);
    expect(waiting(dir)).toHaveLength(2);
  });
});

// `fix propose` refuses drafts that clash, but `fix` trusts no stored draft.
function planted(drafts: readonly Draft[], text: string): string {
  const dir = realTemp({ 'CLAUDE.md': text });
  plant(dir, drafts, text);
  return dir;
}

describe('a draft after an earlier yes', () => {
  it('is dropped when its lines are gone, and offered when the answer was no', async () => {
    const both = { ...change('a', 'Use both.'), old: '@docs/a.md\n\n@docs/b.md' };
    const drafts = [both, change('b', 'Use B.')];
    const ran = await decide(planted(drafts, MEMORY), { answers: ['yes'] });
    expect(ran.code).toBe(2);
    expect(ran.stdout).toContain('Not offered: the draft has an "old" that is not in the file.');
    expect((await decide(planted(drafts, MEMORY), { answers: ['no', 'no'] })).code).toBe(0);
  });

  it('is judged on the text it would change, so two harmless halves make no secret', async () => {
    const first = { ...change('a', `npm_${'a'.repeat(18)}`), old: '@docs/a.md ' };
    const dir = planted([first, change('b', 'a'.repeat(18))], '@docs/a.md @docs/b.md\n');
    const ran = await decide(dir, { answers: ['yes'] });
    expect(ran.code).toBe(2);
    expect(ran.stdout).toContain('Not offered: the draft holds a likely secret (npm token).');
  });
});

/** The text a printed diff leads to, from the text it was made of. */
function patched(text: string, diff: readonly string[]): string {
  const from = text.split('\n');
  const result: string[] = [];
  let at = 0;
  for (const line of diff) {
    const start = /^@@ -(\d+),/.exec(line)?.[1];
    if (start !== undefined) {
      result.push(...from.slice(at, Number(start) - 1));
      at = Number(start) - 1;
    } else if (line.startsWith('+')) result.push(line.slice(1));
    else {
      expect(from[at]).toBe(line.slice(1));
      if (line.startsWith(' ')) result.push(line.slice(1));
      at += 1;
    }
  }
  return [...result, ...from.slice(at)].join('\n');
}

function diffsIn(stdout: string): string[][] {
  return stdout
    .split('--- a/CLAUDE.md\n+++ b/CLAUDE.md\n')
    .slice(1)
    .map((rest) => (rest.split('\n\n')[0] ?? '').split('\n'));
}

describe('the text fix writes', () => {
  it('is the text that the approved diffs lead to', async () => {
    const word = fc.stringMatching(/^[A-Z][a-z]{1,8}$/);
    const part = fc.record({ before: word, lines: fc.array(word, { maxLength: 3 }), yes: fc.boolean() });
    await fc.assert(
      fc.asyncProperty(fc.array(part, { minLength: 1, maxLength: 4 }), async (parts) => {
        const names = parts.map((_, index) => `gone-${String(index)}`);
        const memory = parts
          .map(({ before }, index) => `${before}\n\n@docs/${names[index] ?? ''}.md\n`)
          .join('\n');
        const drafts = parts.map(({ lines }, index) => change(names[index] ?? '', lines.join('\n')));
        const dir = drafted(drafts, { 'CLAUDE.md': memory });
        const { code, stdout } = await decide(dir, { answers: parts.map(({ yes }) => (yes ? 'yes' : 'no')) });
        expect(code).toBe(0);
        const approved = diffsIn(stdout).filter((_, index) => parts[index]?.yes);
        expect(memoryOf(dir)).toBe(approved.reduce(patched, memory));
      }),
      { numRuns: 12 },
    );
  });
});
