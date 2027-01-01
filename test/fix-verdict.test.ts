import { readFileSync, realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixAudit } from '../src/cli/fix-audit.js';
import type { Draft } from '../src/core/fix/draft-format.js';
import { installed, LOCK } from './doctor-install-helpers.js';
import { LOCAL, proposed, sessionIn, treeAt, verdicts, waiting } from './fix-helpers.js';
import { canSymlink, realTemp, writeFiles } from './helpers.js';

const char = (code: number): string => String.fromCodePoint(code);
const quiet = { stdout: (): void => undefined, stderr: (): void => undefined };

/** What `fix propose` says of one draft for CLAUDE.md. */
function verdict(text: string, draft: Omit<Draft, 'file'>, files: Record<string, string> = {}): string {
  const dir = realTemp({ 'CLAUDE.md': text, ...files });
  return verdicts(proposed(dir, [{ file: 'CLAUDE.md', ...draft }])).join('\n');
}

describe('a finding that only a person can answer', () => {
  const secret = `npm_${'a1B2'.repeat(9)}`;

  it.each([
    ['MEM-26', secret, 'replace it where it was issued'],
    ['MEM-27', `One${char(0x202e)}`, 'type the line again by hand'],
  ])('takes no draft, and nothing of it is kept: %s', (finding, old, advice) => {
    const dir = realTemp({ 'CLAUDE.md': `# Project\n\nUse ${old} here.\n` });
    const ran = proposed(dir, [{ file: 'CLAUDE.md', finding, old, new: '' }]);
    expect(ran.code).toBe(2);
    expect(verdicts(ran)[0]).toContain(`${finding} takes no draft`);
    expect(verdicts(ran)[0]).toContain(advice);
    expect(ran.stdout).not.toContain(old);
    expect(waiting(dir)).toEqual([]);
    expect(Object.keys(treeAt(dir)).sort()).toEqual([`${LOCAL}/.gitignore`, 'CLAUDE.md'].sort());
  });

  it('keeps nothing of a draft for another finding whose lines hold a secret', () => {
    const line = `Use ${secret}, see @./gone.md`;
    const dir = realTemp({ 'CLAUDE.md': `# Project\n\n${line}\n` });
    const ran = proposed(dir, [{ file: 'CLAUDE.md', finding: 'MEM-01', old: line, new: 'Gone.' }]);
    expect(verdicts(ran)[0]).toContain('changes a line with a likely secret (npm token)');
    expect(ran.stdout).not.toContain(secret);
    expect(Object.keys(treeAt(dir)).sort()).toEqual([`${LOCAL}/.gitignore`, 'CLAUDE.md'].sort());
  });
});

describe('a finding for lines that stand far apart', () => {
  const text = '# Project\n\n- Write clean code.\n\nRun the tests.\n\n- Follow best practices.\n';
  const draft = { finding: 'MEM-37', old: '- Write clean code.\n' };

  it('is answered by a draft that repairs one of two lines', () => {
    expect(verdict(text, { ...draft, new: '' })).toBe('stored   "CLAUDE.md" MEM-37');
    expect(verdict(text, { ...draft, new: 'One.\n\nTwo.\n' })).toBe('stored   "CLAUDE.md" MEM-37');
  });

  it('is not answered by one that repairs a line and adds another, and says how many are left', () => {
    expect(verdict(text, { ...draft, new: '- Use common sense.\n' })).toContain(
      'doctor would still report MEM-37 there, for 2 lines',
    );
    const one = '- Write clean code.\n';
    expect(verdict(one, { ...draft, new: '- Use common sense.\n' })).toContain('there, for 1 line');
  });

  it('is not answered by one that repairs two lines and adds another', () => {
    const both = { finding: 'MEM-37', old: text.slice(text.indexOf('- Write')) };
    expect(verdict(text, { ...both, new: '- Use common sense.\n' })).toContain('for a new line');
    expect(verdict(text, { ...both, new: 'Run the tests.\n\n- Follow best practices.\n' })).toContain(
      'stored',
    );
  });

  it('is answered by a draft that repairs one of two entries of a tree', () => {
    const tree = '```\nsrc/\n├── a.ts\n├── b.ts\n├── c.ts\n├── gone.ts\n└── lost.ts\n```\n';
    const files = { 'src/a.ts': '', 'src/b.ts': '', 'src/c.ts': '' };
    const gone = { finding: 'MEM-32', old: '├── gone.ts\n' };
    expect(verdict(tree, { ...gone, new: '' }, files)).toBe('stored   "CLAUDE.md" MEM-32');
    expect(verdict(tree, { ...gone, new: '├── other.ts\n' }, files)).toContain('for 2 lines');
  });
});

