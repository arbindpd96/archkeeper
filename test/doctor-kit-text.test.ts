import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { checkContext } from '../src/core/doctor/check-context.js';
import { withKitFix } from '../src/core/doctor/kit-fix.js';
import { contentHash } from '../src/core/hash.js';
import { emptyLock, type Lock, readLock } from '../src/core/lock.js';
import { doctorView } from '../src/cli/doctor-view.js';
import { findingsAt, findingsIn, line, seen } from './doctor-projects.js';
import { fixtureCopy, realTemp } from './helpers.js';
import { runInit } from './init-helpers.js';

const OPEN = `<!-- ${BRAND.markerPrefix}:begin commands -->\n`;
const CLOSE = `<!-- ${BRAND.markerPrefix}:end commands -->\n`;
const BODY = '\n@./gone.md\n\n';
const KIT = { name: 'kit', version: '1.0.0' };
const conflict = (ours: string, theirs: string): string =>
  `<<<<<<< HEAD\n${ours}=======\n${theirs}>>>>>>> branch\n`;

function lockWith(more: Partial<Lock>): Lock {
  return { ...emptyLock(KIT), ...more };
}

describe('the fix for text the kit wrote (#42, rule 5)', () => {
  const root = (): string => realTemp({ 'CLAUDE.md': `Mine.\n\n${OPEN}${BODY}${CLOSE}\n@./mine.md\n` });
  const blockLock = (body: string): Lock =>
    lockWith({ blocks: new Map([['CLAUDE.md', new Map([['commands', { base: contentHash(body) }]])]]) });

  it('is update for a block the user left alone, and only inside it', () => {
    const [inside, outside] = findingsAt(root(), blockLock(BODY));
    expect(inside && line(inside)).toBe('MEM-01 error CLAUDE.md:5');
    expect(inside?.fix).toMatch(/run npx \S+ update, /);
    expect(inside?.fix).not.toContain('--restore');
    expect(outside?.fix).not.toContain('update');
  });

  it('is to delete an edited block and restore it, or to correct it by hand', () => {
    const [inside] = findingsAt(root(), blockLock('other'));
    expect(inside?.fix).toContain('correct the path');
    expect(inside?.fix).toContain('delete the block "commands", markers included, and run');
    expect(inside?.fix).toContain('update --restore CLAUDE.md');
  });

  it('covers both without a lock', () => {
    const [inside] = findingsAt(root());
    expect(inside?.fix).toContain('if you changed it');
  });

  it('covers a rule the kit owns, and never a document it only created', () => {
    const file = '.claude/rules/r.md';
    const dir = realTemp({ [file]: BODY });
    const entry = (strategy: 'owned' | 'create-only', base: string): Lock =>
      lockWith({ files: new Map([[file, { module: 'm', strategy, base }]]) });
    expect(findingsAt(dir, entry('owned', contentHash(BODY)))[0]?.fix).toMatch(/run npx \S+ update, /);
    expect(findingsAt(dir, entry('owned', contentHash('x')))[0]?.fix).toContain('delete this file and run');
    expect(findingsAt(dir, entry('create-only', contentHash('x')))[0]?.fix).not.toContain('update');
  });

  it.each(['MEM-21', 'MEM-26', 'MEM-27'])('keeps the advice of %s first, whatever the lock says', (id) => {
    const context = checkContext(doctorView(root(), realTemp()));
    const words = { problem: 'p', why: 'w', fix: 'take it out.' };
    const draft = { id, severity: 'warn', file: 'CLAUDE.md', line: 5, ...words } as const;
    for (const lock of [undefined, blockLock(BODY), blockLock('other')]) {
      expect(withKitFix(context, draft, lock).fix).toMatch(
        /^take it out; .*for the kit's own text, .*run npx /u,
      );
    }
  });

  it('is the plain one where the markers do not pair up', () => {
    const [found] = findingsIn({ 'CLAUDE.md': `${OPEN}${BODY}` });
    expect(found?.fix).not.toContain('update');
  });

  it('fits the lock and the blocks that init writes', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes'], { brand: BRAND });
    const read = readLock(readFileSync(path.join(dir, BRAND.stateDir, 'lock.json'), 'utf8'), KIT);
    if (read.conflicted) throw new Error('init wrote a conflicted lock');
    writeFileSync(path.join(dir, 'package.json'), '{ "scripts": {} }');
    const fixes = findingsAt(dir, read.lock).filter(({ id }) => id === 'MEM-16');
    expect(fixes.length).toBeGreaterThan(0);
    for (const { fix } of fixes) expect(fix).toMatch(/the kit wrote this text: run npx \S+ update, [^;]*$/);
  });
});

