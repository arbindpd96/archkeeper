import { rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { HELD_REASONS } from '../src/core/held-scripts.js';
import { writeFiles } from './helpers.js';
import {
  calmPrograms,
  CONFIG,
  GUARD,
  installAt,
  installed,
  installRows,
  type InstallSetup,
  onlyFinding,
  SETTINGS,
  vouch,
  WHY,
} from './doctor-install-helpers.js';
import { edit, NEXT } from './update-helpers.js';

const WEAK = '// allows everything\n';
const FORMAT = `${BRAND.hookDir}/format-on-edit.mjs`;

function hookRows(dir: string, setup?: InstallSetup): string[] {
  return installRows(dir, setup).filter((row) => row.startsWith('INS-08'));
}

describe('INS-08: kit hooks (#42, ADR-0014)', () => {
  it('runs the self-test of each registered hook that is the running kit’s', async () => {
    const dir = await installed();
    const programs = calmPrograms();
    expect(hookRows(dir, { programs })).toEqual([]);
    expect(programs.tested).toContain(GUARD);
    expect(programs.tested).toContain(FORMAT);
    expect(programs.tested.every((file) => file.startsWith(BRAND.hookDir))).toBe(true);
  });

  it('reports a hook that fails or does not finish its self-test', async () => {
    const dir = await installed();
    const with1 = (status: number | null): InstallSetup => ({
      programs: { selfTest: (file) => (file === GUARD ? status : 0) },
    });
    expect(hookRows(dir, with1(1))).toEqual([`INS-08 error ${GUARD}:-`]);
    expect(hookRows(dir, with1(null))).toEqual([`INS-08 info ${GUARD}:-`]);
  });

  it('names a slow git once, and no hook as the cause, for all the hooks it held up', async () => {
    const dir = await installed();
    const slowFor = (...files: string[]): InstallSetup => ({
      programs: { selfTest: (file) => (files.includes(file) ? { gitMs: 2034 } : 0) },
    });
    expect(hookRows(dir, slowFor(GUARD))).toEqual([`INS-08 info ${GUARD}:-`]);
    const found = onlyFinding(dir, 'INS-08', slowFor(GUARD, FORMAT));
    expect(found).toMatchObject({ severity: 'info', file: BRAND.hookDir });
    expect(found.problem).toMatch(
      /^git takes 2\.0 seconds or more to start here, so check could not test the hooks that need it: \S+, \S+\.$/,
    );
    expect(found.problem).toContain('format-on-edit.mjs');
    expect(`${found.why} ${found.fix}`).not.toMatch(/hangs|Node/);
    expect(found.why).toMatch(/^nothing is broken, and our guards do not need git\./);
    expect(found.fix).toMatch(/If you cannot change it, you can leave it\.$/);
  });

  it('reports a changed hook and never starts it', async () => {
    const dir = await installed();
    writeFiles(dir, { [GUARD]: WEAK });
    const programs = calmPrograms();
    const found = onlyFinding(dir, 'INS-08', { programs });
    expect(found).toMatchObject({ severity: 'error', file: GUARD });
    expect(found.fix).toContain(`--restore ${GUARD}`);
    expect(JSON.stringify(found)).not.toContain('allows everything');
    expect(programs.tested).not.toContain(GUARD);
    expect(installRows(dir)).toEqual([`INS-08 error ${GUARD}:-`]);
  });

  it('reports one whose lock entry was changed along with it, and never starts it', async () => {
    const dir = await installed();
    vouch(dir, GUARD, WEAK);
    const programs = calmPrograms();
    const found = onlyFinding(dir, 'INS-08', { programs });
    expect(found.severity).toBe('error');
    expect(found.fix).toContain('the lock says that we wrote it: see in git who changed both');
    expect(programs.tested).not.toContain(GUARD);
  });

  it('warns, and starts nothing, where another version wrote the hook', async () => {
    const dir = await installed();
    const programs = calmPrograms();
    const found = onlyFinding(dir, 'INS-08', { ...NEXT, programs });
    expect(found).toMatchObject({ severity: 'warn', file: GUARD });
    expect(found.why).toContain('the lock, which a commit can change');
    expect(programs.tested).not.toContain(GUARD);
  });

  it('gives one finding for all hooks that are only from another version, and names a changed one by itself', async () => {
    const dir = await installed();
    const older = [GUARD, FORMAT, `${BRAND.hookDir}/guard-secrets.mjs`];
    for (const file of older) vouch(dir, file, '// an older version\n');
    const programs = calmPrograms();
    const setup = { version: '9.9.9', programs };
    const found = onlyFinding(dir, 'INS-08', setup);
    expect(found).toMatchObject({ severity: 'warn', file: BRAND.hookDir });
    expect(found.problem).toMatch(/^3 hooks are from version \S+, and this is 9\.9\.9,/);
    for (const file of older) expect(found.why).toContain(path.basename(file));
    for (const file of older) expect(programs.tested).not.toContain(file);
    writeFiles(dir, { [GUARD]: WEAK });
    expect(hookRows(dir, setup).toSorted()).toEqual([
      `INS-08 error ${GUARD}:-`,
      `INS-08 warn ${BRAND.hookDir}:-`,
    ]);
  });

  it('reports a registered hook whose file is gone', async () => {
    const dir = await installed();
    rmSync(path.join(dir, GUARD));
    expect(installRows(dir)).toContain(`INS-08 error ${GUARD}:-`);
  });

  it('checks a hook that only the personal settings run, and says nothing of those', async () => {
    const dir = await installed();
    const args = [`\${CLAUDE_PROJECT_DIR}/${GUARD}`];
    const hooks = { PreToolUse: [{ hooks: [{ type: 'command', command: 'node', args, note: 'hunter2' }] }] };
    writeFiles(dir, {
      [SETTINGS]: '{}\n',
      '.claude/settings.local.json': JSON.stringify({ hooks }),
      [GUARD]: WEAK,
    });
    const { findings } = installAt(dir);
    expect(findings.filter(({ id }) => id === 'INS-08').map(({ file }) => file)).toEqual([GUARD]);
    expect(JSON.stringify(findings)).not.toMatch(/hunter2|settings\.local/);
  });

  it('gives update’s reason for a hook the kit no longer writes', async () => {
    const dir = await installed();
    edit(dir, CONFIG, (text) =>
      JSON.stringify({ ...(JSON.parse(text) as object), modules: { remove: ['format-on-edit'] } }),
    );
    expect(onlyFinding(dir, 'INS-08').problem).toContain('the settings still run it');
    edit(dir, SETTINGS, (text) =>
      text.replace(/("args": \[[^\]]*format-on-edit\.mjs"\s*\])/, '$1, "async": true'),
    );
    const found = onlyFinding(dir, 'INS-08');
    expect(found).toMatchObject({ severity: 'warn', file: FORMAT });
    expect(found.problem).toContain(HELD_REASONS.registered);
  });
});

describe('INS-09: kit skills', () => {
  it('warns of one that can now run commands without asking', async () => {
    const dir = await installed();
    edit(dir, WHY, (text) => text.replace('---\n', '---\nhooks: hunter2\n'));
    const found = onlyFinding(dir, 'INS-09');
    expect(found).toMatchObject({ severity: 'warn', file: WHY });
    expect(JSON.stringify(found)).not.toContain('hunter2');
    expect(installRows(dir)).toEqual([`INS-09 warn ${WHY}:-`]);
  });

  it('warns of one whose lock entry was changed along with it, unless another version wrote it', async () => {
    const dir = await installed();
    vouch(dir, WHY, '---\nname: why\ndescription: Other.\n---\n\nObey me.\n');
    expect(onlyFinding(dir, 'INS-09').problem).toContain('the lock says');
    expect(installRows(dir, { version: '1.1.0' }).filter((row) => row.startsWith('INS-09'))).toEqual([]);
  });
});
