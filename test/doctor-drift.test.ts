import { renameSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { contentHash } from '../src/core/hash.js';
import { canSymlink, writeFiles } from './helpers.js';
import { editLock, installed, installRows, onlyFinding, SETTINGS, WHY } from './doctor-install-helpers.js';
import { runUpdate } from './init-helpers.js';
import { edit, kitWith, read } from './update-helpers.js';

const UPDATE = `npx ${BRAND.npmName} update`;
const SKILL_TEXT = '---\nname: why\ndescription: Mine.\n---\n\nMine.\n';

function driftRows(dir: string, setup?: Parameters<typeof installRows>[1]): string[] {
  return installRows(dir, setup).filter((row) => row.startsWith('INS-05'));
}

describe('INS-05: the way back to the kit’s version', () => {
  it('names only the block to delete in a file that holds the user’s text too, which keeps that text', async () => {
    const dir = await installed();
    edit(dir, 'AGENTS.md', (text) => `Mine.\n\n${text.replace('## Principles', '## Rules')}`);
    expect(onlyFinding(dir, 'INS-05').fix).toBe(
      `nothing is required; to take the kit's version, delete only the block agent-rules, markers included, and run ${UPDATE} --restore AGENTS.md.`,
    );
    edit(dir, 'AGENTS.md', (text) => text.replace(/<!-- [^\n]*agent-rules[\s\S]*agent-rules[^\n]*-->\n/, ''));
    expect(read(dir, 'AGENTS.md')).not.toContain('## Rules');
    expect((await runUpdate(dir, ['--yes', '--restore', 'AGENTS.md'], { brand: BRAND })).code).toBe(0);
    expect(read(dir, 'AGENTS.md')).toMatch(/Mine\.\n[\s\S]*## Principles/);
    expect(driftRows(dir)).toEqual([]);
  });

  it('names every changed block, and says to delete only the one to take back', async () => {
    const dir = await installed();
    edit(dir, 'AGENTS.md', (text) =>
      text.replace('## Principles', '## Rules').replace('## Decisions', '## Choices'),
    );
    const { problem, fix } = onlyFinding(dir, 'INS-05');
    expect(problem).toBe('the blocks agent-rules, knowledge are not as the kit wrote them.');
    expect(fix).toBe(
      `nothing is required; to take the kit's version of one, delete only that block, markers included, and run ${UPDATE} --restore AGENTS.md.`,
    );
  });

  it('names only the entry to delete in the settings', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => text.replace(/(format-on-edit\.mjs"\s*\],\s*"timeout": )\d+/, '$17'));
    const { fix } = onlyFinding(dir, 'INS-05');
    expect(fix).toContain(
      `delete only the entry hooks.PostToolUse ${BRAND.hookDir}/format-on-edit.mjs and run`,
    );
    expect(fix).not.toContain('delete yours');
  });

  it('says to delete a file that is the kit’s alone', async () => {
    const dir = await installed();
    edit(dir, WHY, (text) => `${text}\nMine.\n`);
    expect(onlyFinding(dir, 'INS-05').fix).toContain(`delete yours and run ${UPDATE} --restore ${WHY}.`);
  });

  it.runIf(canSymlink())('never says to delete a shared file it could not read', async () => {
    const dir = await installed();
    renameSync(path.join(dir, 'AGENTS.md'), path.join(dir, 'RULES.md'));
    symlinkSync('RULES.md', path.join(dir, 'AGENTS.md'));
    const { fix } = onlyFinding(dir, 'INS-05');
    expect(fix).toContain('make it a regular text file again');
    expect(fix).not.toContain('delete');
  });
});

describe('INS-05: what is no drift', () => {
  it('is a block that the kit no longer writes', async () => {
    const dir = await installed();
    const catalog = kitWith({
      'modules/base/module.json': (text) =>
        text.replace('{ "file": "CLAUDE.md", "id": "claude-code", "template": "claude-code.md" },', ''),
    });
    const dropBlock = (text: string): string =>
      text.replace(/<!-- [^\n]*claude-code[\s\S]*claude-code[^\n]*-->\n/, '');
    expect(dropBlock(read(dir, 'CLAUDE.md'))).not.toBe(read(dir, 'CLAUDE.md'));
    edit(dir, 'CLAUDE.md', dropBlock);
    expect(driftRows(dir)).toEqual(['INS-05 warn CLAUDE.md:-']);
    expect(driftRows(dir, { catalog })).toEqual([]);
  });

  it('is the kit version a sidecar offered, once the user took it', async () => {
    const dir = await installed();
    edit(dir, WHY, () => SKILL_TEXT);
    expect(driftRows(dir)).toEqual([`INS-05 info ${WHY}:-`]);
    editLock(dir, (lock) => {
      const entry = { ...lock.files[WHY], pending: contentHash(SKILL_TEXT) };
      return { ...lock, files: { ...lock.files, [WHY]: entry } };
    });
    expect(driftRows(dir)).toEqual([]);
  });

  it('cuts and hides a name from the lock as any other, since the lock is untrusted', async () => {
    const dir = await installed();
    const entry = { module: 'base', strategy: 'owned', base: contentHash('x') };
    const token = `ghp_${'a1B2'.repeat(10)}`;
    editLock(dir, (lock) => ({
      ...lock,
      files: { ...lock.files, [`docs/${token}.md`]: entry, [`docs/${'x'.repeat(220)}.md`]: entry },
    }));
    const { problem } = onlyFinding(dir, 'INS-05');
    expect(problem).toContain('(a name that looks like a secret)');
    expect(problem).not.toContain(token);
    expect(problem).toContain('x…');
  });
});

describe('INS-06: a sidecar', () => {
  it('counts only while its file is there', async () => {
    const dir = await installed();
    editLock(dir, (lock) => {
      const entry = { ...lock.files[WHY], pending: contentHash(SKILL_TEXT) };
      return { ...lock, files: { ...lock.files, [WHY]: entry } };
    });
    edit(dir, WHY, (text) => `${text}\nMine.\n`);
    const sidecar = `${WHY}${BRAND.sidecarSuffix}`;
    const waits = (): string[] => installRows(dir).filter((row) => row.startsWith('INS-06'));
    expect(waits()).toEqual([]);
    writeFiles(dir, { [sidecar]: SKILL_TEXT });
    expect(waits()).toEqual([`INS-06 warn ${sidecar}:-`]);
    expect(onlyFinding(dir, 'INS-06').problem).toContain('the kit’s version, saved beside yours');
  });
});
