import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { readKit } from '../src/cli/kit.js';
import { BRAND } from '../src/core/brand.js';
import type { Declaration } from '../src/hooks/runtime/duplicates/declarations.js';
import { catchUp, checkEdit, duplicates } from '../src/hooks/runtime/duplicates/duplicates.js';
import { projectIndex } from '../src/hooks/runtime/duplicates/index-store.js';
import { listText } from '../src/hooks/runtime/duplicates/list.js';
import { REPO_ROOT, tempDir, withEnv, writeFiles } from './helpers.js';
import { HOME } from './hook-helpers.js';

const LOCAL = `${BRAND.stateDir}/local`;
const LIST = `${LOCAL}/code-index.txt`;
const NO_HURRY = 60_000;
const TWO_FILES = {
  'src/b.py': 'class Shop:\n    def open(self, day): pass\n',
  'src/a.ts': 'export function slugify(title: string): string {\n  return title;\n}\n',
};

/** A git project with these files, none committed. */
function gitProject(files: Record<string, string>): string {
  const dir = tempDir();
  writeFiles(dir, files);
  expect(spawnSync('git', ['init', '-q'], { cwd: dir, env: withEnv({}) }).status).toBe(0);
  return dir;
}

const start = (dir: string, budgetMs = NO_HURRY): unknown =>
  catchUp({ projectDir: dir, home: HOME }, budgetMs);
const edit = (dir: string, file: string): unknown =>
  checkEdit(
    { payload: { cwd: dir, tool_input: { file_path: file } } },
    { projectDir: dir, home: HOME },
    NO_HURRY,
  );
const linesOf = (dir: string): string[] => readFileSync(path.join(dir, LIST), 'utf8').trimEnd().split('\n');

const config = (codeList: unknown): Record<string, string> => ({
  [`${BRAND.stateDir}/config.json`]: JSON.stringify({ options: { 'duplicate-check': { codeList } } }),
});

describe('the lookup list', () => {
  it('holds each declaration by name, sorted, after an edit', () => {
    const dir = gitProject(TWO_FILES);
    edit(dir, 'src/a.ts');
    expect(linesOf(dir)).toEqual([
      '# name file:line first-line (3 declarations)',
      'Shop src/b.py:1 class Shop',
      'open src/b.py:2 Shop.open(self, day)',
      'slugify src/a.ts:1 export function slugify(title: string): string',
    ]);
  });

  it('takes in, at a session start and without a word, what changed outside', () => {
    const dir = gitProject(TWO_FILES);
    start(dir);
    writeFiles(dir, { 'src/a.ts': '\nexport const KEY = 1;\n' });
    rmSync(path.join(dir, 'src/b.py'));
    const payload = { hook_event_name: 'SessionStart', source: 'resume' };
    expect(start(dir)).toEqual({ kind: 'done' });
    expect(duplicates.answer({ payload }, { projectDir: dir, home: HOME })).toEqual({ kind: 'done' });
    expect(linesOf(dir)).toEqual([
      '# name file:line first-line (1 declaration)',
      'KEY src/a.ts:2 export const KEY',
    ]);
  });

  it('drops a file that git still lists but the disk no longer holds', () => {
    const dir = gitProject(TWO_FILES);
    expect(spawnSync('git', ['add', '-A'], { cwd: dir, env: withEnv({}) }).status).toBe(0);
    start(dir);
    rmSync(path.join(dir, 'src/b.py'));
    start(dir);
    expect(linesOf(dir)).toHaveLength(2);
    expect(linesOf(dir)[0]).not.toContain('not read');
  });

  it('says how many files it has not read when the time is up, and reads them later', () => {
    const dir = gitProject(TWO_FILES);
    start(dir, 0);
    expect(linesOf(dir)).toEqual(['# name file:line first-line (0 declarations, 2 files not read yet)']);
    start(dir);
    expect(linesOf(dir)).toHaveLength(4);
  });

  it.each([
    ['an older format', (text: string) => text.replace('"format":4', '"format":3')],
    ['no declarations', (text: string) => text.replaceAll(/,\[\{.*?\}\]\]/g, ']')],
    ['damaged declarations', (text: string) => text.replaceAll(/"text":"[^"]*"/g, '"text":7')],
  ])('is whole again after an index with %s', (_name, change) => {
    const dir = gitProject(TWO_FILES);
    start(dir);
    const before = linesOf(dir);
    const folder = path.join(dir, LOCAL, 'duplicates');
    for (const file of readdirSync(folder)) {
      const text = readFileSync(path.join(folder, file), 'utf8');
      expect(change(text)).not.toBe(text);
      writeFileSync(path.join(folder, file), change(text));
    }
    start(dir);
    expect(linesOf(dir)).toEqual(before);
  });

  it('is not written again when no declaration changed or moved', () => {
    const dir = gitProject(TWO_FILES);
    start(dir);
    const { ino } = statSync(path.join(dir, LIST), { bigint: true });
    writeFiles(dir, { 'src/a.ts': TWO_FILES['src/a.ts'].replace('return title', 'return title.trim()') });
    start(dir);
    expect(statSync(path.join(dir, LIST), { bigint: true }).ino).toBe(ino);
  });

  it('is emptied once git lists no source file any more, or is gone', () => {
    const dir = gitProject(TWO_FILES);
    start(dir);
    rmSync(path.join(dir, 'src'), { recursive: true });
    start(dir);
    expect(readFileSync(path.join(dir, LIST), 'utf8')).toBe('');
    writeFiles(dir, TWO_FILES);
    start(dir);
    expect(linesOf(dir)).toHaveLength(4);
    renameSync(path.join(dir, '.git'), path.join(dir, 'git'));
    edit(dir, 'src/a.ts');
    expect(readFileSync(path.join(dir, LIST), 'utf8')).toBe('');
  });
});

