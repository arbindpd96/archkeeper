import { describe, expect, it } from 'vitest';
import { fixtureCopy, writeFiles } from './helpers.js';
import { runInit, runUninstall, runUpdate } from './init-helpers.js';
import { NEXT, read } from './update-helpers.js';
import { inSkill, MARKED, onKitLine, WHY } from './update-merge-paths.js';

async function merged(args: readonly string[]): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  await runInit(dir, ['--yes']);
  onKitLine(dir);
  inSkill(dir);
  expect((await runUpdate(dir, ['--yes', ...args], NEXT)).code).toBe(2);
  return dir;
}

describe('uninstall after an update merged (#41, ADR-0014)', () => {
  it('keeps a merged file, a conflict and each .rej file of the kit, and says why', async () => {
    const dir = await merged(['--conflict', 'rej']);
    const [skill, reject] = [read(dir, WHY), read(dir, 'AGENTS.md.rej')];
    writeFiles(dir, { 'CLAUDE.md.rej': 'left by patch\n' });
    const result = await runUninstall(dir, ['--yes'], NEXT);
    expect(result.code).toBe(2);
    expect(result.stdout).toContain(`  kept      ${WHY}: the user changed it\n`);
    expect(result.stdout).toContain(
      '  kept      AGENTS.md.rej: kit changes an update could not merge into your edits; delete it once',
    );
    expect(result.stdout).not.toContain('CLAUDE.md.rej');
    expect([read(dir, WHY), read(dir, 'AGENTS.md.rej')]).toEqual([skill, reject]);
    expect(read(dir, 'AGENTS.md')).toContain('## My principles');
  });

  it('keeps a block that holds a conflict, with both sides', async () => {
    const dir = await merged([]);
    const result = await runUninstall(dir, ['--yes'], NEXT);
    expect(result.stdout).toContain('  kept      AGENTS.md agent-rules: the user changed it\n');
    expect(read(dir, 'AGENTS.md')).toContain(MARKED);
  });
});
