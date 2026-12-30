import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyWrites } from '../src/cli/apply.js';
import { runId } from '../src/cli/backup.js';
import { recordRun } from '../src/cli/fix-record.js';
import { removeDraft } from '../src/cli/fix-store.js';
import { BRAND } from '../src/core/brand.js';
import { exactHash } from '../src/core/hash.js';
import { type Decided, decide, FIX, LOCAL, proposed, treeAt } from './fix-helpers.js';
import { realTemp, stubEnv, writeFiles } from './helpers.js';

vi.mock('../src/cli/apply.js', { spy: true });
vi.mock('../src/cli/fix-store.js', { spy: true });
vi.mock('../src/cli/fix-record.js', { spy: true });

type Pair = readonly [now: string, before: string | Uint8Array];

const char = (code: number): string => String.fromCodePoint(code);
const numbered = (count: number): string =>
  Array.from({ length: count }, (_, index) => `Line ${String(index)}.\n`).join('');

/** A project whose files hold `now`, with a record and a backup which say that `before` stood there. */
function planted(files: Readonly<Record<string, Pair>>): string {
  const run = runId();
  const backup = `${LOCAL}/backup/${run}`;
  const dir = realTemp({ 'CLAUDE.md': '# Project\n' });
  mkdirSync(path.join(dir, backup), { recursive: true });
  mkdirSync(path.join(dir, FIX));
  const entries = Object.entries(files).map(([file, [now, before]]) => {
    const bytes = Buffer.from(before);
    writeFiles(dir, { [file]: now });
    writeFileSync(path.join(dir, backup, exactHash(bytes)), gzipSync(bytes));
    return [file, { before: exactHash(bytes), after: exactHash(now) }] as const;
  });
  recordRun(dir, BRAND, { run, files: Object.fromEntries(entries) });
  return dir;
}

function undo(dir: string): Promise<Decided> {
  return decide(dir, { undo: true, answers: [true] });
}

function kitBlock(body: string): string {
  return `<!-- ${BRAND.markerPrefix}:begin notes -->\n${body}\n<!-- ${BRAND.markerPrefix}:end notes -->\n`;
}

beforeEach(() => {
  stubEnv('CLAUDECODE', '');
});

