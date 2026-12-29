import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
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
    expect(problem).toEqual({
      reason: `this version of specify init has no ${flag}`,
      refused: false,
      ran: false,
    });
    expect(setUps(here)).toEqual([]);
  });

  it('says that Spec Kit refused, with its reason, only where --force could help', () => {
    const here = machine(REFUSAL);
    const specKit = specKitFor(here.root, here.home);
    const reason = 'Current directory is not empty. Re-run with --force to merge.';
    expect(specKit.setUp(false)).toEqual({ reason, refused: true, ran: true });
    expect(specKit.setUp(true)).toEqual({ reason, refused: false, ran: true });
    const old = machine(REFUSAL, { help: HELP.replace(/│ --force .*\n/, '') });
    expect(specKitFor(old.root, old.home).setUp(false)?.refused).toBe(false);
  });

  it('finds the reason in a box, before the advice that follows it', () => {
    const box =
      "printf '╭─ Agent Detection Error ─╮\\n│ claude not found │\\n│ Tip: skip this │\\n╰───╯\\n'; exit 1";
    const here = machine(box);
    const problem = specKitFor(here.root, here.home).setUp(false);
    expect(problem).toEqual({ reason: 'claude not found', refused: false, ran: true });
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
    expect(problem).toMatchObject({ refused: false, ran: true });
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
    expect(only.installCli('1.2.1')).toBe('no uv program outside this project was found on PATH');
    const uv = fakeBin('uv', `#!/bin/sh\necho '${outer}/bin'\n`);
    stubEnv('PATH', `${uv}${path.delimiter}/bin`);
    const reason = specKitFor(app, here.home).setUp(false)?.reason;
    expect(reason).toBe(`no specify program outside this project was found in "${outer}/bin"`.slice(0, 200));
    expect(existsSync(log)).toBe(false);
  });

  it('says when uv does not name its folder, and keeps the reason short when it names a long one', () => {
    const here = machine();
    const reasonFor = (folder: string): string | undefined => {
      stubEnv('PATH', `${fakeBin('uv', `#!/bin/sh\necho '${folder}'\n`)}${path.delimiter}/bin`);
      return specKitFor(here.root, here.home).setUp(false)?.reason;
    };
    expect(reasonFor('')).toBe('uv did not say where it puts programs');
    expect(reasonFor(`/${'long/'.repeat(100)}`)).toHaveLength(200);
  });

  it('takes a program that prints a few MB for one that worked', () => {
    const here = machine('exit 0', { uv: 'head -c 3000000 /dev/zero; exit 0' });
    expect(specKitFor(here.root, here.home).installCli('1.2.1')).toBeUndefined();
  });

  it.each(['PYTHONPATH', 'PYTHONHOME', 'PYTHONSTARTUP'])('keeps %s from specify', (name) => {
    stubEnv(name, '.');
    const here = machine(`echo "Error: [$${name}]"; exit 1`);
    expect(specKitFor(here.root, here.home).setUp(false)?.reason).toBe('[]');
  });

  it.each(['UV_PYTHON', 'UV_CONFIG_FILE', 'UV_WORKING_DIR', 'UV_PROJECT', 'VIRTUAL_ENV'])(
    'keeps %s from uv only when it leads into the project or the repository around it',
    (name) => {
      const here = machine('exit 0', { uv: `echo "[$${name}]"; exit 1` });
      const outer = realTemp({ 'packages/app/a.txt': '' });
      mkdirSync(path.join(outer, '.git'));
      const link = path.join(here.home, 'link');
      symlinkSync(outer, link);
      const given = (value: string): string | undefined => {
        stubEnv(name, value);
        return specKitFor(path.join(outer, 'packages/app'), here.home).installCli('1.2.1');
      };
      const ended = 'uv ended with exit code 1';
      expect([outer, path.join(outer, 'x'), link].map(given)).toEqual([ended, ended, ended]);
      expect(given('/opt/mine')).toBe('[/opt/mine]');
    },
  );
});

// Windows makes a junction without any right of its own; elsewhere the type is ignored and this is a plain link.
describe('Spec Kit and a junction in the project', () => {
  it.each(['.specify', '.claude', '.claude/skills', '.claude/skills/speckit-plan'])(
    'finds one at %s',
    (place) => {
      const root = realTemp();
      mkdirSync(path.dirname(path.join(root, place)), { recursive: true });
      symlinkSync(realTemp(), path.join(root, place), 'junction');
      expect(specKitFor(root, realTemp()).unsafe()).toMatch(/ is a link, and Spec Kit would write/);
    },
  );
});

describe.runIf(process.platform !== 'win32')('Spec Kit and links in the project', () => {
  const SKILL = '.claude/skills/speckit-plan';

  it.each([
    '.specify',
    '.claude',
    '.claude/skills',
    SKILL,
    '.claude/skills/SpecKit-plan',
    `${SKILL}/SKILL.md`,
    `${SKILL}/deep/er/file`,
  ])('starts no specify init, with or without --force, where %s is a link', (place) => {
    const here = machine();
    const target = realTemp({ 'file.txt': 'mine' });
    mkdirSync(path.dirname(path.join(here.root, place)), { recursive: true });
    symlinkSync(target, path.join(here.root, place));
    const specKit = specKitFor(here.root, here.home);
    const reason = `"${place}" is a link, and Spec Kit would write to where it leads`;
    expect(specKit.unsafe()).toBe(reason);
    expect([false, true].map((force) => specKit.setUp(force)?.reason)).toEqual([reason, reason]);
    expect(setUps(here)).toEqual([]);
  });

  it('takes a link that leads nowhere for one too', () => {
    const here = machine();
    writeFiles(here.root, { [`${SKILL}/a.md`]: '' });
    symlinkSync('/no/such/place', path.join(here.root, SKILL, 'SKILL.md'));
    expect(specKitFor(here.root, here.home).unsafe()).toMatch(/SKILL\.md" is a link/);
  });

  it('finds a link that came after the first try, before --force', () => {
    const here = machine(REFUSAL);
    const specKit = specKitFor(here.root, here.home);
    expect(specKit.setUp(false)?.refused).toBe(true);
    symlinkSync(realTemp(), path.join(here.root, '.claude'));
    expect(specKit.setUp(true)?.reason).toMatch(/^"\.claude" is a link/);
    expect(setUps(here)).toHaveLength(1);
  });

  it('starts nothing when it cannot look', () => {
    const here = machine();
    writeFiles(here.root, { '.claude/skills': 'a file' });
    expect(specKitFor(here.root, here.home).unsafe()).toBe('.claude/skills could not be checked for links');
  });

  it('minds no link of another skill, and no project without links', () => {
    const here = machine();
    writeFiles(here.root, { [`${SKILL}/SKILL.md`]: '' });
    symlinkSync(realTemp(), path.join(here.root, '.claude/skills/mine'));
    const specKit = specKitFor(here.root, here.home);
    expect([specKit.unsafe(), specKit.setUp(false)]).toEqual([undefined, undefined]);
  });
});
