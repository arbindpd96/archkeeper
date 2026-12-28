import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { git, writeFiles } from './helpers.js';
import { CONFIG, installed, installRows, onlyFinding, SETTINGS } from './doctor-install-helpers.js';
import { disarmGuardBash, edit } from './update-helpers.js';

describe('INS-10 and INS-14: protections', () => {
  it('names each gap once, with the words update uses', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => text.replace('      "Bash(rm -rf:*)",\n', ''));
    const found = onlyFinding(dir, 'INS-10');
    expect(found).toMatchObject({ severity: 'warn', file: SETTINGS });
    expect(found.problem).toBe(`${SETTINGS} lacks the safety deny rule Bash(rm -rf:*).`);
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
    },
  );

  it('reports guards that disableAllHooks turns off', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => text.replace('{\n', '{\n  "disableAllHooks": true,\n'));
    const rows = installRows(dir).filter((row) => row.startsWith('INS-10'));
    expect(rows).toHaveLength(2);
  });

  it('says that the config leaves the safety module out', async () => {
    const dir = await installed();
    edit(dir, CONFIG, (text) =>
      JSON.stringify({ ...(JSON.parse(text) as object), modules: { remove: ['safety'] } }),
    );
    expect(onlyFinding(dir, 'INS-10')).toMatchObject({ severity: 'info', file: CONFIG });
  });

  it('warns when git tracks the local state, and says when git gives no answer', async () => {
    const dir = await installed();
    const file = `${BRAND.stateDir}/local/active-feature`;
    writeFiles(dir, { [file]: 'x\n' });
    expect(installRows(dir)).toEqual([]);
    git(dir, 'add', '-f', file);
    expect(onlyFinding(dir, 'INS-14').severity).toBe('warn');
    writeFiles(dir, { '.git/index': 'broken' });
    expect(onlyFinding(dir, 'INS-14').severity).toBe('info');
  });
});
