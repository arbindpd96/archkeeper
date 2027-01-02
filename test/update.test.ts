import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { npxLine } from '../src/core/command-words.js';
import { CONFIG_VERSION, WRITTEN_CONFIG_VERSION } from '../src/core/config-schema.js';
import { contentHash } from '../src/core/hash.js';
import { blobHashes, readLock } from '../src/core/lock.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { filesUnder, projectText } from './install-helpers.js';
import { initialisedProject, runInit, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import {
  CONFIG,
  changesIn,
  configure,
  dropBases,
  edit,
  LOCK,
  NEXT,
  OWN_STOP_HOOKS,
  read,
  reportOf,
  SETTINGS,
} from './update-helpers.js';

const KIT_ID = { name: 'acmekit', version: NEXT.version };
const WHY = '.claude/skills/why/SKILL.md';
const GUARD = `${TEST_BRAND.hookDir}/guard-bash.mjs`;
const SIDECAR = TEST_BRAND.sidecarSuffix;

// The timeout of the guard-bash registration, the first PreToolUse entry the safety module writes.
function guardTimeout(dir: string): unknown {
  const settings = JSON.parse(read(dir, SETTINGS)) as {
    hooks: { PreToolUse: { hooks: { timeout: unknown }[] }[] };
  };
  return settings.hooks.PreToolUse[0]?.hooks[0]?.timeout;
}

// The project's files, backups aside and base blobs counted, then the text of AGENTS.md and its sidecar.
function treeText(dir: string): string {
  const backups = `${TEST_BRAND.stateDir}/local/backup/`;
  const blobs = `${TEST_BRAND.stateDir}/base/`;
  const files = filesUnder(dir).filter((file) => !file.startsWith(backups));
  const listed = files.map((file) => (file.startsWith(blobs) ? `${blobs}<blob>` : file));
  const shown = ['AGENTS.md', `AGENTS.md${SIDECAR}`].map((file) => `=== ${file}\n${read(dir, file)}`);
  return `${listed.join('\n')}\n${shown.join('')}`;
}

describe('update takes a kit change (#40)', () => {
  it('re-renders from the config with the running kit: blocks, owned files and kit entries', async () => {
    const dir = await initialisedProject();
    const result = await runUpdate(dir, ['--yes'], NEXT);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Kit: 1.0.0 to 1.1.0\n');
    expect(read(dir, 'AGENTS.md')).toContain('## Principles for every change');
    expect(read(dir, WHY)).toContain('Cite the newest decision first.');
    expect(read(dir, GUARD)).toContain('// v2');
    expect(read(dir, SETTINGS)).toContain('"Bash(git reset --hard:*)"');
    expect(readLock(read(dir, LOCK), KIT_ID, TEST_BRAND)).toMatchObject({ lock: { kit: KIT_ID } });
  });

  it('keeps an owned file the user changed, and without its base copy writes the kit version to a sidecar', async () => {
    const dir = await initialisedProject();
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    dropBases(dir);
    const result = await runUpdate(dir, ['--yes'], NEXT);
    expect(result.code).toBe(2);
    expect(read(dir, WHY)).toContain('Ask Ada first.');
    expect(read(dir, `${WHY}${SIDECAR}`)).toContain('Cite the newest decision first.');
    expect(result.stdout).toContain(
      `  yours stays  ${WHY}: kept as it is; the kit's version goes to ${WHY}${SIDECAR}\n`,
    );
    expect(result.stdout).toContain(`\n  ${WHY}${SIDECAR}\n  Take what you want from each into its file`);
  });

  it('writes a blocks sidecar without a base copy, exits 2, and exits 2 again on a second run that writes nothing', async () => {
    const dir = await initialisedProject();
    dropBases(dir);
    edit(dir, 'AGENTS.md', (text) => text.replace('Think before coding.', 'Think hard before coding.'));
    const edited = read(dir, 'AGENTS.md');
    expect((await runUpdate(dir, ['--yes'], NEXT)).code).toBe(2);
    expect(read(dir, 'AGENTS.md')).toBe(edited);
    const sidecar = read(dir, `AGENTS.md${SIDECAR}`);
    expect(sidecar).toContain('## Principles for every change');
    expect(sidecar).not.toContain('Think hard before coding.');
    await expect(treeText(dir)).toMatchFileSnapshot('__snapshots__/update-sidecar.txt');
    const before = projectText(dir);
    const again = await runUpdate(dir, ['--json'], NEXT);
    expect(again.code).toBe(2);
    expect(reportOf(again.stdout)).toMatchObject({ sidecars: [`AGENTS.md${SIDECAR}`], exitCode: 2 });
    expect(changesIn(reportOf(again.stdout))).toEqual([]);
    expect(projectText(dir)).toBe(before);
  });

  it('keeps a kit entry the user changed, as diverged, and lists it on a row of its own', async () => {
    const dir = await initialisedProject();
    edit(dir, SETTINGS, (text) =>
      text.replace(/(guard-bash\.mjs"\s*\],\s*"timeout": )10/, (_, head: string) => `${head}20`),
    );
    expect(guardTimeout(dir)).toBe(20);
    const result = await runUpdate(dir, ['--yes'], NEXT);
    expect(result.code).toBe(0);
    expect(guardTimeout(dir)).toBe(20);
    expect(result.stdout).toContain(
      `  kept      ${SETTINGS} hooks.PreToolUse ${GUARD}: diverged: the user changed it, so it is kept as it is\n`,
    );
  });

  it('lists its own rows after the kit files it writes and ends the plan with the --verbose hint, as init does', async () => {
    const dir = await initialisedProject();
    edit(dir, SETTINGS, (text) =>
      text.replace(/(guard-bash\.mjs"\s*\],\s*"timeout": )10/, (_, head: string) => `${head}20`),
    );
    const { stdout } = await runUpdate(dir, ['--yes'], NEXT);
    const plan = stdout.slice(stdout.indexOf('\nPlan:\n'), stdout.indexOf('\n\nDone.'));
    expect(plan.split('\n').slice(-3)).toEqual([
      `  and ${CONFIG} and the kit's own records in ${TEST_BRAND.stateDir}/`,
      `  kept      ${SETTINGS} hooks.PreToolUse ${GUARD}: diverged: the user changed it, so it is kept as it is`,
      '  Add --verbose to list every file.',
    ]);
  });

  it("never touches the user's own entries and comments, and never adds back a kit rule the user deleted", async () => {
    const dir = await initialisedProject();
    edit(dir, SETTINGS, (text) =>
      text
        .replace('{\n', '{\n  // The team reviews this file.\n  "model": "opus",\n')
        .replace('"Read(**/.env)",', '"Read(**/.env)",\n      "Read(./secrets/**)",')
        .replace('      "Bash(rm -rf:*)",\n', ''),
    );
    const result = await runUpdate(dir, ['--yes'], NEXT);
    expect(result.code).toBe(0);
    const settings = read(dir, SETTINGS);
    expect(settings).toContain('  // The team reviews this file.\n  "model": "opus",\n');
    expect(settings).toContain('"Read(./secrets/**)"');
    expect(settings).not.toContain('"Bash(rm -rf:*)"');
    expect(read(dir, LOCK)).toContain('"key": "permissions.deny Bash(rm -rf:*)"');
  });
});

describe('update and the modules the config leaves out (#40, ADR-0014)', () => {
  it("removes a left-out module's unchanged files, blocks and folders, and keeps and lists what the user changed", async () => {
    const dir = await initialisedProject();
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    edit(dir, CONFIG, (text) =>
      text.replace('"preset": "medium"', '"preset": "medium",\n  "modules": { "remove": ["knowledge"] }'),
    );
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(existsSync(path.join(dir, '.claude/skills/decide'))).toBe(false);
    expect(read(dir, 'AGENTS.md')).not.toContain('acmekit:begin knowledge');
    expect(read(dir, WHY)).toContain('Ask Ada first.');
    expect(read(dir, 'docs/decisions.md')).not.toBe('');
    expect(result.stdout).toContain(
      `  kept      ${WHY}: the kit no longer writes it, but it is not as the kit wrote it; kept\n`,
    );
  });

  it('leaves alone, and lists, a file the untrusted lock names but no manifest could own', async () => {
    const dir = await initialisedProject();
    writeFiles(dir, { 'notes/plan.md': 'My plan.\n' });
    edit(dir, LOCK, (text) => {
      const lock = JSON.parse(text) as { files: Record<string, object> };
      lock.files['notes/plan.md'] = { module: 'gone', strategy: 'owned', base: contentHash('My plan.\n') };
      return `${JSON.stringify(lock, null, 2)}\n`;
    });
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(read(dir, 'notes/plan.md')).toBe('My plan.\n');
    expect(result.stdout).toContain(
      '  left      notes/plan.md: no module of this kit could have written it, so it is left alone\n',
    );
  });

  it("makes init's line true: once the config leaves the stop check out, update removes its hook", async () => {
    const args = ['--preset', 'full', '--stop-check'];
    const dir = await initialisedProject({ args, catalog: OWN_STOP_HOOKS });
    const left = await runInit(dir, ['--yes', '--modules', '-stop-check']);
    expect(left.stdout).toContain('until update removes its hook');
    expect(existsSync(path.join(dir, TEST_BRAND.hookDir, 'stop-check.mjs'))).toBe(true);
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(existsSync(path.join(dir, TEST_BRAND.hookDir, 'stop-check.mjs'))).toBe(false);
    expect(read(dir, SETTINGS)).not.toContain('stop-check.mjs');
    expect(result.stdout).not.toContain('The stop check');
  });

  it('says why the stop check still runs while update keeps a hook whose registration the user changed', async () => {
    const args = ['--preset', 'full', '--stop-check'];
    const dir = await initialisedProject({ args, catalog: OWN_STOP_HOOKS });
    configure(dir, { modules: { remove: ['stop-check'] } });
    edit(dir, SETTINGS, (text) => text.replace('"timeout": 600', '"timeout": 900'));
    const result = await runUpdate(dir, ['--yes']);
    const bundle = `${TEST_BRAND.hookDir}/stop-check.mjs`;
    expect(result.code).toBe(0);
    expect(existsSync(path.join(dir, bundle))).toBe(true);
    expect(result.stdout).toContain(
      `  kept      ${bundle}: the kit no longer writes it, but a hook registration in ${SETTINGS} still runs it; kept\n`,
    );
    expect(result.stdout).toContain(
      `The stop check still runs "npm run test" before Claude stops: update keeps its hook while a registration in ${SETTINGS} still runs it; to turn it off now, set checks.stop under options.stop-check in ${CONFIG} to [], or delete that registration.`,
    );
    expect(result.stdout).not.toContain('until update removes its hook');
  });
});

describe('update refuses what it cannot do safely (#40, ADR-0014)', () => {
  it('refuses a lock a newer kit wrote, and writes nothing', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes'], { version: '2.0.0' })).code).toBe(0);
    const before = projectText(dir);
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('was written by Acme Kit 2.0.0, newer than this one (1.0.0)');
    expect(projectText(dir)).toBe(before);
  });

  it('refuses a config of a newer format, or one whose $schema a newer kit wrote', async () => {
    const dir = await initialisedProject();
    const [current, next] = [WRITTEN_CONFIG_VERSION, CONFIG_VERSION + 1].map(
      (version) => `"version": ${String(version)}`,
    );
    edit(dir, CONFIG, (text) => text.replace(String(current), String(next)));
    expect((await runUpdate(dir, ['--yes'])).stderr).toContain(
      `version: ${String(CONFIG_VERSION + 1)} is newer than this Acme Kit understands`,
    );
    edit(dir, CONFIG, (text) => text.replace(String(next), String(current)).replace('@1.0.0/', '@2.0.0/'));
    const newer = await runUpdate(dir, ['--yes']);
    expect(newer.code).toBe(1);
    expect(newer.stderr).toContain(
      '$schema: was written by Acme Kit 2.0.0, as its $schema says, newer than this one (1.0.0)',
    );
  });

  it('needs the config, and says how to get it back', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(`${CONFIG}: is missing, so update has no config to render from`);
    expect(result.stderr).toContain(
      `Try: restore ${CONFIG} from git, or set the project up: run ${npxLine('setup')}`,
    );
  });

  it('rebuilds a lock a git merge left with conflict markers, and says so', async () => {
    const dir = await initialisedProject();
    const lock = read(dir, LOCK);
    edit(
      dir,
      LOCK,
      () => `<<<<<<< HEAD\n${lock}=======\n${lock.replace('"1.0.0"', '"0.9.0"')}>>>>>>> theirs\n`,
    );
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(`${LOCK} has git conflict markers, so update rebuilds it`);
    expect(read(dir, LOCK)).not.toContain('<<<<<<<');
  });
});

describe('the config, lock and blobs update leaves (#40)', () => {
  it("moves the config's $schema to the running kit's version, and leaves a user's $schema alone", async () => {
    const dir = await initialisedProject();
    expect((await runUpdate(dir, ['--yes'], NEXT)).code).toBe(0);
    expect(read(dir, CONFIG)).toContain(
      '"$schema": "https://cdn.jsdelivr.net/npm/acmekit@1.1.0/schema/config.schema.json"',
    );
    edit(dir, CONFIG, (text) => text.replace(/"\$schema": "[^"]+"/, '"$schema": "./config.schema.json"'));
    const mine = read(dir, CONFIG);
    expect((await runUpdate(dir, ['--yes'], { ...NEXT, version: '1.2.0' })).code).toBe(0);
    expect(read(dir, CONFIG)).toBe(mine);
  });

  it("records format-on-edit's detected tools only while the config sets neither list", async () => {
    const dir = await initialisedProject();
    const recorded = JSON.parse(read(dir, CONFIG)) as { options: Record<string, unknown> };
    edit(dir, CONFIG, (text) => text.replace(/,\n {2}"options": \{[^]*\n {2}\}/, ''));
    expect(read(dir, CONFIG)).not.toContain('format-on-edit');
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(JSON.parse(read(dir, CONFIG))).toMatchObject({ options: recorded.options });
    edit(dir, CONFIG, (text) => text.replace(/"formatters": \[[^\]]*\]/, '"formatters": []'));
    const empty = read(dir, CONFIG);
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(read(dir, CONFIG)).toBe(empty);
  });

  it('keeps exactly the base blobs the new lock references, and plans only skips on a second run', async () => {
    const dir = await initialisedProject();
    expect((await runUpdate(dir, ['--yes'], NEXT)).code).toBe(0);
    const lock = readLock(read(dir, LOCK), KIT_ID, TEST_BRAND);
    if (lock.conflicted) throw new Error('the lock has conflict markers');
    const blobs = readdirSync(path.join(dir, TEST_BRAND.stateDir, 'base')).sort();
    expect(blobs).toEqual([...blobHashes(lock.lock)].sort());
    const before = projectText(dir);
    const again = await runUpdate(dir, ['--json'], NEXT);
    expect(again.code).toBe(0);
    expect(changesIn(reportOf(again.stdout))).toEqual([]);
    expect(reportOf(again.stdout).applied).toEqual({ changed: false, warnings: [] });
    expect(projectText(dir)).toBe(before);
  });
});
