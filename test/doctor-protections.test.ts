import { rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { contentHash } from '../src/core/hash.js';
import { canSymlink, git, realTemp, writeFiles } from './helpers.js';
import {
  CONFIG,
  editLock,
  GUARD,
  installed,
  installRows,
  onlyFinding,
  SETTINGS,
} from './doctor-install-helpers.js';
import { runModules, runUpdate } from './init-helpers.js';
import { disarmGuardBash, edit } from './update-helpers.js';

describe('INS-10 and INS-14: protections', () => {
  it('names each gap once, with the words update uses', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => text.replace('      "Bash(rm -rf:*)",\n', ''));
    const found = onlyFinding(dir, 'INS-10');
    expect(found).toMatchObject({ severity: 'warn', file: SETTINGS });
    expect(found.problem).toBe('this file lacks the safety deny rule Bash(rm -rf:*).');
    expect(found.fix).toBe(
      `run npx ${BRAND.npmName} update --restore ${SETTINGS} to put it back, or name it in options.safety.optOut in ${CONFIG} to leave it out on purpose.`,
    );
    expect(installRows(dir).filter((row) => row.startsWith('INS-05'))).toEqual([]);
  });

  const evaluated = (text: string): string =>
    text.replace(/("args": \[)(\s*"[^"]*guard-bash)/, '$1"-e","0",$2');

  it.each([
    ['matches nothing', '1.0.0', undefined],
    ['matches nothing', '1.1.0', undefined],
    ['is an argument of node -e', '1.0.0', evaluated],
  ])(
    'reports a guard that %s although the lock vouches for it, run by kit %s',
    async (_name, version, change) => {
      const dir = await installed();
      disarmGuardBash(dir, BRAND, change);
      const found = onlyFinding(dir, 'INS-10', { version });
      expect(found).toMatchObject({ severity: 'warn', file: SETTINGS });
      expect(found.problem).toContain('the safety guard guard-bash as only the lock says');
      expect(found.fix).toContain('see in git who changed it and the lock');
      expect(found.fix).toContain(`run npx ${BRAND.npmName} update`);
    },
  );

  it('cuts the version the lock gives for a hook another version wrote', async () => {
    const dir = await installed();
    writeFiles(dir, { [GUARD]: '// weak\n' });
    editLock(dir, ({ files, ...lock }) => ({
      ...lock,
      kit: { name: BRAND.npmName, version: `0.1.0-${'a'.repeat(5_000)}` },
      files: { ...files, [GUARD]: { ...files[GUARD], base: contentHash('// weak\n') } },
    }));
    expect(onlyFinding(dir, 'INS-08').why.length).toBeLessThan(400);
  });

  it('warns, for this machine only, of personal settings that turn every hook off', async () => {
    const dir = await installed();
    const local = '.claude/settings.local.json';
    writeFiles(dir, { [local]: '{ "disableAllHooks": true }\n' });
    expect(onlyFinding(dir, 'INS-08')).toMatchObject({ severity: 'warn', file: local, local: true });
    writeFiles(dir, { [local]: '{ "disableAllHooks": false }\n' });
    expect(installRows(dir)).toEqual([]);
  });

  it.runIf(canSymlink())('checks each hook that is there when no one can say which ones run', async () => {
    const dir = await installed();
    rmSync(path.join(dir, SETTINGS));
    symlinkSync(path.join(realTemp({ 's.json': '{}\n' }), 's.json'), path.join(dir, SETTINGS));
    writeFiles(dir, { [GUARD]: '// weak\n' });
    rmSync(path.join(dir, BRAND.hookDir, 'format-on-edit.mjs'));
    const rows = installRows(dir);
    expect(rows.filter((row) => row.startsWith('INS-08'))).toEqual([`INS-08 error ${GUARD}:-`]);
    expect(rows).toContain(`INS-05 warn ${BRAND.hookDir}/format-on-edit.mjs:-`);
  });

  it('reports guards that disableAllHooks turns off', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => text.replace('{\n', '{\n  "disableAllHooks": true,\n'));
    const rows = installRows(dir).filter((row) => row.startsWith('INS-10'));
    expect(rows).toHaveLength(2);
  });

  it('says that the guards and the deny rules are off by the config, with a command that turns them on', async () => {
    const dir = await installed();
    edit(dir, CONFIG, (text) =>
      JSON.stringify({ ...(JSON.parse(text) as object), modules: { remove: ['safety'] } }),
    );
    expect(onlyFinding(dir, 'INS-10')).toMatchObject({
      severity: 'info',
      file: CONFIG,
      problem: 'the guards and the deny rules are off in this project, as its config says.',
      fix: `if you want them, run npx ${BRAND.npmName} parts on safety.`,
    });
    expect((await runModules(dir, ['on', 'safety', '--yes'], { brand: BRAND })).code).toBe(0);
    expect(installRows(dir).filter((row) => row.startsWith('INS-10'))).toEqual([]);
  });

  it('names what optOut leaves out, which update stays silent about', async () => {
    const dir = await installed();
    edit(dir, CONFIG, (text) => {
      const options = { safety: { optOut: ['guard-bash', 'Bash(rm -rf:*)', 'no-such-rule'] } };
      return JSON.stringify({ ...(JSON.parse(text) as object), options });
    });
    expect((await runUpdate(dir, ['--yes'], { brand: BRAND })).code).toBe(0);
    const found = onlyFinding(dir, 'INS-10');
    expect(found).toMatchObject({ severity: 'info', file: CONFIG });
    expect(found.problem).toBe('options.safety.optOut leaves out guard-bash, Bash(rm -rf:*).');
  });

  it('warns when git tracks the local state, and says when git gives no answer', async () => {
    const dir = await installed();
    const file = `${BRAND.stateDir}/local/active-feature`;
    writeFiles(dir, { [file]: 'x\n' });
    expect(installRows(dir)).toEqual([]);
    git(dir, 'add', '-f', file);
    const found = onlyFinding(dir, 'INS-14');
    expect(found.severity).toBe('warn');
    expect(found.fix).toContain('a teammate who pulls that loses their copy, so tell them to save it first.');
    writeFiles(dir, { '.git/index': 'broken' });
    expect(onlyFinding(dir, 'INS-14').severity).toBe('info');
  });
});
