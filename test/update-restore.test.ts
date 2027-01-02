import { existsSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { exactHash } from '../src/core/hash.js';
import { fixtureCopy } from './helpers.js';
import { projectText } from './install-helpers.js';
import {
  initialisedProject,
  KIT,
  moduleContent,
  renderedKit,
  runInit,
  runUpdate,
  UNASKED_QUESTION,
} from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import {
  changesIn,
  configure,
  disarmGuardBash,
  edit,
  LOCK,
  read,
  reportOf,
  SETTINGS,
} from './update-helpers.js';

const WHY = '.claude/skills/why/SKILL.md';
const DECISIONS = 'docs/decisions.md';
const RM_RULE = '      "Bash(rm -rf:*)",\n';

function kitText(module: string, file: string): string {
  return moduleContent(renderedKit([...KIT.modules.keys()]), module, file);
}

function backupOf(dir: string, stdout: string): { paths: Record<string, { type: string; blob?: string }> } {
  const folder = /A backup of what changed is in (\S+)\.\n/.exec(stdout)?.[1] ?? 'no backup';
  return JSON.parse(read(dir, `${folder}/manifest.json`)) as {
    paths: Record<string, { type: string; blob?: string }>;
  };
}

describe('update --restore <path> (#40, ADR-0014)', () => {
  it('writes back an owned file the user deleted, after a backup, and takes it off removed[]', async () => {
    const dir = await initialisedProject();
    unlinkSync(path.join(dir, WHY));
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(existsSync(path.join(dir, WHY))).toBe(false);
    expect(read(dir, LOCK)).toContain(`"path": "${WHY}"`);
    const result = await runUpdate(dir, ['--yes', '--restore', `./${WHY}`]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(`Restore: ${WHY}, as Acme Kit 1.0.0 writes it\n`);
    expect(read(dir, WHY)).toBe(kitText('knowledge', WHY));
    expect(backupOf(dir, result.stdout).paths[WHY]).toEqual({ type: 'absent' });
    expect(read(dir, LOCK)).not.toContain(`"path": "${WHY}"`);
    const again = reportOf((await runUpdate(dir, ['--json'])).stdout);
    expect(changesIn(again)).toEqual([]);
  });

  it('does not warn of a guard registration the lock records, which the next update writes anew', async () => {
    const dir = await initialisedProject();
    disarmGuardBash(dir, TEST_BRAND);
    unlinkSync(path.join(dir, WHY));
    expect((await runUpdate(dir, ['--yes', '--restore', WHY])).stderr).toBe('');
    expect(read(dir, SETTINGS)).toContain('"matcher": "Nothing"');
    expect((await runUpdate(dir, ['--yes'])).stderr).toBe('');
    expect(read(dir, SETTINGS)).not.toContain('"matcher": "Nothing"');
  });

  it('rewrites a create-only doc whole, and the backup keeps what the user wrote', async () => {
    const dir = await initialisedProject();
    edit(dir, DECISIONS, (text) => `${text}| 0002 | Mine | Accepted | 2026-11-15 |\n`);
    const mine = read(dir, DECISIONS);
    const result = await runUpdate(dir, ['--yes', '--restore', DECISIONS]);
    expect(result.code).toBe(0);
    expect(read(dir, DECISIONS)).toBe(kitText('knowledge', DECISIONS));
    expect(backupOf(dir, result.stdout).paths[DECISIONS]?.blob).toBe(exactHash(mine));
  });

  it('puts back only a block the user deleted, every other byte of the file as it is', async () => {
    const dir = await initialisedProject();
    const block = /\n<!-- acmekit:begin knowledge -->\n[^]*?<!-- acmekit:end knowledge -->\n/;
    edit(dir, 'AGENTS.md', (text) =>
      text.replace('Think before coding.', 'Think hard before coding.').replace(block, '\n'),
    );
    expect(read(dir, 'AGENTS.md')).not.toContain('acmekit:begin knowledge');
    const result = await runUpdate(dir, ['--yes', '--restore', 'AGENTS.md']);
    expect(result.code).toBe(0);
    const agents = read(dir, 'AGENTS.md');
    expect(agents).toContain(kitText('knowledge', 'AGENTS.md'));
    expect(agents).toContain('Think hard before coding.');
  });

  it('puts back a safety deny rule the user deleted, and update stops warning about it', async () => {
    const dir = await initialisedProject();
    edit(dir, SETTINGS, (text) => text.replace(RM_RULE, ''));
    expect((await runUpdate(dir, ['--yes'])).stderr).toContain('Bash(rm -rf:*) is in removed[]');
    const result = await runUpdate(dir, ['--yes', '--restore', SETTINGS]);
    expect(result.code).toBe(0);
    expect(read(dir, SETTINGS)).toContain('"Bash(rm -rf:*)"');
    expect(result.stderr).toBe('');
    expect(read(dir, LOCK)).not.toContain('"key": "permissions.deny Bash(rm -rf:*)"');
    expect((await runUpdate(dir, ['--yes'])).stderr).toBe('');
  });

  it('puts back a settings file the user deleted whole, `$schema` included, and empties removed[]', async () => {
    const dir = await initialisedProject();
    const settings = read(dir, SETTINGS);
    unlinkSync(path.join(dir, SETTINGS));
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(read(dir, LOCK)).toContain('"key": "$schema"');
    expect((await runUpdate(dir, ['--yes', '--restore', SETTINGS])).code).toBe(0);
    expect(JSON.parse(read(dir, SETTINGS))).toEqual(JSON.parse(settings));
    expect((JSON.parse(read(dir, LOCK)) as { removed: unknown[] }).removed).toEqual([]);
    expect(changesIn(reportOf((await runUpdate(dir, ['--json'])).stdout))).toEqual([]);
  });

  it('says so, writes nothing and exits 0 when nothing is left to restore', async () => {
    const dir = await initialisedProject();
    const before = projectText(dir);
    const result = await runUpdate(dir, ['--yes', '--restore', 'AGENTS.md']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(
      '\nNothing to restore in AGENTS.md: nothing the user deleted is left to restore here.\n',
    );
    expect(projectText(dir)).toBe(before);
  });

  it('speaks of a yes to the stop check only where something is left to restore, since it asks for none', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--preset', 'full', '--stop-check'])).code).toBe(0);
    edit(dir, 'package.json', (text) => text.replace('"test": "vitest run"', '"test": "vitest run --bail"'));
    const nothing = await runUpdate(dir, ['--restore', WHY], { interactive: true });
    expect(nothing.asked).toEqual([]);
    expect(nothing.stderr).toContain('the stop check does not run "npm run test"');
    expect(nothing.stderr).not.toContain('with your yes');
    unlinkSync(path.join(dir, WHY));
    const something = await runUpdate(dir, ['--restore', WHY], { interactive: true, answers: [false] });
    expect(something.asked).toEqual([UNASKED_QUESTION]);
    expect(something.stdout).toContain('"npm run test"\n');
    expect(something.stdout).toContain('Runs  "vitest run --bail", says package.json\n');
    expect(existsSync(path.join(dir, WHY))).toBe(false);
  });

  it('asks only for the yes, since a restore removes nothing, and reports the path in --json', async () => {
    const dir = await initialisedProject();
    unlinkSync(path.join(dir, WHY));
    configure(dir, { modules: { remove: ['safety'] } });
    const asked = await runUpdate(dir, ['--restore', WHY], { interactive: true, answers: ['no'] });
    expect(asked.asked).toEqual([expect.stringContaining(`Put ${WHY} back?`)]);
    expect(asked.stderr).not.toContain('leaves out safety');
    expect(existsSync(path.join(dir, WHY))).toBe(false);
    const report = reportOf((await runUpdate(dir, ['--json', '--yes', '--restore', WHY])).stdout);
    expect(report).toMatchObject({ restore: WHY, exitCode: 0, config: { changed: false } });
    expect(changesIn(report)).toEqual([`create ${WHY}`]);
    expect(read(dir, SETTINGS)).toContain('"Bash(rm -rf:*)"');
  });
});

describe('update --restore refuses what it cannot do (#40)', () => {
  it('refuses an owned file the user changed, says to delete it first, and writes nothing', async () => {
    const dir = await initialisedProject();
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    const before = projectText(dir);
    const result = await runUpdate(dir, ['--yes', '--restore', WHY]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('is a kit file the user changed, which --restore never overwrites');
    expect(result.stderr).toContain(
      `Try: move or delete ${WHY} first, then run update --restore ${WHY} again`,
    );
    expect(projectText(dir)).toBe(before);
  });

  it.each([
    [
      ['--check', '--restore', 'AGENTS.md'],
      '--restore: "AGENTS.md": cannot go with --check, which writes nothing',
    ],
    [['--restore', '../outside.md'], '--restore: "../outside.md": is refused: it '],
    [
      ['--restore', 'docs/other.md'],
      '--restore: "docs/other.md": is no path the kit writes with this config',
    ],
  ])('refuses update %j, and writes nothing', async (args, problem) => {
    const dir = await initialisedProject();
    const before = projectText(dir);
    const result = await runUpdate(dir, ['--yes', ...args]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(problem);
    expect(projectText(dir)).toBe(before);
  });
});
