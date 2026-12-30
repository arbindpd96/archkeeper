import { readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { backupsFolder } from '../src/cli/backup.js';
import { BRAND } from '../src/core/brand.js';
import { parseConfig } from '../src/core/config.js';
import { exactHash } from '../src/core/hash.js';
import { readLock, serializeLock } from '../src/core/lock.js';
import { calmPrograms, CONFIG, installed, LOCK, onlyFinding, treeOf } from './doctor-install-helpers.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { type InitRan, runDoctor, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { filesUnder } from './install-helpers.js';
import { WRITTEN } from './migrate-helpers.js';
import { edit, read } from './update-helpers.js';

// No format has changed since 0.1.0, so the kit under test is a later one, whose config and lock are at version 3.
vi.mock('../src/core/migrate/steps.js', async () => {
  const { renamedKey } = await import('./migrate-helpers.js');
  const { editDocument } = await import('../src/core/json-entries.js');
  const withCompose = (text: string): string =>
    text.includes('"compose"')
      ? text
      : editDocument(text, ['compose'], { superpowers: false, specKit: false });
  return {
    CONFIG_STEPS: [renamedKey('profile', 'preset'), withCompose],
    LOCK_STEPS: [renamedKey('deleted', 'removed'), (text: string) => text],
  };
});

const KIT = { name: BRAND.npmName, version: '99.0.0' };
const SETUP = { brand: BRAND };

const asVersion = (text: string, version: number): string =>
  text.replace(/("(?:lockfileV|v)ersion": )\d+/, `$1${String(version)}`);
const firstNames = (text: string): string =>
  asVersion(text, 1).replace('"preset"', '"profile"').replace('"removed"', '"deleted"');

/** What the first version of the kit under test would have left, with keys and a layout of the user's own. */
async function oldInstall(): Promise<string> {
  const dir = await installed();
  edit(dir, CONFIG, (text) =>
    firstNames(text).replace('"profile"', '"notes": { "b": 1.50, "a": [ "ours" ] },\n\n  "profile"'),
  );
  edit(dir, LOCK, firstNames);
  return dir;
}

function lockOf(text: string): ReturnType<typeof serializeLock> {
  const got = readLock(text, KIT);
  if (got.conflicted) throw new Error('the lock has no conflict');
  return serializeLock(got.lock);
}

describe('every old version to the current one', () => {
  const rows = WRITTEN.flatMap((written) => [
    { ...written, version: 1, old: firstNames },
    { ...written, version: 2, old: (text: string) => asVersion(text, 2) },
    { ...written, version: 3, old: (text: string) => asVersion(text, 3) },
  ]);

  it.each(rows)('takes the config of $release, $setup, from version $version', ({ config, version, old }) => {
    const { current, warnings } = parseConfig(old(config));
    const compose = { superpowers: false, specKit: false };
    const added = version < 3 ? { compose } : {};
    expect(warnings).toEqual([]);
    expect(JSON.parse(current)).toEqual({ ...added, ...(JSON.parse(config) as object), version: 3 });
  });

  it.each(rows)('takes the lock of $release, $setup, from version $version', ({ lock, old }) => {
    expect(lockOf(old(lock))).toBe(asVersion(lock, 3));
  });

  it('refuses a newer file, and says to upgrade', () => {
    const [first] = WRITTEN;
    if (first === undefined) throw new Error('there are no fixtures');
    const words = `: 4 is newer than this ${BRAND.displayName} understands (3)`;
    const upgrade = `upgrade ${BRAND.displayName} (npx ${BRAND.npmName}@latest) and run it again`;
    for (const reading of [
      () => parseConfig(asVersion(first.config, 4)),
      () => readLock(asVersion(first.lock, 4), KIT),
    ]) {
      expect(reading).toThrow(words);
      expect(reading).toThrow(upgrade);
    }
  });

  it('takes both sides of a lock with git conflict markers', () => {
    const [first] = WRITTEN;
    if (first === undefined) throw new Error('there are no fixtures');
    const [ours, theirs] = [firstNames(first.lock), asVersion(first.lock, 2)];
    const got = readLock(`<<<<<<< HEAD\n${ours}=======\n${theirs}>>>>>>> feature\n`, KIT);
    expect(got.conflicted && got.sides.map(serializeLock)).toEqual([
      asVersion(first.lock, 3),
      asVersion(first.lock, 3),
    ]);
  });
});

describe('update on files in an older format', () => {
  it('migrates both in its plan, after a backup, and keeps the user’s keys, order and layout', async () => {
    const dir = await oldInstall();
    const [config, lock] = [read(dir, CONFIG), read(dir, LOCK)];
    const ran = await runUpdate(dir, ['--yes'], SETUP);
    expect(ran.code).toBe(0);
    const after = `an older ${BRAND.displayName} can't read it afterwards\n`;
    expect(ran.stdout).toContain(
      `  and ${CONFIG} and the kit's own records in ${BRAND.stateDir}/\n` +
        `  ${CONFIG} moves from format 1 to 3; ${after}  ${LOCK} moves from format 1 to 3; ${after}`,
    );
    const migrated = read(dir, CONFIG);
    expect(migrated).toContain('"version": 3,\n  "notes": { "b": 1.50, "a": [ "ours" ] },\n\n  "preset"');
    expect(Object.keys(JSON.parse(migrated) as object)).toEqual([
      ...Object.keys(JSON.parse(config) as object).map((key) => (key === 'profile' ? 'preset' : key)),
      'compose',
    ]);
    expect(read(dir, LOCK)).toBe(
      lock.replace('"deleted"', '"removed"').replace('Version": 1', 'Version": 3'),
    );
    const saved = filesUnder(dir).filter((file) => file.startsWith(`${backupsFolder(BRAND)}/`));
    for (const text of [config, lock]) {
      expect(saved.filter((file) => file.endsWith(`/${exactHash(text)}`))).toHaveLength(1);
    }
    const again = await runUpdate(dir, ['--check'], SETUP);
    expect(again.code).toBe(0);
    expect(again.stdout).not.toContain('moves from format');
  });

  it('is named by doctor, and nothing that only reads migrates', async () => {
    const dir = await oldInstall();
    const before = treeOf(dir);
    expect(onlyFinding(dir, 'INS-04')).toMatchObject({
      severity: 'info',
      problem: `in an older format: ${CONFIG}, ${LOCK}; update would change only the kit’s own records.`,
    });
    const check = await runUpdate(dir, ['--check'], SETUP);
    expect(check.code).toBe(1);
    expect(check.stdout).toContain('Check: update would change 2 paths.');
    const dry = await runUpdate(dir, ['--dry-run'], SETUP);
    expect(dry.stdout).toContain('-  "profile": "medium"');
    expect(dry.stdout).toContain('+  "preset": "medium"');
    const readers: (() => Promise<InitRan>)[] = [
      () => runDoctor(dir, [], { ...SETUP, programs: calmPrograms() }),
      () => runInit(dir, ['--yes', '--dry-run'], SETUP),
      () => runUninstall(dir, ['--dry-run'], SETUP),
    ];
    for (const run of readers) expect((await run()).code).toBe(0);
    for (const text of [dry.stdout, (await runInit(dir, ['--yes', '--dry-run'], SETUP)).stdout]) {
      expect(text.match(/ moves from format 1 to 3; /gu)).toHaveLength(2);
    }
    expect(treeOf(dir)).toEqual(before);
  });

  it.each([
    ['broken JSON', '{ "version": 1, "profile": "medium", }'],
    ['a value no version allows', '{ "version": 1, "profile": 7 }'],
    ['a version that is none', '{ "version": "1", "profile": "medium" }'],
    ['the version twice', '{ "version": 1, "profile": "medium", "version": 1 }'],
    ['a key a step renames twice', '{ "version": 1, "profile": "small", "profile": "medium" }'],
  ])('writes nothing over a config with %s', async (_what, text) => {
    const dir = await oldInstall();
    writeFiles(dir, { [CONFIG]: text });
    const before = treeOf(dir);
    const ran = await runUpdate(dir, ['--yes'], SETUP);
    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain(CONFIG);
    expect(ran.stderr).not.toContain('version to 3');
    expect(treeOf(dir)).toEqual(before);
  });

  it('writes nothing over a lock with a key written twice', async () => {
    const dir = await oldInstall();
    edit(dir, LOCK, (text) => text.replace('"modules"', '"deleted": [],\n  "modules"'));
    const before = treeOf(dir);
    const ran = await runUpdate(dir, ['--yes'], SETUP);
    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain(`${LOCK}: line`);
    expect(ran.stderr).toContain('the key "deleted" twice');
    expect(treeOf(dir)).toEqual(before);
  });

  it('writes nothing over a lock that is broken', async () => {
    const dir = await oldInstall();
    edit(dir, LOCK, (text) => text.replace('"modules"', '"modulos"'));
    const before = treeOf(dir);
    expect((await runUpdate(dir, ['--yes'], SETUP)).code).toBe(1);
    expect(treeOf(dir)).toEqual(before);
  });
});

describe('a new project', () => {
  it('starts in the current format', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes'], SETUP);
    expect(readdirSync(dir)).toContain(BRAND.stateDir);
    expect(read(dir, CONFIG)).toContain('"version": 3');
    expect(read(dir, LOCK)).toContain('"lockfileVersion": 3');
  });
});
