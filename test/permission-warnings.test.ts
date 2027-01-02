import { readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { NoVersion } from '../src/cli/doctor-programs.js';
import { fixtureCopy } from './helpers.js';
import { runDoctor, runInit, runModules, runUpdate, unfolded } from './init-helpers.js';
import { configure, read, SETTINGS } from './update-helpers.js';

const TEAM = 'strict applies to everyone who uses this project: each person needs Node.js';
const KEPT = 'the ask rules of the strict preset stay in .claude/settings.json until you run update';
const IGNORED = 'options.permissions.preset is strict, but modules.remove leaves out the permissions module';
const STRICT = { options: { permissions: { preset: 'strict' } } };
const IGNORED_CONFIG = { ...STRICT, modules: { add: [], remove: ['permissions'] } };

async function projectAndWarnings(...args: string[]): Promise<{ dir: string; stderr: string }> {
  const { dir } = fixtureCopy('ts-app');
  const { code, stderr } = await runInit(dir, ['--yes', ...args]);
  expect(code, stderr).toBe(0);
  return { dir, stderr };
}

async function doctorSays(dir: string, node: string | NoVersion = '99.0.0'): Promise<string> {
  const programs = {
    version: (name: string) => (name === 'node' ? node : '99.0.0'),
    selfTest: () => 0,
  };
  return (await runDoctor(dir, [], { programs })).stdout.replaceAll(/\s+/g, ' ');
}

describe('a run that turns strict on', () => {
  it('says once that it binds the whole team, from init', async () => {
    const { dir, stderr } = await projectAndWarnings('--permissions', 'strict');
    expect(stderr).toContain(TEAM);
    expect(stderr).toContain('Claude Code 2.1.295 or later');
    expect((await runInit(dir, ['--yes'])).stderr).not.toContain(TEAM);
    expect((await runUpdate(dir, ['--yes'])).stderr).not.toContain(TEAM);
  });

  it('says so from update, and again when init turns it back on after normal', async () => {
    const { dir, stderr } = await projectAndWarnings();
    expect(stderr).not.toContain(TEAM);
    configure(dir, STRICT);
    expect((await runUpdate(dir, ['--yes'])).stderr).toContain(TEAM);
    expect((await runInit(dir, ['--yes', '--permissions', 'normal'])).stderr).not.toContain(TEAM);
    expect((await runInit(dir, ['--yes', '--permissions', 'strict'])).stderr).toContain(TEAM);
  });

  it.each([[], ['--verbose']])('says so in a row of update where a person reads it, %j', async (...args) => {
    const { dir } = await projectAndWarnings();
    configure(dir, STRICT);
    const person = { interactive: true } as const;
    const restored = await runUpdate(dir, ['--yes', '--restore', 'AGENTS.md'], person);
    expect(restored.stdout + restored.stderr).not.toContain('for everyone who uses this project');
    const { stdout, stderr } = await runUpdate(dir, ['--yes', ...args], person);
    expect(unfolded(stdout)).toContain(
      'Strict for everyone who uses this project: each person needs Node.js',
    );
    expect(stderr).toBe('');
  });
});

describe('the auto mode text (ADR-0023, section 3)', () => {
  const STEP = /Add it to ~\/\.claude\/settings\.json yourself\. .+ that list already: (\{.+\})$/m;
  const snippetOf = (stdout: string): unknown => JSON.parse(STEP.exec(stdout)?.[1] ?? 'null') as unknown;

  it('is one rule after the built-in ones, with no allow and no environment entry', async () => {
    const { dir } = fixtureCopy('ts-app');
    const { stdout } = await runInit(dir, ['--yes', '--permissions', 'strict']);
    expect(snippetOf(stdout)).toEqual({
      autoMode: { soft_deny: ['$defaults', expect.stringContaining('needs an explicit request')] },
    });
  });

  it('promises nothing about pushes, and keeps the rules a person already has', async () => {
    const { dir } = fixtureCopy('ts-app');
    const { stdout } = await runInit(dir, ['--yes', '--permissions', 'strict']);
    expect(stdout).toContain(
      "it is no guarantee, and pushes to the project's own repository may still go through",
    );
    expect(stdout).toContain(
      "If your settings already have an autoMode section, don't paste a second one: add its soft_deny list there, " +
        'or only the second entry if you have that list already',
    );
  });

  it('is printed by the run that turns strict on, never by another, and never written', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes'])).stdout).not.toContain('autoMode');
    configure(dir, STRICT);
    expect((await runUpdate(dir, ['--dry-run'])).stdout).not.toContain('autoMode');
    expect(snippetOf((await runUpdate(dir, ['--yes'])).stdout)).not.toBeNull();
    expect((await runUpdate(dir, ['--yes'])).stdout).not.toContain('autoMode');
    const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) =>
      entry.isFile(),
    );
    expect(files.length).toBeGreaterThan(20);
    for (const { parentPath, name } of files) {
      expect(readFileSync(path.join(parentPath, name), 'utf8'), name).not.toContain('soft_deny');
    }
  });

  it('is in the steps of --json too', async () => {
    const { dir } = fixtureCopy('ts-app');
    const { stdout } = await runInit(dir, ['--yes', '--json', '--permissions', 'strict']);
    const { nextSteps } = JSON.parse(stdout) as { nextSteps: string[] };
    expect(nextSteps.filter((step) => STEP.test(step))).toHaveLength(1);
  });
});

