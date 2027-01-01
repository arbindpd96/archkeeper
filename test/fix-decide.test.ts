import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Draft } from '../src/core/fix/draft-format.js';
import type * as Editable from '../src/core/fix/editable.js';
import { decide, plant, treeAt, UNCLEAR, waiting } from './fix-helpers.js';
import { realTemp, REPO_ROOT, stubEnv } from './helpers.js';

// Runs around each time `fix` reads the file of a draft, with the number of that read.
const reads = vi.hoisted((): Record<'before' | 'after', (count: number) => void> & { count: number } => ({
  count: 0,
  before: () => undefined,
  after: () => undefined,
}));

vi.mock('../src/core/fix/editable.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Editable>();
  const editable: typeof actual.editable = (project, file) => {
    reads.count += 1;
    reads.before(reads.count);
    const found = actual.editable(project, file);
    reads.after(reads.count);
    return found;
  };
  return { ...actual, editable };
});

const MEMORY = '# Project\n\nA line to keep.\n\nx\n\ny\n\nz\n\n@docs/a.md\n';
const DRAFT: Draft = { file: 'CLAUDE.md', finding: 'MEM-01', old: '@docs/a.md', new: 'Use A.' };

function planted(draft: Partial<Draft> = {}): string {
  const dir = realTemp({ 'CLAUDE.md': MEMORY });
  plant(dir, [{ ...DRAFT, ...draft }], MEMORY);
  return dir;
}

beforeEach(() => {
  stubEnv('CLAUDECODE', '');
  Object.assign(reads, { count: 0, before: () => undefined, after: () => undefined });
});

describe('the text a yes is for', () => {
  it.each([1, 2, 3])('is the text whose hash was checked, with another one at read %i alone', async (at) => {
    const dir = planted();
    const file = path.join(dir, 'CLAUDE.md');
    const other = MEMORY.replace('A line to keep.\n\n', '');
    const putAt = (text: string) => (count: number) => {
      if (count === at) writeFileSync(file, text);
    };
    Object.assign(reads, { before: putAt(other), after: putAt(MEMORY) });
    await decide(dir, { answers: ['yes'] });
    expect(readFileSync(file, 'utf8')).toContain('A line to keep.');
  });

  it('needs a clear yes: any other answer writes nothing and keeps the draft', async () => {
    const dir = planted();
    const before = treeAt(dir);
    expect((await decide(dir, { answers: [UNCLEAR] })).code).toBe(1);
    expect(treeAt(dir)).toEqual(before);
  });
});

describe('the question', () => {
  it('repeats the size, and says to scroll up past a screen of changed lines', async () => {
    const long = Array.from({ length: 40 }, (_, index) => `Rule ${String(index)}.`).join('\n');
    const short = long.slice(0, long.lastIndexOf('\n'));
    const asked = async (added: string): Promise<readonly string[]> =>
      (await decide(planted({ new: added }), { answers: ['no'] })).asked;
    expect(await asked(short)).toEqual(['Write this change (+39 -1 lines) to "CLAUDE.md"?']);
    expect(await asked(long)).toEqual([
      'Write this change (+40 -1 lines) to "CLAUDE.md"? Scroll up to see all of it.',
    ]);
  });

  it('is not asked for a draft that goes, which the person hears', async () => {
    const dir = planted({ old: 'Nothing.' });
    const kept = await decide(dir, {});
    expect(kept.stdout).toContain('Not offered: the draft has an "old" that is not in the file.\n');
    expect(kept.stdout).not.toContain('is dropped');
    const ran = await decide(dir, { answers: [] });
    expect(ran.stdout).toContain('This draft is dropped, unless you quit.');
    expect([ran.code, waiting(dir)]).toEqual([2, []]);
  });
});

describe('Ctrl+C while files are written', () => {
  it('is held for the apply and the record, and no longer', async () => {
    const [on, off] = [vi.spyOn(process, 'on'), vi.spyOn(process, 'off')];
    const signals = (calls: readonly (readonly unknown[])[]): unknown[] =>
      calls.map(([name]) => name).filter((name) => name === 'SIGINT');
    await decide(planted(), { answers: ['yes'] });
    expect([signals(on.mock.calls), signals(off.mock.calls)]).toEqual([['SIGINT'], ['SIGINT']]);
    vi.restoreAllMocks();
  });

  // Windows ends a process that is sent a signal, whatever listens.
  it.runIf(process.platform !== 'win32')('does not end the program before the step is done', () => {
    const module = pathToFileURL(path.join(REPO_ROOT, 'src/cli/uninterrupted.ts')).href;
    const step = `() => { process.kill(process.pid, 'SIGINT'); console.log('written'); }`;
    const run = (code: string): string =>
      spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '--eval', code], {
        encoding: 'utf8',
      }).stdout;
    expect(run(`import { uninterrupted } from '${module}'; uninterrupted(${step});`)).toBe('written\n');
    expect(run(`(${step})();`)).toBe('');
  });
});
