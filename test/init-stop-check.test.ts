import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixtureCopy, tempDir, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { runInit, unfolded } from './init-helpers.js';
import { npxLine } from '../src/core/command-words.js';
import { TEST_BRAND } from './kit-fixtures.js';

const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const question = (command: string): string => `Run ${command} each time Claude wants to stop?`;
const NO_TEST_COMMAND =
  '--stop-check: found no test command: no package.json test script that exits on its own, and no pytest';

/** A project whose package.json has this test script, and prettier, so medium and full have format-on-edit. */
function withTestScript(test: string): string {
  const dir = tempDir();
  const manifest = { scripts: { test }, devDependencies: { prettier: '^3.0.0' } };
  writeFiles(dir, { 'package.json': JSON.stringify(manifest) });
  return dir;
}
const step = (command: string): string =>
  `The stop check runs "${command}" before Claude stops (checks.stop in ${CONFIG}).`;

const OFF = 'The stop check is off, since no test command that ends by itself was found.';

interface Summary {
  readonly plan: readonly { readonly ops: readonly { readonly kind: string }[] }[];
}

function stopCheckOf(dir: string): unknown {
  const config = JSON.parse(readFileSync(path.join(dir, CONFIG), 'utf8')) as {
    options?: Record<string, unknown>;
  };
  return config.options?.['stop-check'];
}

function writeConfig(dir: string, stop: readonly string[]): void {
  const options = { 'stop-check': { 'checks.stop': stop } };
  writeFiles(dir, { [CONFIG]: `${JSON.stringify({ preset: 'full', options }, null, 2)}\n` });
}

describe('init asks to turn on the stop check in full (#38, ADR-0015)', () => {
  it('asks after the preset, showing the exact command and defaulting to no, and records a yes', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, [], { interactive: true, answers: ['full', true, true] });
    expect(result.code).toBe(0);
    expect(result.asked[1]).toBe(question('npm run test'));
    expect(result.defaults[1]).toBe(false);
    expect(result.transcript.indexOf(`[? ${question('npm run test')}]`)).toBeLessThan(
      result.transcript.indexOf('your own lines stay as they are'),
    );
    expect(stopCheckOf(dir)).toEqual({ 'checks.stop': ['npm', 'run', 'test'] });
    expect(unfolded(result.stdout)).toContain(step('npm run test'));
  });

  it('records a no as an empty command, says nothing of it, and asks nothing on the next init', async () => {
    const { dir } = fixtureCopy('py-app');
    const result = await runInit(dir, [], { interactive: true, answers: ['full', false, true] });
    expect(result.asked[1]).toBe(question('pytest'));
    expect(stopCheckOf(dir)).toEqual({ 'checks.stop': [] });
    expect(result.stdout).not.toContain('The stop check');
    const again = await runInit(dir, [], { interactive: true });
    expect([again.code, again.asked]).toEqual([0, []]);
  });

  it.each([
    ['the npm test script on a mixed project', [], 'npm run test'],
    ['pytest where Python is the stack in effect', ['--stack', 'python'], 'pytest'],
  ])('proposes %s', async (_name, args, command) => {
    const { dir } = fixtureCopy('mixed');
    const result = await runInit(dir, args, { interactive: true, answers: ['full', true, true] });
    expect(result.asked[1]).toBe(question(command));
    expect(stopCheckOf(dir)).toEqual({ 'checks.stop': command.split(' ') });
  });

  it('never asks with the medium preset, which has no stop check', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, [], { interactive: true, answers: ['medium', true] });
    expect(result.asked).toHaveLength(2);
    expect(result.asked[1]).toBe('Write these files?');
  });

  it('asks nothing where it detects no test command, and offers no --stop-check at the end', async () => {
    const dir = tempDir();
    writeFiles(dir, { 'package.json': JSON.stringify({ devDependencies: { prettier: '^3.0.0' } }) });
    const result = await runInit(dir, [], { interactive: true, answers: ['full', true] });
    expect(result.asked.slice(1)).toEqual(['Write these files?']);
    expect(unfolded(result.stdout)).toContain(OFF);
    expect(result.stdout).not.toContain('--stop-check');
  });

  it.each([
    [
      'whole, where the config has no options',
      {},
      / Add this in \S+, with your command: ("options": .+ \} \})/u,
    ],
    [
      'under the options that are there',
      { 'package.json': '{ "devDependencies": { "prettier": "^3.0.0" } }' },
      / Add this under "options" in \S+, with your command: ("stop-check": .+? \})/u,
    ],
  ])('shows what to paste, %s, and it works as it stands', async (_, files, shown) => {
    const dir = tempDir();
    writeFiles(dir, files);
    const first = await runInit(dir, ['--yes', '--preset', 'full'], { interactive: true });
    const line = shown.exec(unfolded(first.stdout))?.[1] ?? '';
    const before = readFileSync(path.join(dir, CONFIG), 'utf8');
    const into = line.startsWith('"options"') ? '{' : '"options": {';
    writeFiles(dir, { [CONFIG]: before.replace(into, `${into} ${line},`) });
    expect(stopCheckOf(dir)).toEqual({ 'checks.stop': ['make', 'test'] });
    const again = await runInit(dir, ['--yes', '--parts', '+knowledge'], { interactive: true });
    expect(again.stdout + again.stderr).not.toContain('The stop check is off');
  });

  it("asks nothing in a Yarn Plug'n'Play project, which leaves no node_modules for npm to run the script from", async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { '.pnp.cjs': '' });
    const result = await runInit(dir, [], { interactive: true, answers: ['full', true] });
    expect(result.asked.slice(1)).toEqual(['Write these files?']);
    expect(unfolded(result.stdout)).toContain(OFF);
  });

  it.each(['react-scripts test', 'ng test', 'jest --watch'])(
    'asks nothing where the test script, %j, starts a watcher that never exits',
    async (script) => {
      const result = await runInit(withTestScript(script), [], {
        interactive: true,
        answers: ['full', true],
      });
      expect(result.asked.slice(1)).toEqual(['Write these files?']);
      expect(unfolded(result.stdout)).toContain(OFF);
    },
  );

  it('proposes pytest on a mixed project whose npm test script starts a watcher', async () => {
    const { dir } = fixtureCopy('mixed');
    const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    const scripts = { ...manifest.scripts, test: 'jest --watchAll' };
    writeFiles(dir, { 'package.json': JSON.stringify({ ...manifest, scripts }) });
    const result = await runInit(dir, [], { interactive: true, answers: ['full', true, true] });
    expect(result.asked[1]).toBe(question('pytest'));
    expect(stopCheckOf(dir)).toEqual({ 'checks.stop': ['pytest'] });
  });

  it('writes nothing when the question is cancelled', async () => {
    const { dir } = fixtureCopy('ts-app');
    const before = projectText(dir);
    const result = await runInit(dir, [], { interactive: true, answers: ['full', undefined] });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('Stopped. Nothing was written.');
    expect(projectText(dir)).toBe(before);
  });
});

