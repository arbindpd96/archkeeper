import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { CONFIG, GUARD, installed, installRows, onlyFinding, SETTINGS } from './doctor-install-helpers.js';
import { runUninstall, runUpdate } from './init-helpers.js';
import { edit, read } from './update-helpers.js';

const BACKUPS = `${BRAND.stateDir}/local/backup`;
const KIT_BRAND = { brand: BRAND };
const OWN = { type: 'command', command: 'echo own-in-kit-group' };
const ENTRY = `${SETTINGS} hooks.PreToolUse ${GUARD}`;

interface Settings {
  hooks: { PreToolUse: { matcher?: string; hooks: Record<string, unknown>[] }[] };
}

type Group = Settings['hooks']['PreToolUse'][number];

function changeGuardGroup(dir: string, change: (group: Group) => void): void {
  edit(dir, SETTINGS, (text) => {
    const settings = JSON.parse(text) as Settings;
    const group = settings.hooks.PreToolUse.find(({ hooks }) =>
      JSON.stringify(hooks).includes('guard-bash.mjs'),
    );
    if (group === undefined) throw new Error('the settings lack guard-bash');
    change(group);
    return `${JSON.stringify(settings, null, 2)}\n`;
  });
}

async function withOwnHook(place: 'before' | 'after' = 'after'): Promise<string> {
  const dir = await installed();
  changeGuardGroup(dir, ({ hooks }) => (place === 'after' ? hooks.push(OWN) : hooks.unshift(OWN)));
  return dir;
}

describe("uninstall and an own hook in a kit hook's group", () => {
  it.each([
    ['before', ['--yes']],
    ['after', ['--yes']],
    ['before', ['--yes', '--force']],
    ['after', ['--yes', '--force']],
  ] as const)('leaves the hook that stands %s guard-bash, run with %j', async (place, args) => {
    const dir = await withOwnHook(place);
    const result = await runUninstall(dir, args, KIT_BRAND);
    expect(result.code).toBe(0);
    expect(JSON.parse(read(dir, SETTINGS))).toEqual({
      hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [OWN] }] },
    });
    expect(existsSync(path.join(dir, GUARD))).toBe(false);
  });

  it('keeps a changed kit entry beside it, and takes only that entry out with --force', async () => {
    const dir = await withOwnHook();
    changeGuardGroup(dir, (group) => Object.assign(group.hooks[0] ?? {}, { timeout: 99 }));
    const plan = await runUninstall(dir, ['--dry-run'], KIT_BRAND);
    expect(plan.stdout).toContain(`  kept      ${ENTRY}: the user changed it\n`);
    expect((await runUninstall(dir, ['--yes', '--force'], KIT_BRAND)).code).toBe(0);
    expect(JSON.parse(read(dir, SETTINGS))).toEqual({
      hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [OWN] }] },
    });
  });
});

describe('uninstall and the project config', () => {
  it.each([
    [[], `files in ${BRAND.stateDir}/; ${BACKUPS}/ keeps your config.json`],
    [['--verbose'], `  removes   ${CONFIG}; ${BACKUPS}/ keeps a copy`],
  ])('names it once and says where its backup is, with %j', async (more, row) => {
    const dir = await installed();
    edit(dir, CONFIG, (text) => {
      const options = { safety: { denyCommands: ['terraform destroy'] } };
      return JSON.stringify({ ...(JSON.parse(text) as object), options });
    });
    const { stdout } = await runUninstall(dir, ['--dry-run', ...more], KIT_BRAND);
    expect(stdout).toContain(`${row}\n`);
    expect(stdout.split('config.json')).toHaveLength(2);
    expect((await runUninstall(dir, ['--yes'], KIT_BRAND)).code).toBe(0);
    const [backup = ''] = readdirSync(path.join(dir, BACKUPS)).sort().slice(-1);
    expect(read(dir, `${BACKUPS}/${backup}/manifest.json`)).toContain(`"${CONFIG}"`);
  });
});

describe("the words for an own hook in guard-bash's group", () => {
  it('says that the guard runs and where the hook is better off, in update and doctor', async () => {
    const dir = await withOwnHook();
    const found = onlyFinding(dir, 'INS-10');
    expect(found).toMatchObject({ severity: 'info', file: SETTINGS });
    expect(found.problem).toBe(
      'this file holds a hook of yours in the same group as the safety guard guard-bash; the guard runs, but update leaves that group as it is.',
    );
    expect(found.fix).toBe('better move your hook into a group of its own.');
    const { stdout, stderr } = await runUpdate(dir, ['--check'], KIT_BRAND);
    expect(stdout + stderr).toContain('the guard runs');
    expect(stdout + stderr).not.toContain('may never run');
  });

  it('has nothing to say once the hook has a group of its own', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => {
      const settings = JSON.parse(text) as Settings;
      settings.hooks.PreToolUse.push({ matcher: 'Bash', hooks: [OWN] });
      return JSON.stringify(settings, null, 2);
    });
    expect(installRows(dir).filter((row) => row.startsWith('INS-10'))).toEqual([]);
  });

  it.each<[string, (group: Group) => void]>([
    ['the matcher', (group) => Object.assign(group, { matcher: 'Nothing' })],
    ['its arguments', ({ hooks }) => Object.assign(hooks[0] ?? {}, { command: 'true' })],
  ])('still says that the guard may never run where %s changed too', async (_name, change) => {
    const dir = await withOwnHook();
    changeGuardGroup(dir, change);
    const found = onlyFinding(dir, 'INS-10');
    expect(found.severity).toBe('warn');
    expect(found.problem).toContain('so it may never run');
  });
});