describe('init --permissions normal in a strict project', () => {
  it('takes onFailure off both guards, keeps the ask rules and says so until update', async () => {
    const { dir } = await projectAndWarnings('--permissions', 'strict');
    expect(read(dir, SETTINGS).match(/"onFailure": "block"/g)).toHaveLength(2);
    const switched = await runInit(dir, ['--yes', '--permissions', 'normal']);
    expect(switched.stderr).toContain(KEPT);
    expect(read(dir, SETTINGS)).not.toContain('onFailure');
    expect(read(dir, SETTINGS)).toContain('Bash(git push *)');
    expect((await runUpdate(dir, ['--yes'])).stderr).not.toContain(KEPT);
    expect(read(dir, SETTINGS)).not.toContain('Bash(git push *)');
    expect((await runInit(dir, ['--yes'])).stderr).not.toContain(KEPT);
  });
});

describe('a strict config that leaves the permissions module out', () => {
  it('is reported by update, init and doctor', async () => {
    const { dir } = await projectAndWarnings('--permissions', 'strict');
    configure(dir, IGNORED_CONFIG);
    const updated = await runUpdate(dir, ['--yes']);
    expect(updated.code).toBe(0);
    expect(updated.stderr).toContain(IGNORED);
    expect(updated.stderr).toContain('parts on permissions, or delete the option');
    expect((await runInit(dir, ['--yes'])).stderr).toContain(IGNORED);
    expect(await doctorSays(dir)).toContain(IGNORED);
  });

  it('is reported by modules disable, and gone after modules enable', async () => {
    const { dir } = await projectAndWarnings('--permissions', 'strict');
    expect((await runModules(dir, ['disable', 'permissions', '--yes'])).stderr).toContain(IGNORED);
    const enabled = await runModules(dir, ['enable', 'permissions', '--yes']);
    expect(enabled.stderr).not.toContain(IGNORED);
    expect(enabled.stderr).toContain(TEAM);
    expect(await doctorSays(dir)).not.toContain(IGNORED);
  });

  it('is no finding while the config says normal', async () => {
    const { dir } = await projectAndWarnings('--modules', '-permissions');
    expect(await doctorSays(dir)).not.toContain('options.permissions.preset');
  });
});

describe('doctor on a guard that cannot run', () => {
  const GOES_ON = 'goes on without a hook that fails';

  it.each([
    ['strict', '2.1.295 or later refuses every shell command and every edit', GOES_ON],
    ['normal', GOES_ON, 'refuses every'],
  ])('says for %s what a missing node means', async (preset, says, never) => {
    const { dir } = await projectAndWarnings('--permissions', preset);
    const said = await doctorSays(dir, { without: 'none' });
    expect(said).toContain('node is not on PATH');
    expect(said).toContain(says);
    expect(said).not.toContain(never);
  });

  it.each([
    ['strict', '2.1.295 or later refuses every call this guard checks', GOES_ON],
    ['normal', GOES_ON, 'refuses every'],
  ])('says for %s what a guard whose file is gone means', async (preset, says, never) => {
    const { dir } = await projectAndWarnings('--permissions', preset);
    const script = /[^"]*\/(\.claude\/hooks\/[^"]*guard-bash\.mjs)/.exec(read(dir, SETTINGS))?.[1] ?? '';
    rmSync(path.join(dir, script));
    const said = await doctorSays(dir);
    expect(said).toContain('the settings run this hook, but the file is gone');
    expect(said).toContain(says);
    expect(said).not.toContain(never);
  });
});
