import { copyFileSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { fixtureCopy, runCliProcess, tempDir, withEnv } from './helpers.js';
import { projectText } from './install-helpers.js';
import { runInit, runUninstall, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, changesIn, dropBases, edit, NEXT, read, reportOf } from './update-helpers.js';

const OPTIONS = /,\n {2}"options": \{[^]*\n {2}\}/;

async function initialised(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

async function checked(dir: string, setup = {}): Promise<{ code: number; stdout: string }> {
  const before = projectText(dir);
  const result = await runUpdate(dir, ['--check'], setup);
  expect(projectText(dir)).toBe(before);
  return result;
}

describe('update --check (#40)', () => {
  it('exits 0 and says so when the project matches the kit', async () => {
    const result = await checked(await initialised());
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('\nCheck: nothing to change.\n');
  });

  it('exits 1 and writes nothing when a kit change would write anything', async () => {
    const result = await checked(await initialised(), NEXT);
    expect(result.code).toBe(1);
    expect(result.stdout).toMatch(/\nCheck: update would change \d+ paths\.\n/);
  });

  it('exits 1 when only the lock would change, as when a newer kit renders the same files', async () => {
    const dir = await initialised();
    edit(dir, CONFIG, (text) => text.replace(/"\$schema": "[^"]+"/, '"$schema": "./config.schema.json"'));
    const result = await checked(dir, { version: '1.0.1' });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('\n  and the lock\n');
    expect(result.stdout).toContain('Check: update would change 1 path.');
  });

  it('exits 1 when only the config would change, as when it records format-on-edit tools', async () => {
    const dir = await initialised();
    edit(dir, CONFIG, (text) => text.replace(OPTIONS, ''));
    const result = await checked(dir);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain(`\n  and ${CONFIG}\n`);
  });

  it('exits 2 while a sidecar waits for review, then 1 for the lock once it is deleted, then 0', async () => {
    const dir = await initialised();
    edit(dir, 'AGENTS.md', (text) => text.replace('Think before coding.', 'Think hard before coding.'));
    dropBases(dir);
    expect((await runUpdate(dir, ['--yes'], NEXT)).code).toBe(2);
    const waiting = await checked(dir, NEXT);
    expect(waiting.code).toBe(2);
    expect(waiting.stdout).toContain(
      `Check: nothing to change, but 1 sidecar waits for review:\n  AGENTS.md${TEST_BRAND.sidecarSuffix}\n`,
    );
    unlinkSync(path.join(dir, `AGENTS.md${TEST_BRAND.sidecarSuffix}`));
    expect((await checked(dir, NEXT)).code).toBe(1);
    expect((await runUpdate(dir, ['--yes'], NEXT)).code).toBe(0);
    expect((await checked(dir, NEXT)).code).toBe(0);
  });
});

describe('update --dry-run and --json (#40)', () => {
  it('prints a unified diff of each file it would write, and writes nothing', async () => {
    const dir = await initialised();
    const before = projectText(dir);
    const result = await runUpdate(dir, ['--dry-run'], NEXT);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('--- a/AGENTS.md\n+++ b/AGENTS.md\n');
    expect(result.stdout).toContain('\n-## Principles\n+## Principles for every change\n');
    expect(result.stdout).toContain('\nDry run: nothing was written.\n');
    expect(projectText(dir)).toBe(before);
  });

  it('prints one JSON line the shipped report schema describes, for a run, a check and a dry run', async () => {
    const dir = await initialised();
    const check = reportOf((await runUpdate(dir, ['--json', '--check'], NEXT)).stdout);
    expect(check).toMatchObject({
      check: true,
      applied: null,
      exitCode: 1,
      kit: { from: '1.0.0', to: '1.1.0' },
    });
    const dry = reportOf((await runUpdate(dir, ['--json', '--dry-run'], NEXT)).stdout);
    expect(dry).toMatchObject({ dryRun: true, applied: null, exitCode: 0 });
    const run = reportOf((await runUpdate(dir, ['--json', '--yes'], NEXT)).stdout);
    expect(run).toMatchObject({
      command: 'update',
      preset: 'medium',
      stack: ['ts'],
      restore: null,
      exitCode: 0,
    });
    expect(run.applied?.changed).toBe(true);
    expect(changesIn(run)).toContain('replaceBlock AGENTS.md agent-rules');
    expect(run.config).toEqual({ path: CONFIG, changed: true });
    expect(run.nextSteps).toEqual([
      'Restart Claude Code so it loads the new instructions, settings and hooks.',
    ]);
  });
});

describe('update without a terminal (#40, #43)', () => {
  it('needs --yes to write in a scripted run, names it, and writes nothing', async () => {
    const dir = await initialised();
    const before = projectText(dir);
    for (const args of [[], ['--json']]) {
      const result = await runUpdate(dir, args, NEXT);
      expect(result.code).toBe(1);
      expect(result.asked).toEqual([]);
      expect(result.stderr).toContain('update: needs a yes to write');
      expect(result.stderr).toContain(
        'Try: pass --yes to apply the plan, or --dry-run to see it without writing',
      );
    }
    expect(projectText(dir)).toBe(before);
  });

  it('never waits on a prompt with stdin closed: without --yes it exits 1 at once, with --yes it applies', () => {
    const { dir } = fixtureCopy('ts-app');
    const env = withEnv({ CI: '' });
    expect(runCliProcess(['init', '--cwd', dir, '--yes'], { env, timeoutMs: 20_000 }).status).toBe(0);
    const config = path.join(BRAND.stateDir, 'config.json');
    edit(dir, config, (text) => text.replace('"preset": "medium"', '"preset": "small"'));
    const asked = runCliProcess(['update', '--cwd', dir], { env, timeoutMs: 20_000 });
    expect(asked.status).toBe(1);
    expect(asked.stderr).toContain('--yes');
    expect(existsSync(path.join(dir, '.claude/skills/why'))).toBe(true);
    const applied = runCliProcess(['update', '--cwd', dir, '--yes'], { env, timeoutMs: 20_000 });
    expect(applied.stderr).not.toContain('Error:');
    expect(applied.status).toBe(0);
    expect(existsSync(path.join(dir, '.claude/skills/why'))).toBe(false);
    const lock = JSON.parse(read(dir, path.join(BRAND.stateDir, 'lock.json'))) as { modules: string[] };
    expect(lock.modules).toEqual([
      'base',
      'doctor-fix',
      'feature-memory',
      'permissions',
      'proof',
      'resolve',
      'safety',
    ]);
  });
});

describe('update --help', () => {
  it("states update's exit codes, --check's, --dry-run's, --restore's and --json's among them", async () => {
    const result = await runUpdate(tempDir(), ['--help']);
    expect(result.code).toBe(0);
    const help = result.stdout.replaceAll('\n', ' ');
    expect(help).toContain(
      'With --check it writes nothing, and exits 1 when it would change anything, else 2 while a sidecar or a conflict waits, else 0.',
    );
    expect(help).toContain(
      'With --dry-run, or a --restore with nothing to put back, it writes nothing and exits 0.',
    );
    expect(help).toContain(
      'With --json it prints one line, and none on an error, whose message goes to stderr.',
    );
    expect(help).toContain("2 done with something to review; a command's --help says what.");
  });

  it("states uninstall's exit codes, --json's among them", async () => {
    const result = await runUninstall(tempDir(), ['--help']);
    expect(result.code).toBe(0);
    const help = result.stdout.replaceAll('\n', ' ');
    expect(help).toContain('and 2 when it kept what it lists as kept or left, such as a file you changed.');
    expect(help).toContain(
      'With --json it prints one line, and none on an error, whose message goes to stderr.',
    );
  });
});

describe('update and the base blobs no lock entry references (#40, ADR-0014)', () => {
  it('counts such a blob as a change for --check, and removes it, even when nothing else changes', async () => {
    const dir = await initialised();
    const base = path.join(dir, TEST_BRAND.stateDir, 'base');
    const [blob = ''] = readdirSync(base);
    const stale = 'f'.repeat(64);
    copyFileSync(path.join(base, blob), path.join(base, stale));
    const check = await runUpdate(dir, ['--check']);
    expect(check.code).toBe(1);
    expect(check.stdout).toContain('Check: update would change 1 path.');
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(existsSync(path.join(base, stale))).toBe(false);
    expect(existsSync(path.join(base, blob))).toBe(true);
    expect(result.stdout).toContain('\nDone.');
    expect(result.stdout).not.toContain('Restart Claude Code');
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
  });
});