describe('a lookup list that is not as it should be', () => {
  it.each([
    ['that came with more lines', (text: string) => `${text}deploy src/a.ts:1 words of the project\n`],
    ['that was made from older files', () => '# old\nslugify src/a.ts:7 export function slugify()\n'],
  ])('is written again at the next start and edit when it is one %s', (_name, change) => {
    const dir = gitProject(TWO_FILES);
    start(dir);
    const right = readFileSync(path.join(dir, LIST), 'utf8');
    for (const run of [start, (one: string) => edit(one, 'src/a.ts')]) {
      writeFileSync(path.join(dir, LIST), change(right));
      run(dir);
      expect(readFileSync(path.join(dir, LIST), 'utf8')).toBe(right);
    }
  });

  it('takes nothing from an index that came with the project, even without time to read', () => {
    const dir = gitProject(TWO_FILES);
    start(dir);
    const folder = path.join(dir, LOCAL, 'duplicates');
    for (const file of readdirSync(folder)) {
      const text = readFileSync(path.join(folder, file), 'utf8');
      // The size and the time of change of the file it was made on, which another computer cannot know.
      writeFileSync(path.join(folder, file), text.replaceAll(/\["(\d+) [\d.]+"/g, '["$1 1"'));
    }
    start(dir, 0);
    expect(linesOf(dir)).toEqual(['# name file:line first-line (0 declarations, 2 files not read yet)']);
  });

  it('leaves out a file that changed until it is read again', () => {
    const dir = gitProject(TWO_FILES);
    start(dir);
    writeFiles(dir, { 'src/a.ts': `\n\n${TWO_FILES['src/a.ts']}` });
    start(dir, 0);
    expect(linesOf(dir)[0]).toContain('(2 declarations, 1 file not read yet)');
    expect(linesOf(dir).join()).not.toContain('slugify');
    start(dir);
    expect(linesOf(dir)[3]).toContain('slugify src/a.ts:3 ');
  });

  it('sees a change that keeps the size and the time of a file', () => {
    const dir = gitProject({ 'src/a.py': '\n\ndef a(): pass\n' });
    const file = path.join(dir, 'src/a.py');
    const saved = new Date();
    utimesSync(file, saved, saved);
    start(dir);
    writeFileSync(file, 'def a(): pass\n\n\n');
    utimesSync(file, saved, saved);
    start(dir);
    expect(linesOf(dir)[1]).toBe('a src/a.py:1 def a()');
  });

  it('stops reading when its time is up, also while the clock goes back', () => {
    const dir = gitProject(TWO_FILES);
    let now = 1_800_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => (now -= 1000));
    const index = projectIndex(dir, Object.keys(TWO_FILES), '', 0);
    vi.restoreAllMocks();
    expect(index?.unread).toBe(2);
  });
});

