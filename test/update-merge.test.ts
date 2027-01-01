import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { exactHash } from '../src/core/hash.js';
import { blobHashes, readLock } from '../src/core/lock.js';
import { writeFiles } from './helpers.js';
import { filesUnder, projectText } from './install-helpers.js';
import { initialisedProject, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { changesIn, dropBases, edit, kitWith, LOCK, NEXT, read, reportOf } from './update-helpers.js';
import { all, inBlock, inSkill, MARKED, onKitLine, PATHS, type Prepare, WHY } from './update-merge-paths.js';

const LATER = {
  version: '1.2.0',
  catalog: kitWith({
    'modules/base/files/agents.md': (text) =>
      text
        .replace('## Principles', '## Principles for every change')
        .replace('Never duplicate it.', 'Never copy.'),
  }),
};

async function preparedProject(prepare: Prepare): Promise<string> {
  const dir = await initialisedProject();
  prepare(dir);
  return dir;
}

const linesOf = (text: string): string[] => text.split(/\r?\n/u);

function bytesUnder(dir: string): Map<string, string> {
  return new Map(filesUnder(dir).map((file) => [file, readFileSync(path.join(dir, file), 'latin1')]));
}

// Updates without the base copies, so that sidecars wait, and then puts the copies back.
// After that, only the waiting sidecar keeps the next update from a merge.
async function sidecarWithBases(dir: string): Promise<void> {
  const bases = path.join(dir, TEST_BRAND.stateDir, 'base');
  const copies = readdirSync(bases).map((name) => [name, readFileSync(path.join(bases, name))] as const);
  dropBases(dir);
  expect((await runUpdate(dir, ['--yes'], NEXT)).code).toBe(2);
  for (const [name, bytes] of copies) writeFileSync(path.join(bases, name), bytes);
}

describe('update where the user and the kit both changed something (ADR-0014)', () => {
  it.each(PATHS)('$name: $op, loses no line, and does nothing on a second run', async (row) => {
    const { file, prepare, args = [], kit = NEXT, op, holds, sidecars = [], conflicts = [] } = row;
    const dir = await preparedProject(prepare);
    const mine = read(dir, file);
    const waits = sidecars.length + conflicts.length > 0 ? 2 : 0;

    const first = await runUpdate(dir, ['--json', '--yes', ...args], kit);
    const report = reportOf(first.stdout);
    expect(first.code).toBe(waits);
    expect(changesIn(report)).toContain(op);
    expect(report).toMatchObject({ sidecars, conflicts, exitCode: waits });
    const text = read(dir, file);
    for (const part of holds) expect(text).toContain(part);
    if (mine.includes('\r\n')) expect(text).not.toMatch(/(?<!\r)\n/u);
    // The kit replaces only its own old line, where the user left it alone.
    const lost = linesOf(mine).filter((line) => !linesOf(text).includes(line));
    expect(lost.filter((line) => line !== '## Principles')).toEqual([]);
    const saved = path.join(dir, report.applied?.backup ?? '', exactHash(mine));
    expect(existsSync(saved), 'the text as it was is in the backup').toBe(text !== mine);

    const before = bytesUnder(dir);
    const again = await runUpdate(dir, ['--json', '--yes', ...args], kit);
    expect(again.code).toBe(waits);
    expect(changesIn(reportOf(again.stdout))).toEqual([]);
    expect(reportOf(again.stdout)).toMatchObject({ sidecars, conflicts });
    expect(bytesUnder(dir)).toEqual(before);
    expect((await runUpdate(dir, ['--check', ...args], kit)).code).toBe(waits);
  });

  it('records the kit version it merged as the base, with its base copy, so the next one merges from there', async () => {
    const dir = await preparedProject(inBlock);
    await runUpdate(dir, ['--yes'], NEXT);
    const lock = readLock(read(dir, LOCK), { name: 'acmekit', version: NEXT.version }, TEST_BRAND);
    if (lock.conflicted) throw new Error('the lock has conflict markers');
    const blobs = readdirSync(path.join(dir, TEST_BRAND.stateDir, 'base')).sort();
    expect(blobs).toEqual([...blobHashes(lock.lock)].sort());
    expect((await runUpdate(dir, ['--yes'], LATER)).code).toBe(0);
    const agents = read(dir, 'AGENTS.md');
    for (const part of ['Think hard before coding.', '## Principles for every change', 'Never copy.']) {
      expect(agents).toContain(part);
    }
  });

  it('counts a conflict as resolved once its markers are gone, so --check passes', async () => {
    const dir = await preparedProject(onKitLine);
    await runUpdate(dir, ['--yes'], NEXT);
    edit(dir, 'AGENTS.md', (text) => text.replace(MARKED, '## My principles for every change'));
    expect((await runUpdate(dir, ['--check'], NEXT)).code).toBe(0);
  });

  it('merges no block while its sidecar waits, and merges again once the sidecar is gone', async () => {
    const dir = await preparedProject(inBlock);
    await sidecarWithBases(dir);
    const waiting = reportOf((await runUpdate(dir, ['--json', '--dry-run'], LATER)).stdout);
    expect(changesIn(waiting)).toContain('sidecar AGENTS.md agent-rules');
    unlinkSync(path.join(dir, `AGENTS.md${TEST_BRAND.sidecarSuffix}`));
    const report = reportOf((await runUpdate(dir, ['--json', '--yes'], LATER)).stdout);
    expect(changesIn(report)).toContain('merge AGENTS.md agent-rules');
    expect(read(dir, 'AGENTS.md')).toContain('Never copy.');
  });
});

describe('update while the sidecar of a skill waits', () => {
  it('merges nothing into it, even with the base copy back in place', async () => {
    const dir = await preparedProject(inSkill);
    await sidecarWithBases(dir);
    const mine = read(dir, WHY);
    const later = {
      version: '1.2.0',
      catalog: kitWith({ 'modules/knowledge/files/skill-why.md': (text) => `${text}Another kit line.\n` }),
    };
    const report = reportOf((await runUpdate(dir, ['--json', '--yes'], later)).stdout);
    expect(changesIn(report)).toContain(`sidecar ${WHY}`);
    expect(read(dir, WHY)).toBe(mine);
  });
});

describe('update --conflict (ADR-0014)', () => {
  it("keeps the user's lines and writes the kit's to a .rej file, each at its line in the file", async () => {
    const dir = await preparedProject(onKitLine);
    const mine = read(dir, 'AGENTS.md');
    const result = await runUpdate(dir, ['--yes', '--conflict', 'rej'], NEXT);
    expect(result.code).toBe(2);
    expect(read(dir, 'AGENTS.md')).toBe(mine);
    const line = String(linesOf(mine).indexOf('## My principles') + 1);
    expect(read(dir, 'AGENTS.md.rej')).toBe(
      [
        '--- AGENTS.md',
        `+++ AGENTS.md (${BRAND.displayName}@1.1.0)`,
        `@@ -${line},1 +${line},1 @@ agent-rules`,
        '-## Principles',
        '+## Principles for every change',
        '',
      ].join('\n'),
    );
    expect(result.stdout).toContain(
      "  conflict  AGENTS.md: merged but for the lines you changed too; the kit's go to AGENTS.md.rej\n",
    );
    expect(result.stdout).toContain('\n  AGENTS.md.rej\n  Take the kit changes you want from each');
    unlinkSync(path.join(dir, 'AGENTS.md.rej'));
    expect((await runUpdate(dir, ['--check'], NEXT)).code).toBe(0);
  });

  it('never writes over a .rej file that is there, whoever wrote it, and offers a sidecar', async () => {
    const dir = await preparedProject(onKitLine);
    writeFiles(dir, { 'AGENTS.md.rej': 'left by patch\n' });
    const report = reportOf((await runUpdate(dir, ['--json', '--yes', '--conflict', 'rej'], NEXT)).stdout);
    expect(report).toMatchObject({ sidecars: [`AGENTS.md${TEST_BRAND.sidecarSuffix}`], conflicts: [] });
    expect(read(dir, 'AGENTS.md.rej')).toBe('left by patch\n');
  });

  it('refuses any other style, and writes nothing', async () => {
    const dir = await preparedProject(onKitLine);
    const before = projectText(dir);
    const result = await runUpdate(dir, ['--yes', '--conflict', 'ours'], NEXT);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('"ours": is no way to leave a conflict');
    expect(result.stderr).toContain('Try: pass markers or rej');
    expect(projectText(dir)).toBe(before);
  });
});

describe('what update says of a merge', () => {
  it('shows a merge and a conflict in the plan of --check and --dry-run, and writes nothing', async () => {
    const dir = await preparedProject(all(onKitLine, inSkill));
    const before = projectText(dir);
    const check = await runUpdate(dir, ['--check'], NEXT);
    expect(check.code).toBe(1);
    expect(check.stdout).toContain(`  modify    ${WHY} (merge)\n`);
    expect(check.stdout).toContain(
      '  conflict  AGENTS.md: merged, with a conflict marked in it for each place you changed too\n',
    );
    const dry = await runUpdate(dir, ['--dry-run'], NEXT);
    expect(dry.code).toBe(0);
    expect(dry.stdout).toContain('\n+<<<<<<< yours\n');
    expect(projectText(dir)).toBe(before);
  });

  it('says how to resolve a conflict, then on a later run that it still waits', async () => {
    const dir = await preparedProject(onKitLine);
    const dry = await runUpdate(dir, ['--dry-run', '--verbose'], NEXT);
    expect(dry.stdout).toContain(
      'AGENTS.md: the user and the kit changed the same lines in one place, marked there for the user to resolve\n',
    );
    const first = await runUpdate(dir, ['--yes'], NEXT);
    expect(first.stdout).toContain(
      '\nNext steps:\n  Resolve the lines you and the kit both changed, by hand or with /resolve in Claude Code:\n  AGENTS.md\n  Keep what you want of each conflict',
    );
    const again = await runUpdate(dir, ['--yes'], NEXT);
    expect(again.stdout).toContain('  waits     AGENTS.md: a conflict from before, to resolve\n');
    expect(again.stdout).toContain(
      '\nNothing to change, but 1 file holds a conflict for you to resolve, by hand or with /resolve in Claude Code:\n',
    );
  });

  it('says why it offers a sidecar where it cannot merge', async () => {
    const dir = await preparedProject(all(inBlock, dropBases));
    const { stdout } = await runUpdate(dir, ['--dry-run', '--verbose'], NEXT);
    expect(stdout).toContain('the user changed it, and the base copy a merge needs is missing or damaged');
  });
});
