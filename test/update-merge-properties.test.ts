import { existsSync } from 'node:fs';
import path from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { exactHash } from '../src/core/hash.js';
import { writeFiles } from './helpers.js';
import { installed, treeOf } from './doctor-install-helpers.js';
import { runUpdate } from './init-helpers.js';
import { changesIn, dropBases, kitWith, NEXT, read, reportOf } from './update-helpers.js';
import { WHY } from './update-merge-paths.js';

const FILES = ['AGENTS.md', WHY] as const;

// A kit that changes both files at their start, middle and end, so most edits meet a change.
const BUSY = {
  version: '1.1.0',
  catalog: kitWith({
    'modules/base/files/agents.md': (text) =>
      `${text
        .replace('## Principles\n', '## Rules\n')
        .replace(/^2\. .*\n/mu, '')
        .replace('Never duplicate it.', 'Never copy it.')}\nA last kit line.\n`,
    'modules/knowledge/files/skill-why.md': (text) =>
      `${text.replace('Cite each source', 'Name each source').replace(/^4\. .*\n/mu, '')}\nA last kit line.\n`,
  }),
};

// The user's lines start with a mark, so each can be found again; the rest is any text, trailing spaces included.
const userLine = fc
  .string({ unit: 'grapheme', maxLength: 12 })
  .map((text) => `u: ${text.replaceAll(/[\r\n\u2028\u2029]/gu, ' ')}`);
const edits = fc.record({
  inserts: fc.array(
    fc.tuple(fc.nat(), fc.oneof({ weight: 12, arbitrary: userLine }, fc.constant('======='))),
    { minLength: 1, maxLength: 4 },
  ),
  drops: fc.array(fc.nat(), { maxLength: 2 }),
  crlf: fc.boolean(),
  lastNewline: fc.boolean(),
});
type Edits = typeof edits extends fc.Arbitrary<infer T> ? T : never;

function edited(text: string, { inserts, drops, crlf, lastNewline }: Edits): string {
  const lines = text.replace(/\n$/u, '').split('\n');
  // Only the kit's prose: without a marker line of its block a file is refused, which other tests cover.
  for (const drop of drops) {
    const at = drop % lines.length;
    if (!/^(?:<!--|---)/u.test(lines[at] ?? '')) lines.splice(at, 1);
  }
  for (const [at, line] of inserts) lines.splice(at % (lines.length + 1), 0, line);
  const eol = crlf ? '\r\n' : '\n';
  return lines.join(eol) + (lastNewline ? eol : '');
}

const userLines = (text: string): string[] => text.split(/\r?\n/u).filter((line) => line.startsWith('u: '));

// One run is an install and two updates, and 60 of them pass a minute on CI's Windows machines.
const RUNS = process.platform === 'win32' ? 24 : 60;
const MINE: Edits = { inserts: [[0, 'u: mine']], drops: [], crlf: false, lastNewline: true };
// A line of the user's before each of the first 100, so one is beside whatever the kit changed.
const EVERYWHERE: Edits = {
  ...MINE,
  inserts: Array.from({ length: 100 }, (_, index) => [index * 2, 'u: mine']),
};

interface Kept {
  readonly dir: string;
  readonly file: string;
  readonly was: string;
  readonly backup: string | undefined;
}

function expectKept({ dir, file, was, backup = '' }: Kept): void {
  const now = read(dir, file);
  expect(userLines(now), file).toEqual(userLines(was));
  expect(existsSync(path.join(dir, backup, exactHash(was))), `${file} is in the backup`).toBe(now !== was);
}

describe('update through a merge in a real project (ADR-0014)', () => {
  it('loses no user line, backs up the bytes it replaces, and writes nothing when it runs again', async () => {
    const seen = new Set<string>();
    await fc.assert(
      fc.asyncProperty(
        fc.tuple(edits, edits),
        fc.constantFrom(NEXT, BUSY),
        fc.constantFrom('markers', 'rej'),
        fc.nat(7),
        async (drawn, kit, style, bases) => {
          const dir = await installed();
          for (const [index, file] of FILES.entries()) {
            writeFiles(dir, { [file]: edited(read(dir, file), drawn[index] ?? drawn[0]) });
          }
          if (bases === 0) dropBases(dir, BRAND);
          const mine = FILES.map((file) => read(dir, file));
          const args = ['--yes', '--json', '--conflict', style];

          const first = await runUpdate(dir, args, { ...kit, brand: BRAND });
          const report = reportOf(first.stdout);
          expect(first.code).toBe(report.sidecars.length + report.conflicts.length > 0 ? 2 : 0);
          for (const change of changesIn(report)) seen.add(change.split(' ')[0] ?? '');
          for (const [index, file] of FILES.entries()) {
            expectKept({ dir, file, was: mine[index] ?? '', backup: report.applied?.backup });
          }

          const before = treeOf(dir);
          const again = await runUpdate(dir, args, { ...kit, brand: BRAND });
          expect(again.code).toBe(first.code);
          expect(changesIn(reportOf(again.stdout))).toEqual([]);
          expect(treeOf(dir)).toEqual(before);
        },
      ),
      {
        numRuns: RUNS,
        // A sidecar, since the bases are gone; a merge; a conflict: each is seen however few random runs follow.
        examples: [
          [[MINE, MINE], BUSY, 'markers', 0],
          [[MINE, MINE], BUSY, 'markers', 1],
          [[EVERYWHERE, EVERYWHERE], BUSY, 'markers', 1],
        ],
      },
    );
    expect([...seen].sort()).toEqual(expect.arrayContaining(['conflict', 'merge', 'sidecar']));
  }, 120_000);
});