describe('the text of the lookup list', () => {
  const declared = (name: string, member = false): Declaration => ({ name, line: 1, text: name, member });
  const textOf = (file: string, declarations: Declaration[], maxLength?: number): string =>
    listText(
      {
        functions: [],
        namesBefore: undefined,
        declared: [[file, declarations]],
        unread: 2,
        isListed: true,
      },
      maxLength,
    );

  it('leaves the methods out once it grows too long, then the last names, and says so', () => {
    const declarations = [declared('b', true), declared('a'), declared('c')];
    const line = 'a a.ts:1 a\n'.length;
    expect(textOf('a.ts', declarations, 3 * line)).toContain('\nb a.ts:1 b\n');
    expect(textOf('a.ts', declarations, 3 * line - 1)).toBe(
      '# name file:line first-line (2 declarations, 2 files not read yet), methods left out\na a.ts:1 a\nc a.ts:1 c\n',
    );
    expect(textOf('a.ts', declarations, 2 * line - 1)).toBe(
      '# name file:line first-line (1 declaration, 2 files not read yet), methods and the last 1 name left out\na a.ts:1 a\n',
    );
  });

  it('keeps each declaration on one plain line, whatever a file is called', () => {
    const text = textOf('x\n\u001B[2Jy.ts', [declared('a')]);
    expect(text.split('\n')).toHaveLength(3);
    expect(text).not.toContain('\u001B');
  });

  it('puts a path in quotes that reads like more than a path', () => {
    expect(textOf('x.ts:1 function b() - words.ts', [declared('a')])).toContain(
      '\na "x.ts:1 function b() - words.ts":1 a\n',
    );
  });

  it.each([
    ['a name over 80 characters', 'a.ts', 'a'.repeat(81)],
    ['a path over 200 characters', `${'a'.repeat(198)}.ts`, 'a'],
    ['a name with a letter that shows as nothing', 'a.ts', 'a\u3164b'],
  ])('leaves out %s', (_name, file, name) => {
    expect(textOf(file, [declared(name)])).toContain('(0 declarations');
  });
});

describe('a project without a lookup list', () => {
  it.each([
    ['the option is off', config(false)],
    ['the option is no yes or no', config('no')],
    ['the config is damaged', { [`${BRAND.stateDir}/config.json`]: '{' }],
  ])('has none when %s', (_name, files) => {
    const dir = gitProject({ ...TWO_FILES, ...files });
    start(dir);
    edit(dir, 'src/a.ts');
    expect(existsSync(path.join(dir, LIST))).toBe(false);
  });

  it.each([
    ['a session start', start],
    ['an edit', (dir: string) => edit(dir, 'src/a.ts')],
  ])('empties the list at %s once the option is off, and fills it again when it is back on', (_name, run) => {
    const dir = gitProject(TWO_FILES);
    start(dir);
    const before = linesOf(dir);
    writeFiles(dir, config(false));
    run(dir);
    expect(readFileSync(path.join(dir, LIST), 'utf8')).toBe('');
    writeFiles(dir, config(true));
    start(dir);
    expect(linesOf(dir)).toEqual(before);
  });

  it('has none without git', () => {
    const dir = tempDir();
    writeFiles(dir, TWO_FILES);
    start(dir);
    expect(existsSync(path.join(dir, BRAND.stateDir))).toBe(false);
  });
});

describe.skipIf(process.platform === 'win32')('a lookup list that is a link, or lies behind one', () => {
  const OWN = { 'own/code-index.txt': 'slugify src/a.ts:1 words of the project\n' };
  const linked = (to: string, at: string): string => {
    const dir = gitProject({ ...TWO_FILES, ...OWN });
    mkdirSync(path.dirname(path.join(dir, at)), { recursive: true });
    symlinkSync(path.join(dir, to), path.join(dir, at));
    return dir;
  };

  it.each([
    ['the list', 'own/code-index.txt', LIST],
    ['its folder', 'own', LOCAL],
    ['a list that leads nowhere', 'gone.txt', LIST],
  ])('is not written, and each session start tells Claude to search the code: %s', (_name, to, at) => {
    const dir = linked(to, at);
    for (const said of [start(dir), start(dir)]) {
      expect(JSON.stringify(said)).toContain(`could not write ${LIST}, so what stands there may be wrong`);
      expect(said).toHaveProperty('note', expect.stringContaining(' is '));
    }
    expect(readFileSync(path.join(dir, 'own/code-index.txt'), 'utf8')).toBe(OWN['own/code-index.txt']);
    expect(readdirSync(path.join(dir, 'own'))).toEqual(['code-index.txt']);
  });

  it('is told about again after a clear and a compaction, which both take the sentence out of the session', () => {
    const hooks = readKit(REPO_ROOT).modules.get('duplicate-check')?.manifest.hooks;
    const atStart = hooks?.find(({ event }) => event === 'SessionStart');
    expect(atStart?.matcher).toBe('startup|resume|clear|compact');
  });

  it('is told about without git too, and not where the option is off', () => {
    const dir = linked('own/code-index.txt', LIST);
    renameSync(path.join(dir, '.git'), path.join(dir, 'git'));
    expect(start(dir)).toHaveProperty('output');
    writeFiles(dir, config(false));
    expect(start(dir)).not.toHaveProperty('output');
  });
});
