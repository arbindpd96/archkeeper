import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Brand, slugNames } from '../src/core/brand.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { runInit, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import {
  CONFIG,
  changesIn,
  dropBases,
  edit,
  LOCK,
  NEXT,
  read,
  reportOf,
  SETTINGS,
} from './update-helpers.js';

/** The test brand as it was named before a rename: its npm name and every name it gives a project come from `oldkit`. */
const OLDKIT: Brand = Object.freeze({
  ...TEST_BRAND,
  ...slugNames('oldkit'),
  npmName: 'oldkit',
  legacySlugs: Object.freeze([]),
});
const LATER = { ...NEXT, version: '1.2.0' };
const WHY = '.claude/skills/why/SKILL.md';
const GUARD = `${TEST_BRAND.hookDir}/guard-bash.mjs`;
const OLD_GUARD = `${OLDKIT.hookDir}/guard-bash.mjs`;
const MINE = `${OLDKIT.hookDir}/mine.mjs`;
const [OLD_SIDECAR, SIDECAR] = [OLDKIT.sidecarSuffix, TEST_BRAND.sidecarSuffix];

function exists(dir: string, file: string): boolean {
  return existsSync(path.join(dir, file));
}

// The script and timeout of the guard-bash registration, the first PreToolUse entry the safety module writes.
function guardRegistration(dir: string): unknown {
  const settings = JSON.parse(read(dir, SETTINGS)) as {
    hooks: { PreToolUse: { hooks: { args: unknown; timeout: unknown }[] }[] };
  };
  const handler = settings.hooks.PreToolUse[0]?.hooks[0];
  return { args: handler?.args, timeout: handler?.timeout };
}

