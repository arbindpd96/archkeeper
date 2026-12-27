import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Brand, slugNames } from '../src/core/brand.js';
import { canSymlink, fixtureCopy, tempDir, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { runInit, runUninstall, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { configure, NEXT, read, SETTINGS } from './update-helpers.js';

const WHY = '.claude/skills/why/SKILL.md';
const SIDECAR = TEST_BRAND.sidecarSuffix;

function exists(dir: string, file: string): boolean {
  return existsSync(path.join(dir, file));
}

// Moves a project file out of the project and links it back from where it was.
function linkedOut(dir: string, file: string): string {
  const outside = path.join(tempDir(), path.basename(file));
  renameSync(path.join(dir, file), outside);
  symlinkSync(outside, path.join(dir, file));
  return outside;
}

describe.runIf(canSymlink())('uninstall through links fails closed (#41, ADR-0014)', () => {
  it('removes the sidecar init wrote beside a CLAUDE.md linked to AGENTS.md, and lists the link', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { 'AGENTS.md': 'Shared rules.\n' });
    symlinkSync('AGENTS.md', path.join(dir, 'CLAUDE.md'));
    expect((await runInit(dir, ['--yes'])).code).toBe(2);
    expect(exists(dir, `CLAUDE.md${SIDECAR}`)).toBe(true);
    const result = await runUninstall(dir, ['--yes']);
    expect(exists(dir, `CLAUDE.md${SIDECAR}`)).toBe(false);
    expect(read(dir, 'AGENTS.md')).toBe('Shared rules.\n');
    expect(lstatSync(path.join(dir, 'CLAUDE.md')).isSymbolicLink()).toBe(true);
    expect(result.stdout).toContain(
      '  kept      CLAUDE.md claude-code: it is a symlink, which the kit never writes through or deletes\n',
    );
    expect(result.code).toBe(2);
  });

  it('keeps and lists the sidecar beside a symlinked settings.json, and every bundle a registration there may run', async () => {
    const { dir } = fixtureCopy('ts-app');
    const shared = path.join(tempDir(), 'settings.json');
    writeFileSync(shared, '{ "env": { "TEAM": "1" } }\n');
    mkdirSync(path.join(dir, '.claude'));
    symlinkSync(shared, path.join(dir, SETTINGS));
    expect((await runInit(dir, ['--yes'])).code).toBe(2);
    const sidecar = read(dir, `${SETTINGS}${SIDECAR}`);
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(2);
    expect(read(dir, `${SETTINGS}${SIDECAR}`)).toBe(sidecar);
    expect(readFileSync(shared, 'utf8')).toBe('{ "env": { "TEAM": "1" } }\n');
    expect(exists(dir, `${TEST_BRAND.hookDir}/guard-bash.mjs`)).toBe(true);
    expect(result.stdout).toContain(
      `  kept      ${SETTINGS}${SIDECAR}: edited, or not the version the lock records`,
    );
    expect(result.stdout).toContain(
      `  kept      ${TEST_BRAND.hookDir}/guard-bash.mjs: ${SETTINGS} is not a file the kit reads, so a registration there may still run it\n`,
    );
  });

  it('update keeps the bundle of a left-out module while a symlinked settings.json may still run it', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    const bundle = `${TEST_BRAND.hookDir}/format-on-edit.mjs`;
    const before = read(dir, bundle);
    const shared = linkedOut(dir, SETTINGS);
    configure(dir, { modules: { remove: ['format-on-edit'] } });
    const result = await runUpdate(dir, ['--yes']);
    expect(result.stderr).not.toContain('Error');
    expect(read(dir, bundle)).toBe(before);
    expect(readFileSync(shared, 'utf8')).toContain('format-on-edit.mjs');
    expect(result.stdout).toContain(
      `  kept      ${bundle}: the kit no longer writes it, but ${SETTINGS} is not a file the kit reads, so a registration there may still run it; kept\n`,
    );
  });

  it('says the stop check still runs while a symlinked settings.json keeps its hook, and how to turn it off', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--preset', 'full', '--stop-check'])).code).toBe(0);
    linkedOut(dir, SETTINGS);
    configure(dir, { modules: { remove: ['stop-check'] } });
    const result = await runUpdate(dir, ['--yes']);
    expect(exists(dir, `${TEST_BRAND.hookDir}/stop-check.mjs`)).toBe(true);
    expect(result.stdout).toContain(
      `The stop check still runs "npm run test" before Claude stops: update keeps its hook while ${SETTINGS} is not a file the kit reads, since a registration there may still run it; to turn it off now, set checks.stop under options.stop-check in ${TEST_BRAND.stateDir}/config.json to [].`,
    );
    expect(result.stdout).not.toContain('or delete that registration');
  });

  it("keeps and lists a kit skill that is now a link, and leaves the link's target as it is", async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    const outside = linkedOut(dir, WHY);
    const before = readFileSync(outside, 'utf8');
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(2);
    expect(lstatSync(path.join(dir, WHY)).isSymbolicLink()).toBe(true);
    expect(readFileSync(outside, 'utf8')).toBe(before);
    expect(result.stdout).toContain(
      `  kept      ${WHY}: it is a symlink, which the kit never writes through or deletes\n`,
    );
  });

  it('refuses a kit skill folder linked outside the project, and writes nothing', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    const outside = linkedOut(dir, path.dirname(WHY));
    const before = projectText(dir);
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('symlink');
    expect(projectText(dir)).toBe(before);
    expect(existsSync(path.join(outside, 'SKILL.md'))).toBe(true);
  });
});

/** The test brand under its earlier name, as test/update-legacy.test.ts sets it up. */
const OLDKIT: Brand = Object.freeze({
  ...TEST_BRAND,
  ...slugNames('oldkit'),
  npmName: 'oldkit',
  legacySlugs: Object.freeze([]),
});

describe.runIf(canSymlink())(
  'update of a legacy install with a kit bundle that is a link (#40, ADR-0012)',
  () => {
    it('leaves the link in the earlier hook folder, lists it, and finishes the move of everything else', async () => {
      const { dir } = fixtureCopy('ts-app');
      expect((await runInit(dir, ['--yes'], { brand: OLDKIT })).code).toBe(0);
      const bundle = `${OLDKIT.hookDir}/guard-secrets.mjs`;
      const outside = linkedOut(dir, bundle);
      const result = await runUpdate(dir, ['--yes'], { ...NEXT, version: '1.2.0' });
      expect(result.stderr).not.toContain('changed after the plan was made');
      expect(result.stdout).toContain(
        `  left      ${bundle}: a symlink or other file the kit never moves, so it stays where it is\n`,
      );
      expect(lstatSync(path.join(dir, bundle)).isSymbolicLink()).toBe(true);
      expect(existsSync(outside)).toBe(true);
      expect(exists(dir, `${TEST_BRAND.stateDir}/lock.json`)).toBe(true);
      expect(exists(dir, `${OLDKIT.stateDir}/lock.json`)).toBe(false);
    });
  },
);
