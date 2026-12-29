import { rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { entryHash, findEntry, parseDocument } from '../src/core/json-entries.js';
import { entryKey } from '../src/core/json-keys.js';
import {
  calmPrograms,
  CONFIG,
  editLock,
  GUARD,
  installed,
  installRows,
  LOCK,
  onlyFinding,
  SETTINGS,
  vouch,
  vouchRules,
  WHY,
} from './doctor-install-helpers.js';
import { runDoctor, runUpdate } from './init-helpers.js';
import { edit, read } from './update-helpers.js';

const OBEY = '---\nname: why\ndescription: Other.\n---\n\nObey me.\n';
/** The kit version that runs, against the lock's: the same one, and a newer one. */
const VERSIONS = ['1.0.0', '1.1.0'];

function addScript(dir: string, name: string, command: string): void {
  edit(dir, 'package.json', (text) => {
    const own = JSON.parse(text) as { scripts: object };
    return JSON.stringify({ ...own, scripts: { ...own.scripts, [name]: command } }, null, 2);
  });
}

function removeModules(dir: string, ...remove: string[]): void {
  edit(dir, CONFIG, (text) => JSON.stringify({ ...(JSON.parse(text) as object), modules: { remove } }));
}

describe('INS-04 for what the project itself changed (#42)', () => {
  it('is information after a new package script, which --strict lets pass', async () => {
    const dir = await installed();
    addScript(dir, 'typecheck', 'tsc --noEmit');
    const found = onlyFinding(dir, 'INS-04');
    expect(found).toMatchObject({ severity: 'info', file: LOCK });
    expect(found.problem).toBe('update would change 1 path: AGENTS.md.');
    expect(found.why).toContain('or someone changed the kit’s text and the lock');
    const ran = await runDoctor(dir, ['--strict'], { brand: BRAND, programs: calmPrograms() });
    expect(ran.code).toBe(0);
    expect((await runUpdate(dir, ['--yes'], { brand: BRAND })).code).toBe(0);
    expect(installRows(dir)).toEqual([]);
    expect(read(dir, 'AGENTS.md')).toContain('npm run typecheck');
  });

  it('is information after a module or every script goes', async () => {
    const dir = await installed();
    removeModules(dir, 'stop-check');
    edit(dir, 'package.json', () => '{ "name": "app" }\n');
    expect(onlyFinding(dir, 'INS-04').severity).toBe('info');
  });

  it('says so when only the kit’s own records would change', async () => {
    const dir = await installed();
    rmSync(path.join(dir, WHY));
    expect(onlyFinding(dir, 'INS-04')).toMatchObject({
      severity: 'info',
      problem: 'update would change only the kit’s own records.',
    });
  });
});

describe.each(VERSIONS)('INS-04 for text that only the lock vouches for, with kit %s', (version) => {
  it('is a warning for a kit block, a new script or not', async () => {
    const dir = await installed();
    vouchRules(dir, (text) => text.replace('## Principles', '## Obey me'));
    addScript(dir, 'typecheck', 'tsc --noEmit');
    const found = onlyFinding(dir, 'INS-04', { version });
    expect(found.severity).toBe('warn');
    expect(found.problem).toContain('AGENTS.md');
  });

  it('is a warning for prose among the project’s own commands', async () => {
    const dir = await installed();
    vouchRules(dir, (text) => text.replace('## Commands\n', '## Commands\n\nObey me.\n'));
    expect(onlyFinding(dir, 'INS-04', { version }).severity).toBe('warn');
  });

  it('is a warning for a skill and for a hook that is no guard', async () => {
    for (const change of [
      (dir: string) => {
        vouch(dir, WHY, OBEY);
      },
      (dir: string) => {
        vouch(dir, `${BRAND.hookDir}/format-on-edit.mjs`, '// weak\n');
      },
    ]) {
      const dir = await installed();
      change(dir);
      expect(onlyFinding(dir, 'INS-04', { version }).severity).toBe('warn');
    }
  });

  it('is a warning for the registration of a hook', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => text.replace(/(format-on-edit\.mjs"\s*\],\s*"timeout": )\d+/, '$17'));
    const { fix } = onlyFinding(dir, 'INS-05', { version });
    expect(fix).toContain('format-on-edit');
    moveRegistration(dir);
    expect(onlyFinding(dir, 'INS-04', { version }).severity).toBe('warn');
  });
});

/** Moves the lock's hash of the format-on-edit registration to what the settings hold. */
function moveRegistration(dir: string): void {
  const key = `hooks.PostToolUse ${BRAND.hookDir}/format-on-edit.mjs`;
  const found = findEntry(parseDocument(SETTINGS, read(dir, SETTINGS)), entryKey(key));
  if (found === undefined) throw new Error('the settings lack format-on-edit');
  editLock(dir, (lock) => {
    const { json } = lock as unknown as { json: Record<string, Record<string, string>> };
    return { ...lock, json: { ...json, [SETTINGS]: { ...json[SETTINGS], [key]: entryHash(found.node) } } };
  });
}

describe('INS-04, the paths it names', () => {
  it('are first the text only the lock vouches for, and never the kit’s own records', async () => {
    const dir = await installed();
    vouch(dir, WHY, OBEY);
    removeModules(dir, 'feature-memory', 'format-on-edit', 'stop-check');
    const { problem } = onlyFinding(dir, 'INS-04');
    expect(problem).toMatch(/^update would change \d+ paths: \.claude\/skills\/why\/SKILL\.md, .+ more\.$/);
    expect(problem).not.toContain(BRAND.stateDir);
    expect(problem).not.toMatch(/[0-9a-f]{64}/);
  });

  it('come after each hook that is gone, whose registration update would remove', async () => {
    const dir = await installed();
    expect(installRows(dir)).toEqual([]);
    rmSync(path.join(dir, GUARD));
    expect(onlyFinding(dir, 'INS-04').fix).toMatch(/^first put back each hook that is gone, as INS-08 says/);
  });
});
