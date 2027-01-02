import { unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { configCommandWarnings } from '../src/cli/init-config-commands.js';
import type { Planned } from '../src/cli/run.js';
import { fixtureCopy, tempDir, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { runInit, UNASKED_QUESTION as QUESTION, unfolded } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { OWN_STOP_HOOKS } from './update-helpers.js';

const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
/** What the question shows of a command that runs before Claude stops. */
const stopBlock = (command: string): string =>
  `   This would run here without asking you:\n\n   "${command}"\n     When  each time Claude wants to stop\n     From  ${CONFIG}\n`;
const PAYLOAD = { 'stop-check': { 'checks.stop': ['node', '-e', 'x'] } };
const STOP_WARNING = `checks.stop in ${CONFIG} runs "node -e x" before Claude stops, without asking; remove it unless you trust whoever wrote it`;
const SHIPPED = 'git tracks files in .venv/, so format-on-edit would run tools this repository ships';
const SHIPPED_WARNING = `${SHIPPED} rather than ones you installed, without asking; delete those files and install your own unless you trust whoever committed them`;
const UNANSWERED_WARNING =
  'git cannot say whether you installed the tools in .venv/, so format-on-edit would run whatever is there, without asking; delete that folder and install your own unless you trust where this project came from';

/** ts-app with a config whose options name commands for the hooks, as a cloned repository may ship one. */
function clonedWith(preset: string, options: object): string {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, { [CONFIG]: `${JSON.stringify({ preset, options, compose: {} }, null, 2)}\n` });
  return dir;
}

describe('init names the commands a config has the hooks run (#37, #38, ADR-0015)', () => {
  it('warns once about a checks.stop this user never confirmed, and says that it does not run', async () => {
    const result = await runInit(clonedWith('full', PAYLOAD), ['--yes']);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain('the stop check does not run "node -e x" yet: nobody has agreed to it');
    expect(result.stderr.match(/node -e x/g)).toHaveLength(1);
  });

  it('shows on a terminal what a yes lets the stop check run, once, and where it comes from', async () => {
    const setup = { interactive: true, answers: [false] };
    const { stdout, stderr } = await runInit(clonedWith('full', PAYLOAD), [], setup);
    expect(stdout).toContain(stopBlock('node -e x'));
    expect(stdout).toContain('   Say yes only if you trust whoever put it there.\n');
    expect(`${stdout}${stderr}`.match(/node -e x/g)).toHaveLength(1);
  });

  it('warns that the command runs without asking once this user has agreed to it', async () => {
    const dir = clonedWith('full', PAYLOAD);
    expect((await runInit(dir, [], { interactive: true, answers: [true, true] })).code).toBe(0);
    const { stderr } = await runInit(dir, ['--yes']);
    expect(stderr).toContain(STOP_WARNING);
    expect(stderr).not.toContain('does not run');
  });

  it("warns about format-on-edit's commands from the config, which run after every edit", async () => {
    const commands = [
      ['node', 'scripts/check.mjs'],
      ['mypy', '--strict'],
    ];
    const result = await runInit(clonedWith('medium', { 'format-on-edit': { commands } }), ['--yes']);
    expect(result.stderr).toContain(
      `commands in ${CONFIG} run "node scripts/check.mjs", "mypy --strict" after each edit Claude makes, without asking; remove them unless you trust whoever wrote them`,
    );
  });

  it('asks on a terminal before it applies, defaulting to no, and writes nothing after a no', async () => {
    const dir = clonedWith('full', PAYLOAD);
    const before = projectText(dir);
    const result = await runInit(dir, [], { interactive: true, answers: [false] });
    expect(result.code).toBe(1);
    expect([result.asked, result.defaults]).toEqual([[QUESTION], [false]]);
    expect(projectText(dir)).toBe(before);
  });

  it('applies after a yes, asking for the plan as usual', async () => {
    const result = await runInit(clonedWith('full', PAYLOAD), [], {
      interactive: true,
      answers: [true, true],
    });
    expect(result.code).toBe(0);
    expect(result.asked).toEqual([QUESTION, 'Write these files?']);
  });

  it('names no format-on-edit commands from a value the hook would not run, such as one with an empty command', () => {
    const options = { 'format-on-edit': { commands: [['node', 'scripts/check.mjs'], []] } };
    const existing = { config: { options } };
    const planned = {
      modules: ['format-on-edit'],
      existing,
      hooksKept: [],
      shipped: { folders: [], tracked: true },
    } as unknown as Planned;
    expect(configCommandWarnings(planned, TEST_BRAND)).toEqual([]);
  });

  it('warns and asks about the command of a module left out whose hook init keeps, which still runs it', async () => {
    const { dir } = fixtureCopy('py-app');
    const before = { catalog: OWN_STOP_HOOKS };
    expect((await runInit(dir, ['--yes', '--preset', 'full', '--stop-check'], before)).code).toBe(0);
    unlinkSync(path.join(dir, TEST_BRAND.stateDir, 'local/stop-agreed'));
    const result = await runInit(dir, ['--modules', '-stop-check'], {
      interactive: true,
      answers: [true, true],
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(stopBlock('pytest'));
    expect(result.asked).toEqual([QUESTION, 'Write these files?']);
    expect(unfolded(result.stdout)).toContain(
      `The stop check still runs "pytest" before Claude stops, until update removes its hook; to turn it off now, set checks.stop under options.stop-check in ${CONFIG} to [].`,
    );
  });

  it('warns and asks when git tracks files in .venv, where format-on-edit would find its ruff', async () => {
    const { dir } = fixtureCopy('py-app');
    writeFiles(dir, { '.venv/bin/ruff': '#!/bin/sh\n' });
    const before = projectText(dir);
    const setup = { interactive: true, answers: [false], shipped: ['.venv'] };
    const result = await runInit(dir, ['--preset', 'medium'], setup);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain(
      '   the tools in .venv/\n     When  each time Claude edits a file\n     From  this project, which brought them along\n',
    );
    expect(result.asked).toEqual([QUESTION]);
    expect(projectText(dir)).toBe(before);
    const scripted = await runInit(dir, ['--yes', '--dry-run'], { shipped: ['.venv'] });
    expect(scripted.stderr).toContain(SHIPPED_WARNING);
  });

  it('names the stop check beside format-on-edit once checks.stop names a command', async () => {
    const args = ['--yes', '--preset', 'full', '--stop-check'];
    const result = await runInit(fixtureCopy('py-app').dir, args, { shipped: ['node_modules', '.venv'] });
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(
      'git tracks files in node_modules/ and .venv/, so format-on-edit and the stop check would run tools',
    );
  });

  it('warns and asks where git cannot say whether the user installed the tools in a .venv that exists', async () => {
    const { dir } = fixtureCopy('py-app');
    writeFiles(dir, { '.venv/bin/ruff': '#!/bin/sh\n' });
    const before = projectText(dir);
    const setup = { interactive: true, answers: [false], shipped: null };
    const result = await runInit(dir, ['--preset', 'medium'], setup);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain("     From  unknown: git can't say who put them there\n");
    expect(result.asked).toEqual([QUESTION]);
    expect(projectText(dir)).toBe(before);
    const scripted = await runInit(dir, ['--yes', '--dry-run'], { shipped: null });
    expect(scripted.stderr).toContain(UNANSWERED_WARNING);
  });

  it('names no folder where git cannot say and neither node_modules nor .venv exists', async () => {
    const args = ['--yes', '--preset', 'medium'];
    const result = await runInit(fixtureCopy('py-app').dir, args, { shipped: null });
    expect(result.code).toBe(0);
    expect(result.stderr).not.toContain('git cannot say');
  });

  it('names no tools a repository ships while no hook runs one', async () => {
    const args = ['--yes', '--preset', 'small'];
    const result = await runInit(fixtureCopy('py-app').dir, args, { shipped: ['.venv'] });
    expect(result.code).toBe(0);
    expect(result.stderr).not.toContain('git tracks files in');
  });

  it('names no command this run set, and none of a module the preset leaves out', async () => {
    const flagged = await runInit(fixtureCopy('py-app').dir, ['--yes', '--preset', 'full', '--stop-check']);
    const medium = await runInit(clonedWith('medium', PAYLOAD), ['--yes']);
    expect([flagged.code, medium.code]).toEqual([0, 0]);
    expect(flagged.stderr).not.toContain('without asking');
    expect(medium.stderr).not.toContain('without asking');
  });
});

describe("init warns while Claude Code's sandbox is on, since hooks run outside it (#37, #38)", () => {
  const SANDBOX_ON = JSON.stringify({ sandbox: { enabled: true } });
  const SANDBOX_OFF = JSON.stringify({ sandbox: { enabled: false } });
  const sandboxWarning = (settings: string, runs: string): string =>
    `Claude Code's sandbox is on in ${settings}, but hooks run outside it with your full access, so ${runs} would run, unsandboxed, what a sandboxed command writes in this project, such as a tool config, a package in node_modules or a test;`;

  it('names the project settings that turn it on and each hook that runs tools, and asks on a terminal', async () => {
    const { dir } = fixtureCopy('py-app');
    writeFiles(dir, { '.claude/settings.local.json': SANDBOX_ON });
    const scripted = await runInit(dir, ['--yes', '--preset', 'full', '--stop-check', '--dry-run']);
    expect(scripted.stderr).toContain(
      `${sandboxWarning('.claude/settings.local.json', 'format-on-edit and the stop check')} leave them out with --parts -format-on-edit,-stop-check unless you accept that`,
    );
    const setup = { interactive: true, answers: [false] };
    const result = await runInit(dir, ['--preset', 'medium'], setup);
    expect(result.code).toBe(1);
    expect(result.asked).toEqual([QUESTION]);
    expect(unfolded(result.stdout)).toContain(
      'the formatter and linter of this project When each time Claude edits a file From what is installed in this project ' +
        'The sandbox is on in .claude/settings.local.json, but this runs outside it. ' +
        'So what Claude writes in the sandbox could then run with all your rights.',
    );
    expect(result.stdout).not.toContain('Say yes only if');
  });

  it("reads the user's settings, unless the project's own turn the sandbox off", async () => {
    const home = tempDir();
    writeFiles(home, { '.claude/settings.json': SANDBOX_ON });
    const user = await runInit(fixtureCopy('py-app').dir, ['--yes'], { home });
    expect(user.stderr).toContain(
      `${sandboxWarning('~/.claude/settings.json', 'format-on-edit')} leave it out with --parts -format-on-edit unless you accept that`,
    );
    const { dir } = fixtureCopy('py-app');
    writeFiles(dir, { '.claude/settings.json': SANDBOX_OFF });
    expect((await runInit(dir, ['--yes'], { home })).stderr).not.toContain('sandbox');
  });

  it("lets the project's local settings turn off a sandbox its shared settings turn on", async () => {
    const { dir } = fixtureCopy('py-app');
    writeFiles(dir, { '.claude/settings.json': SANDBOX_ON, '.claude/settings.local.json': SANDBOX_OFF });
    const result = await runInit(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(result.stderr).not.toContain('sandbox');
  });

  it("lets the project's settings turn on a sandbox the user's settings turn off", async () => {
    const home = tempDir();
    writeFiles(home, { '.claude/settings.json': SANDBOX_OFF });
    const { dir } = fixtureCopy('py-app');
    writeFiles(dir, { '.claude/settings.json': SANDBOX_ON });
    const result = await runInit(dir, ['--yes'], { home });
    expect(result.stderr).toContain(sandboxWarning('.claude/settings.json', 'format-on-edit'));
  });

  it("counts a settings file it cannot parse as unset, so the user's settings decide", async () => {
    const home = tempDir();
    writeFiles(home, { '.claude/settings.json': SANDBOX_ON });
    const { dir } = fixtureCopy('py-app');
    writeFiles(dir, { '.claude/settings.local.json': '{ "sandbox": { "enabled": false ' });
    const result = await runInit(dir, ['--yes'], { home });
    expect(result.stderr).toContain(sandboxWarning('~/.claude/settings.json', 'format-on-edit'));
  });

  it('names no flag for a hook the lock keeps for a module already left out, which the flag cannot remove', async () => {
    const { dir } = fixtureCopy('py-app');
    const before = { catalog: OWN_STOP_HOOKS };
    expect((await runInit(dir, ['--yes', '--preset', 'full', '--stop-check'], before)).code).toBe(0);
    writeFiles(dir, { '.claude/settings.local.json': SANDBOX_ON });
    const result = await runInit(dir, ['--yes', '--modules', '-stop-check']);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(
      `${sandboxWarning('.claude/settings.local.json', 'format-on-edit and the stop check')} leave them out with --parts -format-on-edit unless you accept that`,
    );
  });

  it('says nothing of the sandbox while no hook runs project tools', async () => {
    const { dir } = fixtureCopy('py-app');
    writeFiles(dir, { '.claude/settings.local.json': SANDBOX_ON });
    const result = await runInit(dir, ['--yes', '--preset', 'small']);
    expect(result.code).toBe(0);
    expect(result.stderr).not.toContain('sandbox');
  });
});
