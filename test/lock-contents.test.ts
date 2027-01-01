import { describe, expect, it } from 'vitest';
import { contentHash } from '../src/core/hash.js';
import { emptyLock, firstLock, isRecorded, type Lock, lockPaths, lockSides } from '../src/core/lock.js';

const KIT = { name: 'acmekit', version: '1.2.0' };
const BASE = contentHash('a\n');
const LOCK: Lock = {
  ...emptyLock(KIT),
  files: new Map([
    ['docs/notes.md', { module: 'base', strategy: 'create-only', base: BASE }],
    ['.claude/rules/acmekit/a.md', { module: 'base', strategy: 'owned', base: BASE }],
  ]),
  blocks: new Map([['CLAUDE.md', new Map([['imports', { base: BASE }]])]]),
  json: new Map([
    ['docs/notes.md', new Map<string, string>()],
    ['.mcp.json', new Map<string, string>()],
  ]),
  removed: [{ path: 'AGENTS.md', blockId: 'rules' }, { path: 'docs/x.md' }],
};

describe('what a lock names', () => {
  it('lists each path once, whatever the kit owns of it', () => {
    expect(lockPaths(LOCK)).toEqual([
      'docs/notes.md',
      '.claude/rules/acmekit/a.md',
      'CLAUDE.md',
      '.mcp.json',
    ]);
  });

  it('records a file it has an entry for and one with a removal, not one with only blocks', () => {
    const paths = ['docs/notes.md', 'docs/x.md', 'AGENTS.md', 'CLAUDE.md', 'docs/y.md'];
    expect(paths.map((path) => isRecorded(LOCK, path))).toEqual([true, true, true, false, false]);
    expect(isRecorded(undefined, 'docs/notes.md')).toBe(false);
  });
});

describe('a lock as read', () => {
  it('gives the locks it holds, and the first of them', () => {
    const other = emptyLock(KIT);
    const reads = [
      undefined,
      { conflicted: false, lock: LOCK } as const,
      { conflicted: true, sides: [other, LOCK] } as const,
      { conflicted: true, sides: [] } as const,
    ];
    expect(reads.map(lockSides)).toEqual([[], [LOCK], [other, LOCK], []]);
    expect(reads.map(firstLock)).toEqual([undefined, LOCK, other, undefined]);
  });
});
