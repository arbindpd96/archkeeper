import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { initialisedProject, runUpdate, UNASKED_QUESTION } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, configure, edit, GUARD_BASH_MATCHER, LOCK, NEXT, read, SETTINGS } from './update-helpers.js';

const GUARD_BASH = path.join(TEST_BRAND.hookDir, 'guard-bash.mjs');
const RESTORE = `run update --restore ${SETTINGS} to put it back, or name it in options.safety.optOut in ${CONFIG} to leave it out on purpose`;

describe('update warns on every run about each safety gap (#40, ADR-0014)', () => {
  it('names each deny rule and guard the user deleted, which update never adds back', async () => {
    const dir = await initialisedProject();
    edit(dir, SETTINGS, (text) => text.replace('      "Bash(rm -rf:*)",\n', ''));
    for (const run of [1, 2]) {
      const result = await runUpdate(dir, ['--yes']);
      expect(result.code, `run ${String(run)}`).toBe(0);
      expect(result.stderr).toContain(
        `Warning: the safety deny rule Bash(rm -rf:*) is in removed[] of ${LOCK}, so update never adds it back; ${RESTORE}\n`,
      );
    }
    expect(read(dir, SETTINGS)).not.toContain('"Bash(rm -rf:*)"');
  });

  it('names no gap that optOut names, and none while the settings hold every rule and guard', async () => {
    const dir = await initialisedProject();
    expect((await runUpdate(dir, ['--yes'])).stderr).toBe('');
    edit(dir, SETTINGS, (text) => text.replace('      "Bash(rm -rf:*)",\n', ''));
    configure(dir, { options: { safety: { optOut: ['Bash(rm -rf:*)'] } } });
    const first = await runUpdate(dir, ['--yes']);
    expect(first.code).toBe(0);
    expect(first.stderr).toBe(
      `Warning: optOut in ${CONFIG} leaves out safety: Bash(rm -rf:*), so update removes these protections for everyone who runs update with this config\n`,
    );
    expect((await runUpdate(dir, ['--yes'])).stderr).toBe('');
  });
});

describe('update warns about guards the settings turn off or change (#40, ADR-0014)', () => {
  it('names each guard while a merged settings file sets disableAllHooks', async () => {
    const dir = await initialisedProject();
    edit(dir, SETTINGS, (text) => text.replace('{\n', '{\n  "disableAllHooks": true,\n'));
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).toBe(0);
    for (const guard of ['guard-bash', 'guard-secrets']) {
      expect(result.stderr).toContain(
        `Warning: ${SETTINGS} sets disableAllHooks, so the safety guard ${guard} never runs; remove that setting, or name the guard in options.safety.optOut in ${CONFIG} to leave it out on purpose\n`,
      );
    }
  });

  it('names a guard whose registration the user changed so it may never fire', async () => {
    const dir = await initialisedProject();
    edit(dir, SETTINGS, (text) => text.replace(GUARD_BASH_MATCHER, '"matcher": "Nothing"'));
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(
      `Warning: ${SETTINGS} registers the safety guard guard-bash otherwise than we write it, so it may never run; undo that change, or delete that registration and run update --restore ${SETTINGS}; to turn the guard off on purpose, name it in options.safety.optOut in ${CONFIG}, which also stops update from updating its bundle\n`,
    );
  });
});

describe('update asks about the guards it would take out, defaulting to no (#40)', () => {
  it('asks before it removes the guards a config leaves out, and a no writes nothing', async () => {
    const dir = await initialisedProject();
    configure(dir, { modules: { remove: ['safety'] } });
    const before = projectText(dir);
    const result = await runUpdate(dir, [], { interactive: true, answers: [false] });
    expect(result.asked).toEqual(['Continue without safety?']);
    expect(result.defaults).toEqual([false]);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('Stopped. Nothing was written.');
    expect(result.stderr).toContain(
      `modules.remove in ${CONFIG} leaves out safety, so update removes the guards and deny rules it installed that you did not change`,
    );
    expect(projectText(dir)).toBe(before);
    const removed = await runUpdate(dir, ['--yes']);
    expect(removed.code).toBe(0);
    expect(existsSync(path.join(dir, GUARD_BASH))).toBe(false);
    expect(read(dir, SETTINGS)).not.toContain('Bash(rm -rf:*)');
    expect(removed.stdout).toContain(
      `  removes   ${SETTINGS} permissions.deny Bash(rm -rf:*): the kit no longer writes it; unchanged since the kit wrote it, so it is removed\n`,
    );
  });

  it('asks before it takes out what a new optOut entry names, defaulting to no', async () => {
    const dir = await initialisedProject();
    configure(dir, { options: { safety: { optOut: ['guard-bash'] } } });
    const result = await runUpdate(dir, [], { interactive: true, answers: [false] });
    expect(result.asked).toEqual(['Continue without safety: guard-bash?']);
    expect(result.defaults).toEqual([false]);
    expect(result.stdout).toContain('No longer stopped here: dangerous commands.');
    expect(result.stderr).toContain(
      `optOut in ${CONFIG} leaves out safety: guard-bash, so update removes these protections`,
    );
    expect(existsSync(path.join(dir, GUARD_BASH))).toBe(true);
  });
});

describe("update checks init's warnings about what the hooks would run (#37, #38, #40)", () => {
  it('warns about commands the config sets, and asks before it writes, defaulting to no', async () => {
    const dir = await initialisedProject();
    edit(dir, CONFIG, (text) =>
      text.replace('"linters": [', '"commands": [["echo", "edited"]],\n      "linters": ['),
    );
    const commands = `commands in ${CONFIG} run "echo edited" after each edit Claude makes, without asking`;
    const quiet = await runUpdate(dir, [], { interactive: true });
    expect([quiet.code, quiet.asked]).toEqual([0, []]);
    expect(quiet.stderr).toContain(commands);
    const dry = await runUpdate(dir, ['--dry-run'], { ...NEXT, interactive: true });
    expect([dry.code, dry.asked, dry.stderr.includes(commands)]).toEqual([0, [], true]);
    const asked = await runUpdate(dir, [], { ...NEXT, interactive: true, answers: [false] });
    expect(asked.asked).toEqual([UNASKED_QUESTION]);
    expect(asked.defaults).toEqual([false]);
    expect(asked.code).toBe(1);
    expect(asked.stdout).toContain(
      `"echo edited"\n     When  each time Claude edits a file\n     From  ${CONFIG}\n`,
    );
    expect(asked.stderr, 'a no leaves the installed hook running').toContain(commands);
    const yes = await runUpdate(dir, [], { ...NEXT, interactive: true, answers: [true, 'yes'] });
    expect(yes.asked).toEqual([UNASKED_QUESTION, expect.stringContaining('Update these files?')]);
    expect(yes.code).toBe(0);
  });

  it('warns about tools git tracks in node_modules, and about the sandbox, as init does', async () => {
    const dir = await initialisedProject();
    writeFiles(dir, { '.claude/settings.local.json': '{ "sandbox": { "enabled": true } }\n' });
    const result = await runUpdate(dir, ['--yes'], { shipped: ['node_modules'] });
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(
      'git tracks files in node_modules/, so format-on-edit would run tools this repository ships rather than ones you installed',
    );
    expect(result.stderr).toContain(
      "Claude Code's sandbox is on in .claude/settings.local.json, but hooks run outside it",
    );
  });
});