describe('a file that fix --undo leaves alone', () => {
  const cases: [string, Pair, string][] = [
    ['every line end', ['One.\nTwo.\n', 'One.\r\nTwo.\r\n'], 'had other line ends'],
    ['a line and the other ends', ['One.\nTwo.\n', 'One.\r\nThree.\r\n'], 'had other line ends'],
    ['mixed line ends', ['One.\r\nTwo.\nThree.\n', 'One.\nTwo.\r\nFour.\n'], 'had other line ends'],
    ['a lone CR there now', ['One.\rTwo.\n', 'One.\nTwo.\n'], 'has or had a line end (CR)'],
    ['nothing', ['One.\n', 'One.\n'], 'had no other text'],
    ['bytes that are no text', ['One.\n', Uint8Array.of(0x4f, 0xff, 0x0a)], 'not UTF-8 text'],
    ['a kit block', [kitBlock('Kit.'), kitBlock('Obey.')], "between the kit's markers"],
    ['a new kit block', ['One.\n', `One.\n${kitBlock('Obey.')}`], "between the kit's markers"],
  ];

  it.each(cases)('would change %s', async (_name, pair, reason) => {
    const dir = planted({ 'CLAUDE.md': pair });
    const before = treeAt(dir);
    const ran = await undo(dir);
    expect(ran).toMatchObject({ code: 2, asked: [] });
    expect(ran.stdout).toContain(reason);
    expect(ran.stdout).toMatch(
      /The backup of that run stays in \S+Z-[0-9a-f]{8}, for the files left alone\.\n$/,
    );
    expect(treeAt(dir)).toEqual(before);
  });

  it('is not one with mixed line ends that all stay', async () => {
    const dir = planted({ 'CLAUDE.md': ['One.\r\nTwo.\n', 'One.\r\nThree.\n'] });
    expect((await undo(dir)).code).toBe(0);
    expect(readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8')).toBe('One.\r\nThree.\n');
  });
});

describe('the question of fix --undo', () => {
  it('names the run by its time, below a list of its files that a long diff cannot push away', async () => {
    const dir = planted({ 'AGENTS.md': ['Now.\n', 'Then.\n'], 'CLAUDE.md': ['One.\n', numbered(60)] });
    const ran = await undo(dir);
    expect(ran.asked).toEqual([
      expect.stringMatching(
        /^Take back the fix of \d{4}-\d\d-\d\d \d\d:\d\d UTC in 2 files\? Scroll up to see all of it\.$/,
      ),
    ]);
    const above = ran.stdout.split('\nChanged:')[0]?.split('\n').slice(-3);
    expect(above).toEqual([
      expect.stringMatching(/^Back to how it was before the fix of .+ UTC:$/),
      '  "AGENTS.md" (+1 -1 lines)',
      '  "CLAUDE.md" (+60 -1 lines)',
    ]);
  });

  it('comes after what doctor would also report, for text that a draft may not bring', async () => {
    const hidden = `One.${char(0x202e)}\n\n@docs/gone.md\n`;
    const ran = await undo(planted({ 'CLAUDE.md': ['One.\n', hidden] }));
    expect(ran.code).toBe(0);
    const [, causes] = ran.stdout.split('With this change, doctor would also report:');
    expect(causes).toContain('MEM-01');
    expect(causes).toContain('MEM-27');
  });
});

describe('a run of fix after an older one', () => {
  const draft = (file: string) => ({ file, finding: 'MEM-01', old: '@docs/gone.md', new: 'Gone.' });
  const text = '@docs/gone.md\n';
  const LOST = 'The fix before this one can no longer be taken back with fix --undo.';

  async function fixedOnce(): Promise<string> {
    const dir = realTemp({ 'CLAUDE.md': text, 'CLAUDE.local.md': text });
    proposed(dir, [draft('CLAUDE.md')]);
    expect((await decide(dir, { answers: ['yes'] })).code).toBe(0);
    proposed(dir, [draft('CLAUDE.local.md')]);
    return dir;
  }

  it('promises no undo when it cannot be recorded, and the older run is not taken back instead', async () => {
    const dir = await fixedOnce();
    vi.mocked(recordRun).mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    const ran = await decide(dir, { answers: ['yes'] });
    expect(ran.code).toBe(0);
    expect(ran.stderr).toContain('could not be recorded, so fix --undo cannot take it back: disk full');
    expect(ran.stdout).toContain(`${LOCAL}/backup/`);
    expect(ran.stdout).not.toContain('takes this back');
    expect(await decide(dir, { undo: true, answers: [] })).toMatchObject({
      code: 0,
      stdout: 'There is no run of fix to take back.\n',
    });
    expect(readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8')).toBe('Gone.\n');
  });

  it('leaves the older one to be taken back when a file changed during the question', async () => {
    const dir = await fixedOnce();
    const whileAsking = (): void => {
      writeFiles(dir, { 'CLAUDE.local.md': 'Mine.\n' });
    };
    const ran = await decide(dir, { answers: ['yes'], whileAsking });
    expect(ran.code).toBe(1);
    expect(ran.stderr).not.toContain(LOST);
    expect((await undo(dir)).code).toBe(0);
    expect(readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8')).toBe(text);
    expect(readFileSync(path.join(dir, 'CLAUDE.local.md'), 'utf8')).toBe('Mine.\n');
  });

  it.each([
    ['says that the older one cannot be taken back any more', true],
    ['speaks of no older one where there is none', false],
  ])('%s when a write fails', async (_name, isSecond) => {
    const dir = isSecond ? await fixedOnce() : realTemp({ 'CLAUDE.local.md': text });
    if (!isSecond) proposed(dir, [draft('CLAUDE.local.md')]);
    vi.mocked(applyWrites).mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    const ran = await decide(dir, { answers: ['yes'] });
    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('disk full');
    expect(ran.stderr.includes(LOST)).toBe(isSecond);
  });

  it('is taken back with Ctrl+C held while the files are written', async () => {
    const dir = await fixedOnce();
    const on = vi.spyOn(process, 'on');
    expect((await undo(dir)).code).toBe(0);
    expect(on.mock.calls.filter(([name]) => String(name) === 'SIGINT')).toHaveLength(1);
    on.mockRestore();
  });

  it('only warns of a draft that cannot be deleted once the files are written', async () => {
    const dir = await fixedOnce();
    vi.mocked(removeDraft).mockImplementationOnce(() => {
      throw new Error('no permission');
    });
    const ran = await decide(dir, { answers: ['yes'] });
    expect(ran.code).toBe(0);
    expect(ran.stderr).toContain('could not be deleted, so fix shows it again: no permission');
    expect(readFileSync(path.join(dir, 'CLAUDE.local.md'), 'utf8')).toBe('Gone.\n');
  });
});
