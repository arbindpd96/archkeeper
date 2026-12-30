import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { fixtureCopy, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { runInit } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const SETTINGS = '.claude/settings.json';
const GUARD_BASH = `${TEST_BRAND.hookDir}/guard-bash.mjs`;
const WARNING = 'leaves out safety: Bash(rm -rf:*), safety: guard-bash';
const OPEN_HOOKS = ['memory-stop.mjs', 'pre-compact.mjs', 'proof-stop.mjs', 'session-start.mjs'];

interface Settings {
  readonly permissions?: { readonly deny?: readonly string[] };
  readonly hooks?: { readonly PreToolUse?: readonly unknown[] };
}

function settingsOf(dir: string): Settings {
  return parse(readFileSync(path.join(dir, SETTINGS), 'utf8')) as Settings;
}

// The config holds its compose choice, so a run on a terminal asks only what the optOut entries raise.
function configWith(optOut: readonly string[]): string {
  const compose = { superpowers: false, specKit: false };
  return `${JSON.stringify({ version: 1, preset: 'small', options: { safety: { optOut } }, compose }, null, 2)}\n`;
}

describe('init with the safety optOut option (#33, ADR-0014)', () => {
  it('writes neither an opted-out rule nor an opted-out guard, and warns the first time', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [CONFIG]: configWith(['Bash(rm -rf:*)', 'guard-bash']) });
    const result = await runInit(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(WARNING);
    expect(settingsOf(dir).permissions?.deny).not.toContain('Bash(rm -rf:*)');
    expect(settingsOf(dir).hooks?.PreToolUse).toHaveLength(1);
    expect(existsSync(path.join(dir, GUARD_BASH))).toBe(false);
  });

  it('does not warn again once the lock records the optOut, and changes nothing', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [CONFIG]: configWith(['Bash(rm -rf:*)']) });
    await runInit(dir, ['--yes']);
    const before = projectText(dir);
    const again = await runInit(dir, ['--yes']);
    expect(again.stderr).toBe('');
    expect(again.stdout).toContain('Nothing to change');
    expect(projectText(dir)).toBe(before);
  });

  it('removes the entries the kit wrote once the config opts out of them, warning once', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--preset', 'small']);
    expect(settingsOf(dir).permissions?.deny).toContain('Bash(rm -rf:*)');
    writeFileSync(path.join(dir, CONFIG), configWith(['Bash(rm -rf:*)', 'guard-bash']));
    const opted = await runInit(dir, ['--yes']);
    expect(opted.stderr).toContain(WARNING);
    expect(settingsOf(dir).permissions?.deny).not.toContain('Bash(rm -rf:*)');
    expect(existsSync(path.join(dir, GUARD_BASH))).toBe(false);
    expect((await runInit(dir, ['--yes'])).stderr).toBe('');
  });

  it('keeps a rule the user changed, though the config opts out of it', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--preset', 'small']);
    const file = path.join(dir, SETTINGS);
    writeFileSync(file, readFileSync(file, 'utf8').replace('"Bash(rm -rf:*)"', '"Bash(rm -rf /:*)"'));
    writeFileSync(path.join(dir, CONFIG), configWith(['Bash(rm -rf:*)']));
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    expect(settingsOf(dir).permissions?.deny).toContain('Bash(rm -rf /:*)');
    const before = projectText(dir);
    const again = await runInit(dir, ['--yes']);
    expect(again.stderr).toBe('');
    expect(again.stdout).toContain('Nothing to change');
    expect(projectText(dir)).toBe(before);
  });

  it('keeps a guard registration the user changed and the bundle it runs, then neither warns nor asks', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--preset', 'small']);
    const file = path.join(dir, SETTINGS);
    writeFileSync(file, readFileSync(file, 'utf8').replace(/(guard-bash\.mjs"[^}]*"timeout": )10/, '$130'));
    expect(readFileSync(file, 'utf8')).toContain('"timeout": 30');
    writeFileSync(path.join(dir, CONFIG), configWith(['guard-bash']));
    const bundle = readFileSync(path.join(dir, GUARD_BASH), 'utf8');
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    expect(readFileSync(file, 'utf8')).toMatch(/guard-bash\.mjs"[^}]*"timeout": 30/);
    expect(readFileSync(path.join(dir, GUARD_BASH), 'utf8')).toBe(bundle);
    const before = projectText(dir);
    const again = await runInit(dir, [], { interactive: true, answers: [true] });
    expect(again.asked).not.toContain('Continue without safety: guard-bash?');
    expect(again.stderr).toBe('');
    expect(projectText(dir)).toBe(before);
  });

  it('asks on a terminal the first time, writing nothing on a no', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [CONFIG]: configWith(['guard-secrets']) });
    const result = await runInit(dir, [], { interactive: true, answers: [false] });
    expect(result.asked).toEqual(['Continue without safety: guard-secrets?']);
    expect(result.code).toBe(1);
    expect(existsSync(path.join(dir, 'CLAUDE.md'))).toBe(false);
  });

  it('warns about an entry that names no rule or guard of the module, with the names it takes', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [CONFIG]: configWith(['Bash(rm -rf *)']) });
    const result = await runInit(dir, ['--yes']);
    expect(result.stderr).toContain('options.safety.optOut: "Bash(rm -rf *)" names none of this module');
    expect(result.stderr).toContain('use one of: Read(**/.env), ');
    expect(settingsOf(dir).permissions?.deny).toContain('Bash(rm -rf:*)');
  });
});

describe('init with the safety module left out (#33)', () => {
  it('writes no deny rule, guard or safety block, only the memory and format-on-edit hooks', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--modules', '-safety'])).code).toBe(0);
    expect(settingsOf(dir).permissions).toBeUndefined();
    expect(settingsOf(dir).hooks?.PreToolUse).toBeUndefined();
    const hooks = readdirSync(path.join(dir, TEST_BRAND.hookDir)).sort();
    expect(hooks).toEqual(['format-on-edit.mjs', ...OPEN_HOOKS]);
    expect(readFileSync(path.join(dir, 'AGENTS.md'), 'utf8')).not.toContain('Safety guards');
  });

  it('writes no settings or hook scripts at all once feature memory, proof and format-on-edit are left out too', async () => {
    const { dir } = fixtureCopy('ts-app');
    const modules = '-safety,-feature-memory,-proof,-format-on-edit';
    expect((await runInit(dir, ['--yes', '--modules', modules])).code).toBe(0);
    expect(existsSync(path.join(dir, SETTINGS))).toBe(false);
    expect(existsSync(path.join(dir, TEST_BRAND.hookDir))).toBe(false);
  });
});