describe('MEM-18, a git conflict left in a memory file', () => {
  it('is an error at its first line, with the lines of both sides', () => {
    const [found] = findingsIn({ 'CLAUDE.md': `A.\n\n${conflict('a\nb\n', 'c\n')}` });
    expect(found && line(found)).toBe('MEM-18 error CLAUDE.md:3');
    expect(found?.problem).toContain('yours: lines 4-5, theirs: line 7');
  });

  it('reads the diff3 form, an empty side, CRLF, and one finding per conflict', () => {
    const diff3 = '<<<<<<< a\nx\n||||||| base\ny\n=======\n>>>>>>> b\n';
    const found = findingsIn({ 'CLAUDE.md': `${diff3}${conflict('a\n', 'b\n')}`.replaceAll('\n', '\r\n') });
    expect(found.map(line)).toEqual(['MEM-18 error CLAUDE.md:1', 'MEM-18 error CLAUDE.md:7']);
    expect(found[0]?.problem).toContain('yours: line 2, theirs: nothing');
  });

  it.each([
    ['a heading underline', 'Title\n=======\n'],
    ['an example in a code block', `\`\`\`\n${conflict('a\n', 'b\n')}\`\`\`\n`],
    ['markers out of order', '>>>>>>> b\n=======\n<<<<<<< a\n'],
    ['other lengths', '<<<<<<<< a\n========\n>>>>>>>> b\n'],
  ])('says nothing of %s', (_name, text) => {
    expect(seen({ 'CLAUDE.md': text })).toEqual([]);
  });

  it('is an error in a rule, a warning in what only a rule imports, and found in text no one could analyse', () => {
    const text = conflict('a\n', 'b\n');
    expect(seen({ '.claude/rules/r.md': text })).toEqual(['MEM-18 error .claude/rules/r.md:1']);
    expect(seen({ '.claude/rules/r.md': '@../../a.md\n', 'a.md': text })).toEqual(['MEM-18 warn a.md:1']);
    expect(seen({ 'CLAUDE.md': `${text}${'> '.repeat(80)}x\n` })).toEqual([
      'MEM-19 info CLAUDE.md:-',
      'MEM-18 error CLAUDE.md:1',
    ]);
  });

  it('finds one that update wrote inside a code block', () => {
    const written = conflict('a\n', 'b\n').replace('>>>>>>> branch', `>>>>>>> ${BRAND.displayName}@1.0.0`);
    expect(seen({ 'CLAUDE.md': `\`\`\`\n${written}\`\`\`\n` })).toEqual(['MEM-18 error CLAUDE.md:2']);
  });

  it('says when it is in a kit block, and quotes none of its text', () => {
    const [found] = findingsIn({ 'CLAUDE.md': `${OPEN}\n${conflict('private a\n', 'b\n')}\n${CLOSE}` });
    expect(found?.problem).toContain('the kit\'s block "commands"');
    expect(JSON.stringify(found)).not.toContain('private');
  });

  it('ends on many markers that never close', () => {
    const found = seen({ 'CLAUDE.md': '<<<<<<< a\n=======\n'.repeat(50_000) });
    expect(found.filter((one) => one.startsWith('MEM-18'))).toEqual([]);
  });
});