describe('init sets the stop check in a scripted run only with --stop-check (#38)', () => {
  it('leaves checks.stop unset without the flag, and says under Next steps that the check is off', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, ['--yes', '--preset', 'full']);
    expect(result.code).toBe(0);
    expect(stopCheckOf(dir)).toBeUndefined();
    expect(result.stdout).not.toContain('The stop check runs');
    expect(result.stdout).toContain(
      `\n  3. The stop check is off. Turn it on with ${npxLine('setup', '--stop-check')}.\n`,
    );
  });

  it('records the detected command with the flag, and a second init plans no change', async () => {
    const { dir } = fixtureCopy('py-app');
    const result = await runInit(dir, ['--yes', '--preset', 'full', '--stop-check']);
    expect(result.code).toBe(0);
    expect(stopCheckOf(dir)).toEqual({ 'checks.stop': ['pytest'] });
    expect(result.stdout).toContain(step('pytest'));
    const before = projectText(dir);
    const again = await runInit(dir, ['--json', '--stop-check']);
    const { plan } = JSON.parse(again.stdout) as Summary;
    expect(plan.flatMap((entry) => entry.ops).filter((op) => op.kind !== 'skip')).toEqual([]);
    expect(projectText(dir)).toBe(before);
  });

  it('turns on a check an earlier no turned off', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeConfig(dir, []);
    expect((await runInit(dir, ['--yes', '--stop-check'])).code).toBe(0);
    expect(stopCheckOf(dir)).toEqual({ 'checks.stop': ['npm', 'run', 'test'] });
  });

  it('keeps a command the config already runs, saying it is not the detected one', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeConfig(dir, ['vitest', 'run']);
    const result = await runInit(dir, ['--yes', '--stop-check']);
    expect(result.code).toBe(0);
    expect(stopCheckOf(dir)).toEqual({ 'checks.stop': ['vitest', 'run'] });
    expect(result.stderr).toContain(
      `--stop-check keeps "vitest run" from checks.stop in ${CONFIG}, not the detected "npm run test"`,
    );
  });

  it('refuses the flag with a preset that has no stop check, naming where its command lives', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, ['--yes', '--stop-check']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      '--stop-check: needs the stop-check module, which only the full preset has',
    );
    expect(result.stderr).toContain(
      `pass --preset full or --parts +stop-check; checks.stop under options.stop-check in ${CONFIG} holds its command`,
    );
  });

  it('refuses the flag where it detects no test command, naming the option to set', async () => {
    const dir = tempDir();
    writeFiles(dir, { 'package.json': JSON.stringify({ devDependencies: { prettier: '^3.0.0' } }) });
    const result = await runInit(dir, ['--yes', '--preset', 'full', '--stop-check']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(NO_TEST_COMMAND);
    expect(result.stderr).toContain(`set checks.stop under options.stop-check in ${CONFIG} to yours`);
  });

  const PYTEST = {
    'pyproject.toml': '[project]\nname = "app"\n\n[dependency-groups]\ndev = ["pytest>=8.3"]\n',
  };
  const TEST_SCRIPT = { 'package.json': '{"scripts":{"test":"vitest run"}}' };

  it.each([
    ['ts', '"pytest" is for Python', 'ts,python', PYTEST],
    ['python', '"npm run test" is for TypeScript/JavaScript', 'ts,python', TEST_SCRIPT],
    ['none', '"npm run test" is for TypeScript/JavaScript', 'ts', TEST_SCRIPT],
    [
      'none',
      '"npm run test" and "pytest" are for TypeScript/JavaScript and Python',
      'ts,python',
      { ...TEST_SCRIPT, ...PYTEST },
    ],
  ])(
    'refuses the flag with --stack %s where the detected %s, naming the stacks to pass',
    async (stack, found, flag, files) => {
      const dir = tempDir();
      writeFiles(dir, {
        'package.json': JSON.stringify({ devDependencies: { prettier: '^3.0.0' } }),
        ...files,
      });
      const result = await runInit(dir, ['--yes', '--preset', 'full', '--stop-check', '--stack', stack]);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain(
        `--stop-check: found no test command: the detected ${found}, which --stack or the config's stack leaves out`,
      );
      expect(result.stderr).toContain(
        `pass --stack ${flag}, or set checks.stop under options.stop-check in ${CONFIG}`,
      );
    },
  );

  it("refuses the flag in a Yarn Plug'n'Play project, naming the linker that lets npm run the test script", async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { '.pnp.cjs': '' });
    const result = await runInit(dir, ['--yes', '--preset', 'full', '--stop-check']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      "--stop-check: found no test command: Yarn Plug'n'Play installs no node_modules for npm to run the test script from, and no pytest",
    );
    expect(result.stderr).toContain('set nodeLinker: node-modules in .yarnrc.yml and run yarn install');
  });

  it('refuses the flag where the only test script starts a watcher', async () => {
    const result = await runInit(withTestScript('react-scripts test'), [
      '--yes',
      '--preset',
      'full',
      '--stop-check',
    ]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(NO_TEST_COMMAND);
  });
});

