import { chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { specKitFor } from '../src/cli/spec-kit.js';
import { fakeBin, realTemp, stubEnv, writeFiles } from './helpers.js';
import { KIT } from './init-helpers.js';

const { commands, knownGood } = KIT.compose.specKit;
const [INSTALL = '', SET_UP = ''] = commands;
const SHORT = { install: 300, setUp: 300, ask: 5000 };

/** The options table as Spec Kit 1.2.1 prints it, after an example that names each flag as well. */
const HELP = String.raw`cat <<'END'
 Examples:
     specify init --here --force --integration claude
╭─ Options ──────────────────────────────────────────╮
│ --here                       Use the current folder │
│ --force                      Skip confirmation      │
│ --integration          TEXT  The agent to use       │
│ --integration-options  TEXT  Options for the agent  │
╰─────────────────────────────────────────────────────╯
END`;
/** What Spec Kit 1.2.1 prints in a folder that is not empty when nobody can answer: its question, then the error. */
const REFUSAL =
  "printf 'Do you want to continue? [y/N]: Error: Current directory is not empty. Re-run with --force to merge.\\n'; exit 1";

interface Machine {
  readonly root: string;
  readonly home: string;
  /** Each start, as the program, its folder and its arguments. */
  readonly runs: () => string[];
}

/** A machine with a stand-in `uv` on PATH and a stand-in `specify` where that `uv` says it puts programs. */
function machine(setUp = 'exit 0', how: { readonly help?: string; readonly uv?: string } = {}): Machine {
  const log = path.join(realTemp(), 'log');
  const note = (name: string): string => `#!/bin/sh\necho "${name}|$PWD|$*|$PYTHONPATH" >> '${log}'\n`;
  const tools = fakeBin(
    'specify',
    `${note('specify')}case "$*" in *--help) ${how.help ?? HELP}\nexit 0;; esac\n${setUp}\n`,
  );
  const uv = `${note('uv')}case "$*" in "tool dir --bin") echo '${tools}'; exit 0;; esac\n${how.uv ?? 'exit 0'}\n`;
  stubEnv('PATH', `${fakeBin('uv', uv)}${path.delimiter}/usr/bin${path.delimiter}/bin`);
  return {
    root: realTemp(),
    home: realTemp(),
    runs: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []),
  };
}

function setUps({ runs }: Machine): string[] {
  return runs().filter((run) => run.startsWith('specify|') && !run.includes('--help'));
}

describe.runIf(process.platform !== 'win32')('Spec Kit, with stand-ins for uv and specify', () => {
  it('runs exactly the commands init shows, pinned, and only specify init in the project', () => {
    const here = machine();
    const specKit = specKitFor(here.root, here.home);
    expect(specKit.installCli(knownGood.version)).toBeUndefined();
    expect(specKit.setUp(false)).toBeUndefined();
    expect(here.runs()).toEqual([
      `uv|${here.home}|${INSTALL.replace(/^uv /, '')}|`,
      `uv|${here.home}|tool dir --bin|`,
      `specify|${here.home}|init --help|`,
      `specify|${here.root}|${SET_UP.replace(/^specify /, '')}|`,
    ]);
  });

  it('passes --force only when told to', () => {
    const here = machine();
    specKitFor(here.root, here.home).setUp(true);
    expect(setUps(here)).toEqual([`specify|${here.root}|${SET_UP.replace(/^specify /, '')} --force|`]);
  });

  it('starts nothing to find out whether Spec Kit or uv is there', () => {
    const here = machine();
    const specKit = specKitFor(here.root, here.home);
    expect([specKit.isSetUp(), specKit.hasUv()]).toEqual([false, true]);
    writeFiles(here.root, { '.specify': 'a file counts too' });
    expect(specKit.isSetUp()).toBe(true);
    expect(here.runs()).toEqual([]);
  });

  it.each([
    ['--here', false],
    ['--integration', false],
    ['--force', true],
  ])('sets nothing up when the help has no option %s, though an example names it', (flag, force) => {
    const row = new RegExp(`│ ${flag} .*\n`);
    const here = machine('exit 0', { help: HELP.replace(row, '') });
    const problem = specKitFor(here.root, here.home).setUp(force);
    expect(problem).toEqual({ reason: `this version of specify init has no ${flag}`, refused: false });
    expect(setUps(here)).toEqual([]);
  });

  it('says that Spec Kit refused, with its reason, only where --force could help', () => {
    const here = machine(REFUSAL);
    const specKit = specKitFor(here.root, here.home);
    const reason = 'Current directory is not empty. Re-run with --force to merge.';
    expect(specKit.setUp(false)).toEqual({ reason, refused: true });
    expect(specKit.setUp(true)).toEqual({ reason, refused: false });
    const old = machine(REFUSAL, { help: HELP.replace(/│ --force .*\n/, '') });
    expect(specKitFor(old.root, old.home).setUp(false)?.refused).toBe(false);
  });

  it('finds the reason in a box, before the advice that follows it', () => {
    const box =
      "printf '╭─ Agent Detection Error ─╮\\n│ claude not found │\\n│ Tip: skip this │\\n╰───╯\\n'; exit 1";
    const here = machine(box);
    const problem = specKitFor(here.root, here.home).setUp(false);
    expect(problem).toEqual({ reason: 'claude not found', refused: false });
  });

  it('gives the reason when uv fails or does not finish in time', () => {
    const failing = machine('exit 0', { uv: "echo 'error: no network' >&2; exit 2" });
    expect(specKitFor(failing.root, failing.home).installCli('1.2.1')).toBe('error: no network');
    const slow = machine('exit 0', { uv: 'while :; do :; done' });
    expect(specKitFor(slow.root, slow.home, SHORT).installCli('1.2.1')).toMatch(
      /^uv did not finish in time, .* may still be running$/,
    );
  });

  it('stops waiting for specify init at its time limit, and does not call that a refusal', () => {
    const here = machine("echo 'try --force'; while :; do :; done");
    const problem = specKitFor(here.root, here.home, SHORT).setUp(false);
    expect(problem?.reason).toMatch(/^specify did not finish in time/);
    expect(problem?.refused).toBe(false);
  });

  it('never starts a uv or a specify from the project or the repository around it', () => {
    const here = machine();
    const outer = realTemp({ 'bin/uv': '', 'packages/app/a.txt': '' });
    const log = path.join(realTemp(), 'planted');
    const planted = `#!/bin/sh\necho planted >> '${log}'\necho '${outer}/bin'\n`;
    writeFiles(outer, { 'bin/uv': planted, 'bin/specify': planted });
    chmodSync(path.join(outer, 'bin/uv'), 0o755);
    chmodSync(path.join(outer, 'bin/specify'), 0o755);
    mkdirSync(path.join(outer, '.git'));
    const app = path.join(outer, 'packages/app');
    stubEnv('PATH', path.join(outer, 'bin'));
    const only = specKitFor(app, here.home);
    expect(only.hasUv()).toBe(false);
    expect(only.installCli('1.2.1')).toMatch(/^no uv program was found/);
    const uv = fakeBin('uv', `#!/bin/sh\necho '${outer}/bin'\n`);
    stubEnv('PATH', `${uv}${path.delimiter}/bin`);
    expect(specKitFor(app, here.home).setUp(false)?.reason).toMatch(/^no specify program was found/);
    expect(existsSync(log)).toBe(false);
  });

  it('keeps Python from loading modules out of the project', () => {
    stubEnv('PYTHONPATH', '.');
    const here = machine();
    specKitFor(here.root, here.home).setUp(false);
    expect(setUps(here)).toEqual([expect.stringMatching(/\|$/)]);
  });
});