describe('the file of a draft', () => {
  it('is named by its first 200 characters only', () => {
    const dir = realTemp({ 'CLAUDE.md': 'Text.\n' });
    const names = ['a'.repeat(500_000), `con.${char(0x202e)}${'a'.repeat(500_000)}`];
    const ran = proposed(
      dir,
      names.map((file) => ({ file, finding: 'MEM-01', old: 'Text.', new: '' })),
    );
    expect(ran.code).toBe(2);
    expect(ran.stdout.length).toBeLessThan(2000);
    expect(ran.stdout).not.toContain(char(0x202e));
  });

  it('may have only ASCII letters in its name, and the refusal says so', () => {
    const files = { 'CLAUDE.md': '@docs/café.md\n', 'docs/café.md': '@./gone.md\n' };
    const draft = { file: 'docs/café.md', finding: 'MEM-01', old: '@./gone.md', new: '' };
    expect(verdicts(proposed(realTemp(files), [draft]))[0]).toContain(
      'the file has a character other than ASCII letters',
    );
  });

  it.each(['ours', 'theirs'])('is the kit’s when only %s of a lock in conflict lists it', async (side) => {
    const dir = await installed();
    const memory = `${readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8')}\n@docs/mine.md\n`;
    writeFiles(dir, { 'CLAUDE.md': memory, 'docs/mine.md': '@./gone.md\n' });
    const text = readFileSync(path.join(dir, LOCK), 'utf8');
    const lock = JSON.parse(text) as { files: object };
    const entry = { module: 'base', strategy: 'owned', base: 'a'.repeat(64) };
    const other = `${JSON.stringify({ ...lock, files: { ...lock.files, 'docs/mine.md': entry } }, null, 2)}\n`;
    const [ours, theirs] = side === 'ours' ? [other, text] : [text, other];
    const draft = { file: 'docs/mine.md', finding: 'MEM-01', old: '@./gone.md', new: 'Gone.' };
    expect(verdicts(proposed(dir, [draft]))).toEqual(['stored   "docs/mine.md" MEM-01']);
    writeFiles(dir, { [LOCK]: `<<<<<<< HEAD\n${ours}=======\n${theirs}>>>>>>> branch\n` });
    expect(verdicts(proposed(dir, [draft]))[0]).toContain('the file is written by the kit');
  });

  it.runIf(canSymlink())('is seen with its new text through a link too', () => {
    const linked = '.github/copilot-instructions.md';
    const dir = realTemp({ 'CLAUDE.md': 'Text.\n', 'docs/a.md': 'See CLAUDE.md.\n', '.github/x': '' });
    symlinkSync('../docs/a.md', path.join(dir, linked));
    const { findings, withText } = fixAudit(sessionIn(dir, quiet), realpathSync.native(dir), 'audit');
    const files = (found: typeof findings): unknown[] =>
      found.filter(({ id }) => id === 'MEM-31').map(({ file }) => file);
    // Another tool's file is no finding while it sends its reader to Claude Code's own.
    expect(files(findings)).toEqual([]);
    expect(files(withText('docs/a.md', 'Text.\n').findings)).toEqual([linked]);
  });
});