describe('init says where git cannot list the changes the stop check runs on (#38)', () => {
  const RUNS_NOTHING = 'the stop check runs only on changes git lists';

  it.each([
    ['not-a-repo', 'run git init and commit first'],
    ['ignored', 'stop ignoring it and commit it first'],
    ['unknown', 'check that git is installed and works here'],
    ['filters', 'check the filter and remote entries in its .git/config'],
  ] as const)(
    'warns when --stop-check turns it on where git says %s, and records it all the same',
    async (git, fix) => {
      const { dir } = fixtureCopy('py-app');
      const result = await runInit(dir, ['--yes', '--preset', 'full', '--stop-check'], { git });
      expect(result.code).toBe(0);
      expect(result.stderr).toContain(
        `${RUNS_NOTHING}, and git cannot list them in ${dir}, so it runs nothing there; ${fix}.`,
      );
      expect(stopCheckOf(dir)).toEqual({ 'checks.stop': ['pytest'] });
    },
  );

  it('warns after a yes in a folder that is no git repository, and not after a no', async () => {
    const answers = (turnOn: boolean): boolean[] => [turnOn, true, true];
    const yes = fixtureCopy('py-app').dir;
    const no = fixtureCopy('py-app').dir;
    const setup = { interactive: true, git: 'not-a-repo' } as const;
    const said = await runInit(yes, [], { ...setup, answers: ['full', ...answers(true)] });
    const quiet = await runInit(no, [], { ...setup, answers: ['full', ...answers(false)] });
    expect([said.code, quiet.code]).toEqual([0, 0]);
    expect(said.stderr).toContain(RUNS_NOTHING);
    expect(quiet.stderr).not.toContain(RUNS_NOTHING);
  });

  it.each(['clean', 'dirty'] as const)('says nothing of it in a repository git calls %s', async (git) => {
    const { dir } = fixtureCopy('py-app');
    const result = await runInit(dir, ['--yes', '--preset', 'full', '--stop-check'], { git });
    expect(result.code).toBe(0);
    expect(result.stderr).not.toContain(RUNS_NOTHING);
  });
});
