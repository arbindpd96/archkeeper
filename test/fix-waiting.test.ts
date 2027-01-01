import { afterEach, describe, expect, it, vi } from 'vitest';
import { storeDrafts } from '../src/cli/fix-store.js';
import { BRAND } from '../src/core/brand.js';
import { type Draft, MAX_DRAFTS } from '../src/core/fix/draft-format.js';
import { LOCAL, proposed, verdicts, waiting } from './fix-helpers.js';
import { realTemp, writeFiles } from './helpers.js';
import { runDoctor } from './init-helpers.js';

const GOOD: Draft = { file: 'CLAUDE.md', finding: 'MEM-01', old: '@docs/a.md\n', new: '' };
const OTHER: Draft = { ...GOOD, old: '@docs/b.md\n' };
const MEMORY = '@docs/a.md\n\n@docs/b.md\n';

/** What each waiting draft changes, and into what. */
function changes(dir: string): string[] {
  return waiting(dir).map((kept) =>
    'draft' in kept ? `${kept.draft.old.trim()} -> ${kept.draft.new}` : kept.problem,
  );
}

/** Lets this many drafts of another file wait. */
function fill(dir: string, count: number): void {
  const baseHash = 'a'.repeat(64);
  const drafts = Array.from({ length: count }, (_, index) => ({
    ...GOOD,
    file: 'AGENTS.md',
    old: `line ${String(index)}`,
    baseHash,
  }));
  storeDrafts(dir, BRAND, drafts);
}

describe('drafts proposed again', () => {
  it('replace the ones that wait for the same lines, and leave the others', () => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    for (let run = 0; run < 3; run += 1) expect(proposed(dir, [GOOD, OTHER]).code).toBe(0);
    expect(changes(dir)).toEqual(['@docs/a.md -> ', '@docs/b.md -> ']);
    proposed(dir, [{ ...GOOD, old: '@docs/a.md\r\n', new: 'New.\n' }]);
    expect(changes(dir)).toEqual(['@docs/b.md -> ', '@docs/a.md -> New.\n']);
  });

  it('stay when the new one is refused', () => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    proposed(dir, [GOOD]);
    expect(proposed(dir, [{ ...GOOD, new: '@docs/lost.md\n' }]).code).toBe(2);
    expect(changes(dir)).toEqual(['@docs/a.md -> ']);
  });
});

describe('the drafts that wait in all', () => {
  it('are at most 100, and one more is refused with the reason', () => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    fill(dir, MAX_DRAFTS - 1);
    const ran = proposed(dir, [GOOD, OTHER]);
    expect(ran.code).toBe(2);
    expect(verdicts(ran)).toEqual([
      'stored   "CLAUDE.md" MEM-01',
      'refused  "CLAUDE.md" MEM-01: 100 drafts wait already, so a person has to decide on some of them first',
    ]);
    expect(waiting(dir)).toHaveLength(MAX_DRAFTS);
  });

  it('may still be replaced when they are 100', () => {
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    proposed(dir, [GOOD]);
    fill(dir, MAX_DRAFTS - 1);
    expect(proposed(dir, [{ ...GOOD, new: 'New.\n' }]).code).toBe(0);
    expect(waiting(dir)).toHaveLength(MAX_DRAFTS);
    expect(changes(dir).at(-1)).toBe('@docs/a.md -> New.\n');
  });
});

describe('the order of the drafts that wait', () => {
  afterEach(() => vi.useRealTimers());

  it('is the order they came in, also when many come within one millisecond', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    fill(dir, 50);
    proposed(dir, [GOOD]);
    proposed(dir, [OTHER]);
    expect(changes(dir).slice(-3)).toEqual(['line 49 -> ', '@docs/a.md -> ', '@docs/b.md -> ']);
  });

  it('does not follow a name far ahead of a clock that was set back', () => {
    const now = Date.now();
    vi.useFakeTimers({ toFake: ['Date'], now: now + 30_000 });
    const dir = realTemp({ 'CLAUDE.md': MEMORY });
    proposed(dir, [GOOD]);
    vi.setSystemTime(now);
    proposed(dir, [OTHER]);
    expect(changes(dir)).toEqual(['@docs/b.md -> ', '@docs/a.md -> ']);
  });
});

describe('a project without the kit that has drafts', () => {
  it.each(['.DS_Store', 'Thumbs.db', 'desktop.ini', 'notes.txt'])(
    'is still one when its state folder also has %s',
    async (name) => {
      const dir = realTemp({ 'CLAUDE.md': MEMORY });
      proposed(dir, [GOOD]);
      const before = await runDoctor(dir, [], { brand: BRAND });
      writeFiles(dir, { [`${BRAND.stateDir}/${name}`]: '' });
      const after = await runDoctor(dir, [], { brand: BRAND });
      expect([after.code, after.stdout, after.stderr]).toEqual([before.code, before.stdout, before.stderr]);
      expect(proposed(dir, [GOOD]).code).toBe(0);
    },
  );

  it.each([`${BRAND.stateDir}/base/x`, `${BRAND.hookDir}/x`])(
    'is an install that lost its state where %s is there',
    async (file) => {
      const dir = realTemp({ 'CLAUDE.md': MEMORY, [`${LOCAL}/x`]: '', [file]: '' });
      const ran = await runDoctor(dir, [], { brand: BRAND });
      expect([ran.code, ran.stderr]).toEqual([1, expect.stringContaining('there is no install to check')]);
    },
  );
});
