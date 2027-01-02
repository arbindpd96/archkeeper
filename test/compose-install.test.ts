import { chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { claudePlugins } from '../src/cli/compose-install.js';
import type { SpecKit } from '../src/cli/spec-kit.js';
import { fakeBin, fixtureCopy, realTemp, REPO_ROOT, stubEnv, writeFiles } from './helpers.js';
import { type InitSetup, KIT, runInit, unfolded } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const POSIX = process.platform !== 'win32';
const [COMMAND = ''] = KIT.compose.superpowers.commands;
const PLUGIN = 'superpowers@claude-plugins-official';
const BY_HAND = `To add it, run: ${COMMAND}`;
const LAST_CHECKED = `the last one checked, ${KIT.compose.superpowers.knownGood.version}`;
const PLAN_LINE =
  'Superpowers: installed after the files are written, unless you have it already. ' +
  `It is downloaded, and its version may differ from ${LAST_CHECKED}.`;
const RECORD = 'plugins/installed_plugins.json';
const SETTINGS = '.claude/settings.json';

interface Json {
  readonly superpowers: string | null;
  readonly nextSteps: readonly string[];
  readonly plan: readonly { readonly ops: readonly { readonly kind: string }[] }[];
}

/** A stand-in `claude`, alone on PATH, that notes its folder and arguments in the log, then runs `body`. */
function standIn(body = 'exit 0'): string {
  const log = path.join(realTemp(), 'log');
  stubEnv('PATH', fakeBin('claude', `#!/bin/sh\necho "$PWD|$*|$PATH" >> '${log}'\n${body}\n`));
  return log;
}

function runsOf(log: string): string[] {
  return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
}

/** Plugins whose install is a spy, so a test sees whether init asked for it. */
function spied(hasSuperpowers = false, problem?: string): { install: () => unknown; setup: InitSetup } {
  const install = vi.fn(() => problem);
  const plugins = () => ({
    hasSuperpowers: () => hasSuperpowers,
    installed: () => undefined,
    installSuperpowers: install,
  });
  return { install, setup: { plugins } };
}

function recordOf(installs: unknown): Record<string, string> {
  return { [RECORD]: JSON.stringify({ version: 2, plugins: { [PLUGIN]: installs } }) };
}

// The machine's own settings would point the lookup at a real folder.
beforeEach(() => {
  stubEnv('CLAUDE_CODE_PLUGIN_CACHE_DIR', '');
  stubEnv('CLAUDE_CONFIG_DIR', realTemp());
});

const ONE = ['--with', 'superpowers'];
const BOTH = ['--with', 'superpowers,speckit'];

describe('init installs Superpowers only after a clear yes (ADR-0008, ADR-0018)', () => {
  it('asks after writing, naming what, from where and the exact command, and defaults to no', async () => {
    const { install, setup } = spied();
    const answers = ['medium', true, false];
    const ran = await runInit(fixtureCopy('ts-app').dir, ONE, { ...setup, interactive: true, answers });
    const question = ran.asked.at(-1) ?? '';
    expect(question).toMatch(/^Install Superpowers now\?/);
    for (const part of [COMMAND, 'obra/superpowers on GitHub', 'marketplace', 'hooks', SETTINGS]) {
      expect(question).toContain(part);
    }
    expect(ran.defaults.at(-1)).toBe(false);
    expect(ran.transcript).toContain('is ready.');
    expect(ran.transcript.indexOf('is ready.')).toBeLessThan(
      ran.transcript.indexOf('[? Install Superpowers'),
    );
    expect(ran.code).toBe(0);
    expect(ran.stdout).toContain(`Add Superpowers:\n     ${COMMAND}\n`);
    expect(install).not.toHaveBeenCalled();
  });

  it.each([
    ['--yes alone', ['--yes'], {}],
    ['--with in a script', ['--yes', '--with', 'superpowers'], {}],
    ['--json', ['--json', '--yes', '--with', 'superpowers'], { interactive: true }],
    ['--yes on a terminal', ['--yes', '--with', 'superpowers'], { interactive: true }],
    ['--dry-run', ['--dry-run', '--install-superpowers'], {}],
    ['Ctrl+C at the question', BOTH, { interactive: true, answers: ['medium', true, undefined] }],
    ['a no to the plan', ['--install-superpowers'], { interactive: true, answers: ['medium', false] }],
  ] satisfies [string, string[], InitSetup][])('installs nothing with %s', async (_name, args, how) => {
    const { install, setup } = spied();
    await runInit(fixtureCopy('ts-app').dir, args, { ...setup, ...how });
    expect(install).not.toHaveBeenCalled();
  });

  it('never asks because of a choice the config brought, and prints the command as before', async () => {
    const { dir } = fixtureCopy('ts-app');
    const config = JSON.stringify({ preset: 'medium', compose: { superpowers: true } });
    writeFiles(dir, { [`${TEST_BRAND.stateDir}/config.json`]: config });
    const { install, setup } = spied();
    const ran = await runInit(dir, [], { ...setup, interactive: true, answers: [true] });
    expect(ran.asked).toEqual(['Write these files?']);
    expect(ran.stdout).toContain(`Add Superpowers:\n     ${COMMAND}\n`);
    expect(install).not.toHaveBeenCalled();
  });

  it('installs after a yes, and leaves the command out of the next steps', async () => {
    const { install, setup } = spied();
    const answers = ['medium', true, true];
    const ran = await runInit(fixtureCopy('ts-app').dir, BOTH, { ...setup, interactive: true, answers });
    expect(ran.code).toBe(0);
    expect(install).toHaveBeenCalledTimes(1);
    expect(ran.stdout).toContain('Superpowers is installed. Restart Claude Code to load it.');
    expect(ran.stdout).not.toContain('Add Superpowers:');
    expect(ran.stdout).toContain('Add Spec Kit:');
  });

  it('takes --install-superpowers as the yes, records the choice and keeps the Spec Kit one', async () => {
    const { dir } = fixtureCopy('ts-app');
    const { install, setup } = spied();
    await runInit(dir, ['--yes', '--with', 'speckit'], setup);
    const ran = await runInit(dir, ['--json', '--yes', '--install-superpowers'], setup);
    expect(ran.code).toBe(0);
    expect(install).toHaveBeenCalledTimes(1);
    expect(JSON.parse(ran.stdout)).toMatchObject({
      compose: { superpowers: true, specKit: true },
      superpowers: 'installed',
    });
  });

  it('says in the question that the version may differ from the last one checked', async () => {
    const answers = ['medium', true, true];
    const how = { ...spied().setup, interactive: true, answers };
    const ran = await runInit(fixtureCopy('ts-app').dir, ONE, how);
    expect(ran.asked.at(-1)).toContain(`The version may differ from ${LAST_CHECKED}`);
    expect(ran.stdout).not.toContain(PLAN_LINE);
  });

  it.each([
    ['a dry run', ['--dry-run'], {}, 'Dry run: nothing was written.'],
    ['--yes', ['--yes'], {}, 'Done.'],
    ['a terminal', [], { interactive: true, answers: ['medium', true] }, '[? Write these files?'],
  ] satisfies [string, string[], InitSetup, string][])(
    'names the download of --install-superpowers in the plan, before anything is written, with %s',
    async (_name, args, how, next) => {
      const flags = [...args, '--install-superpowers'];
      const ran = await runInit(fixtureCopy('ts-app').dir, flags, { ...spied().setup, ...how });
      const transcript = unfolded(ran.transcript);
      expect(transcript.split(PLAN_LINE)).toHaveLength(2);
      expect(transcript).toContain(next);
      expect(transcript.indexOf(PLAN_LINE)).toBeLessThan(transcript.indexOf(next));
    },
  );

  it('says so and starts nothing when it is installed already', async () => {
    const { install, setup } = spied(true);
    const ran = await runInit(fixtureCopy('ts-app').dir, ['--yes', '--install-superpowers'], setup);
    expect(ran.stdout).toContain('Superpowers is already installed.');
    expect(ran.stdout).not.toContain('Add Superpowers:');
    expect(install).not.toHaveBeenCalled();
  });

  it('ends well after a failure, with one line that has the command to run by hand', async () => {
    const { setup } = spied(false, "error: unknown option '--scope'");
    const ran = await runInit(fixtureCopy('ts-app').dir, ['--yes', '--install-superpowers'], setup);
    expect(ran.code).toBe(0);
    const lines = ran.stderr.split('\n').filter((line) => line.includes('Superpowers'));
    expect(lines).toEqual([
      `Warning: Installing Superpowers failed (error: unknown option '--scope'). ${BY_HAND}`,
    ]);
    expect(ran.stdout).toContain('Next steps:');
    expect(ran.stdout).not.toContain('Add Superpowers:');
  });
});

describe.runIf(POSIX)('the install, with a stand-in for claude', () => {
  it('starts no process without a yes', async () => {
    const log = standIn();
    const answers = ['medium', true, false];
    const setup: InitSetup = { plugins: claudePlugins, interactive: true, answers };
    await runInit(fixtureCopy('ts-app').dir, ONE, setup);
    await runInit(fixtureCopy('ts-app').dir, ['--yes', '--with', 'superpowers'], { plugins: claudePlugins });
    expect(runsOf(log)).toEqual([]);
  });

  it('runs exactly the command init shows, in the project, and never a claude the project ships', () => {
    const log = standIn();
    const trusted = process.env.PATH ?? '';
    const root = realTemp({ 'bin/claude': `#!/bin/sh\necho planted >> '${log}'\n` });
    chmodSync(path.join(root, 'bin/claude'), 0o755);
    stubEnv('PATH', [path.join(root, 'bin'), 'bin', trusted].join(path.delimiter));
    expect(claudePlugins(root, realTemp()).installSuperpowers()).toBeUndefined();
    expect(runsOf(log).map((line) => line.split('|'))).toEqual([
      [root, COMMAND.replace(/^claude /, ''), trusted],
    ]);
    stubEnv('PATH', path.join(root, 'bin'));
    expect(claudePlugins(root, realTemp()).installSuperpowers()).toMatch(/^no claude program outside/);
    expect(runsOf(log)).toHaveLength(1);
  });

  it("gives claude's last line as the reason, on one line, without colours, cut to 200 characters", () => {
    const reason = (body: string): string | undefined => {
      standIn(body);
      return claudePlugins(realTemp(), realTemp()).installSuperpowers();
    };
    expect(reason(String.raw`printf 'first\n\033[31mno network\033[0m\n\n' >&2; exit 1`)).toBe('no network');
    expect(reason('echo refused; exit 1')).toBe('refused');
    expect(reason('exit 7')).toBe('claude ended with exit code 7');
    expect(reason(`printf '%0500d' 0 >&2; exit 1`)).toHaveLength(200);
  });

  it('stops waiting at the time limit, and says that the install may still be running', () => {
    standIn('while :; do :; done');
    const problem = claudePlugins(realTemp(), realTemp(), 300).installSuperpowers();
    expect(problem).toMatch(
      /^claude did not finish in time, .* may still be running: check `claude plugin list`/,
    );
  });

  it('says so when claude could not start, where nothing can still be running', () => {
    stubEnv('PATH', fakeBin('claude', `#!${path.join(realTemp(), 'missing')}\n`));
    expect(claudePlugins(realTemp(), realTemp()).installSuperpowers()).toBe('claude could not start');
  });

  it('never starts a claude from the repository around the project', () => {
    const log = path.join(realTemp(), 'log');
    const outer = realTemp({
      'bin/claude': `#!/bin/sh\necho planted >> '${log}'\n`,
      'packages/app/a.txt': '',
    });
    chmodSync(path.join(outer, 'bin/claude'), 0o755);
    mkdirSync(path.join(outer, '.git'));
    stubEnv('PATH', path.join(outer, 'bin'));
    const problem = claudePlugins(path.join(outer, 'packages/app'), realTemp()).installSuperpowers();
    expect(problem).toMatch(/^no claude program outside/);
    expect(runsOf(log)).toEqual([]);
  });

  it('leaves a project that a second init finds nothing to change in', async () => {
    const { dir } = fixtureCopy('ts-app');
    const enable = `s.enabledPlugins = { '${PLUGIN}': true }`;
    const script = `const fs = require('node:fs'); const s = JSON.parse(fs.readFileSync('${SETTINGS}', 'utf8')); ${enable}; fs.writeFileSync('${SETTINGS}', JSON.stringify(s, null, 2));`;
    standIn(`'${process.execPath}' -e "${script}"`);
    const setup: InitSetup = { plugins: claudePlugins };
    const ran = await runInit(dir, ['--yes', '--install-superpowers'], setup);
    expect([ran.code, ran.stderr]).toEqual([0, '']);
    expect(readFileSync(path.join(dir, SETTINGS), 'utf8')).toContain(PLUGIN);
    const again = JSON.parse((await runInit(dir, ['--json'], setup)).stdout) as Json;
    expect(again.plan.flatMap((entry) => entry.ops).filter((op) => op.kind !== 'skip')).toEqual([]);
    expect([again.superpowers, again.nextSteps]).toEqual([null, []]);
  });
});

describe("Claude Code's record of installed plugins", () => {
  it('counts an install for the user or for this project, and nothing else', () => {
    const root = realTemp();
    const other = realTemp();
    const has = (installs: unknown): boolean => {
      stubEnv('CLAUDE_CONFIG_DIR', realTemp(recordOf(installs)));
      return claudePlugins(root, realTemp()).hasSuperpowers();
    };
    expect(has([{ scope: 'user' }])).toBe(true);
    expect(has([{ scope: 'project', projectPath: root }])).toBe(true);
    expect(has([{ scope: 'project', projectPath: other }])).toBe(false);
    for (const odd of [undefined, [], {}, 'yes', [null], [{ scope: 'project' }]]) {
      expect(has(odd)).toBe(false);
    }
  });

  it('is read from the home folder when the variables that move it are empty, never from the current one', () => {
    stubEnv('CLAUDE_CONFIG_DIR', '');
    const home = realTemp({ [`.claude/${RECORD}`]: recordOf([{ scope: 'user' }])[RECORD] ?? '' });
    expect(claudePlugins(realTemp(), home).hasSuperpowers()).toBe(true);
  });

  it('is read from the plugins folder that CLAUDE_CODE_PLUGIN_CACHE_DIR names', () => {
    const moved = realTemp(recordOf([{ scope: 'user' }]));
    stubEnv('CLAUDE_CODE_PLUGIN_CACHE_DIR', path.join(moved, 'plugins'));
    expect(claudePlugins(realTemp(), realTemp()).hasSuperpowers()).toBe(true);
  });

  it('is no install when it is missing or not JSON', () => {
    expect(claudePlugins(realTemp(), realTemp()).hasSuperpowers()).toBe(false);
    stubEnv('CLAUDE_CONFIG_DIR', realTemp({ [RECORD]: '{ broken' }));
    expect(claudePlugins(realTemp(), realTemp()).hasSuperpowers()).toBe(false);
  });
});

describe('compose.tape', () => {
  it('waits for texts that a run with a yes prints', async () => {
    const tape = readFileSync(path.join(REPO_ROOT, 'docs/media/tapes/compose.tape'), 'utf8');
    const waits = [...tape.matchAll(/^Wait\+Screen(?:@\d+s)? \/(.+)\/$/gm)].map(([, text = '']) => text);
    const answers = [true, true, true, true];
    const args = ['--preset', 'medium', '--with', 'superpowers,speckit'];
    const specKit = (): SpecKit => ({
      isSetUp: () => false,
      unsafe: () => undefined,
      hasUv: () => true,
      installCli: () => undefined,
      setUp: (force) => (force ? undefined : { reason: 'not empty', refused: true, ran: true }),
    });
    const ran = await runInit(fixtureCopy('ts-app').dir, args, {
      ...spied().setup,
      specKit,
      interactive: true,
      answers,
    });
    const places = waits.map((text) => ran.transcript.indexOf(text));
    expect(ran.asked).toHaveLength(4);
    expect(waits).toHaveLength(5);
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });
});