// A project the kit set up and updated under its earlier name: the user changed the guard's timeout and a line of
// the why skill and of AGENTS.md, which that update met with a sidecar each, since the base copies were gone; then the
// user edited the AGENTS.md sidecar and put a hook of their own in the earlier hook folder.
async function legacyProject(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'], { brand: OLDKIT })).code).toBe(0);
  edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
  edit(dir, 'AGENTS.md', (text) => text.replace('Think before coding.', 'Think hard before coding.'));
  edit(dir, SETTINGS, (text) =>
    text.replace(/(guard-bash\.mjs"\s*\],\s*"timeout": )10/, (_, head: string) => `${head}20`),
  );
  dropBases(dir, OLDKIT);
  expect((await runUpdate(dir, ['--yes'], { ...NEXT, brand: OLDKIT })).code).toBe(2);
  edit(dir, `AGENTS.md${OLD_SIDECAR}`, (text) => `${text}\nMerged by hand so far.\n`);
  writeFiles(dir, { [MINE]: '// mine\n' });
  return dir;
}

describe('update moves an install under a legacy slug to the current names (#40, ADR-0012)', () => {
  it('renames the markers, moves the state folder and hook bundles, and keeps every edit', async () => {
    const dir = await legacyProject();
    const result = await runUpdate(dir, ['--yes'], LATER);
    expect(result.code).toBe(2);
    const agents = read(dir, 'AGENTS.md');
    expect(agents).toContain('<!-- acmekit:begin ');
    expect(agents).not.toContain('oldkit');
    expect(agents).toContain('Think hard before coding.');
    expect(read(dir, 'CLAUDE.md')).toContain('\n@AGENTS.md\n');
    expect(exists(dir, OLDKIT.stateDir)).toBe(false);
    expect(read(dir, LOCK)).not.toContain('oldkit');
    expect(JSON.parse(read(dir, CONFIG))).toMatchObject({
      $schema: 'https://cdn.jsdelivr.net/npm/acmekit@1.2.0/schema/config.schema.json',
    });
    expect(exists(dir, OLD_GUARD)).toBe(false);
    expect(read(dir, GUARD)).toContain('// v2');
    expect(read(dir, MINE)).toBe('// mine\n');
    expect(guardRegistration(dir)).toEqual({ args: [`\${CLAUDE_PROJECT_DIR}/${GUARD}`], timeout: 20 });
  });

  it("moves the kit's unedited sidecar to the current suffix, and leaves and lists the one the user edited", async () => {
    const dir = await legacyProject();
    const result = await runUpdate(dir, ['--yes'], LATER);
    expect(exists(dir, `${WHY}${OLD_SIDECAR}`)).toBe(false);
    expect(read(dir, `${WHY}${SIDECAR}`)).toContain('Cite the newest decision first.');
    expect(read(dir, `AGENTS.md${OLD_SIDECAR}`)).toContain('Merged by hand so far.');
    expect(result.stdout).toContain(
      `  left      AGENTS.md${OLD_SIDECAR}: a sidecar of the kit's earlier name, edited or with its new name taken`,
    );
    expect(result.stdout).toContain(
      `  left      ${MINE}: the kit did not write it, so it stays in the folder of the kit's earlier name\n`,
    );
    expect(result.stdout).toContain(`\n  ${WHY}${SIDECAR}\n  Take what you want from each into its file`);
  });

  it('plans only skips on a second run, and writes nothing', async () => {
    const dir = await legacyProject();
    expect((await runUpdate(dir, ['--yes'], LATER)).code).toBe(2);
    const before = projectText(dir);
    const again = await runUpdate(dir, ['--json'], LATER);
    expect(again.code).toBe(2);
    expect(changesIn(reportOf(again.stdout))).toEqual([]);
    expect(projectText(dir)).toBe(before);
  });

  it('shows the moves and renamed markers with --dry-run, exits 1 with --check, and writes nothing', async () => {
    const dir = await legacyProject();
    const before = projectText(dir);
    const dry = await runUpdate(dir, ['--dry-run'], LATER);
    expect(dry.code).toBe(0);
    expect(dry.stdout).toMatch(/\n {2}moves {5}\d+ files from \.oldkit\/ to \.acmekit\/\n/);
    expect(dry.stdout).toMatch(
      /\n {2}moves {5}\d+ files from \.claude\/hooks\/oldkit\/ to \.claude\/hooks\/acmekit\/\n/,
    );
    expect(dry.stdout).toContain(`\n  moves     ${WHY}${OLD_SIDECAR} to ${WHY}${SIDECAR}\n`);
    for (const file of ['config.json', 'lock.json']) {
      expect(dry.stdout).toContain(`\n  modify    ${OLDKIT.stateDir}/${file} (remove)\n`);
    }
    expect(dry.stdout).toMatch(/\n-<!-- oldkit:begin [a-z-]+ -->\n\+<!-- acmekit:begin [a-z-]+ -->\n/);
    expect((await runUpdate(dir, ['--check'], LATER)).code).toBe(1);
    expect(projectText(dir)).toBe(before);
  });
});

describe('how update reports and moves a legacy install (#40, ADR-0012)', () => {
  it('lists every move with --verbose, and --json gives each source a delete op naming its target', async () => {
    const dir = await legacyProject();
    const verbose = await runUpdate(dir, ['--dry-run', '--verbose'], LATER);
    expect(verbose.stdout).toContain(`\n  moves     ${OLD_GUARD} to ${GUARD}\n`);
    const report = reportOf((await runUpdate(dir, ['--dry-run', '--json'], LATER)).stdout);
    expect(report.plan.find((row) => row.path === OLD_GUARD)).toEqual({
      path: OLD_GUARD,
      group: 'modify',
      ops: [{ kind: 'delete', path: OLD_GUARD, reason: `moves byte for byte to ${GUARD}` }],
    });
  });

  it('moves a config it does not rewrite byte for byte, such as one with a $schema of the user', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes'], { brand: OLDKIT })).code).toBe(0);
    const legacyConfig = `${OLDKIT.stateDir}/config.json`;
    edit(dir, legacyConfig, (text) => text.replace(/"\$schema": "[^"]*"/, '"$schema": "./my-schema.json"'));
    const mine = read(dir, legacyConfig);
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(read(dir, CONFIG)).toBe(mine);
    expect(exists(dir, OLDKIT.stateDir)).toBe(false);
  });
});

describe('update and the state folders of earlier names (#40, ADR-0012)', () => {
  it('refuses --restore while the state is under the earlier name, and says to run update first', async () => {
    const dir = await legacyProject();
    const before = projectText(dir);
    const result = await runUpdate(dir, ['--yes', '--restore', 'AGENTS.md'], LATER);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(`cannot run while the kit's state is in ${OLDKIT.stateDir}`);
    expect(result.stderr).toContain('Try: run update first, which moves the install to the current names');
    expect(projectText(dir)).toBe(before);
  });

  it('reads the current state folder while an earlier one holds state too, and names and keeps that one', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    writeFiles(dir, { [`${OLDKIT.stateDir}/config.json`]: '{ "preset": "small" }\n' });
    const result = await runUpdate(dir, ['--yes'], LATER);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(
      `Warning: ${OLDKIT.stateDir} holds the kit's state under an earlier name, but update reads ${TEST_BRAND.stateDir}`,
    );
    expect(read(dir, `${OLDKIT.stateDir}/config.json`)).toBe('{ "preset": "small" }\n');
    expect(read(dir, LOCK)).toContain('"version": "1.2.0"');
  });
});
