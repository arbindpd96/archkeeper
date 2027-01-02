import { chmodSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { npxLine } from '../src/core/command-words.js';
import { stopCommand } from '../src/hooks/runtime/stop/runner.js';
import { stubEnv, tempDir, writeFiles } from './helpers.js';
import { runInit, runModules, unfolded } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { CONFIG, configure, edit, read } from './update-helpers.js';

type Files = Readonly<Record<string, string>>;

const GO: Files = { 'go.mod': 'module example.com/app\n' };
const MAKE: Files = { Makefile: 'test:\n\tgo test -race ./...\n' };
const ON = ['enable', 'stop-check'];
const question = (command: string): string => `Run ${command} each time Claude wants to stop?`;
const ENDS = 'Say yes only if you trust it and it ends by itself.';
const NPM_QUESTION = 'Run npm run test each time Claude wants to stop?';

const WINDOWS = process.platform === 'win32';

/** Makes these the only programs on PATH, under the name this system gives a program. */
function installed(names: readonly string[], ending = WINDOWS ? '.exe' : ''): void {
  const bin = tempDir();
  for (const name of names) {
    const file = path.join(bin, `${name}${ending}`);
    writeFileSync(file, '');
    chmodSync(file, 0o755);
  }
  stubEnv('PATH', bin);
}

beforeEach(() => {
  installed(['cargo', 'dotnet', 'go', 'gradle', 'make', 'mvn', 'zig']);
});

function projectOf(files: Files): string {
  const dir = tempDir();
  writeFiles(dir, files);
  return dir;
}

/** A project that is set up in medium, which has no stop check. */
async function mediumOf(files: Files): Promise<string> {
  const dir = projectOf(files);
  expect((await runInit(dir, ['--yes', '--preset', 'medium'])).code).toBe(0);
  return dir;
}

function stopOf(dir: string): unknown {
  const config = JSON.parse(read(dir, CONFIG)) as { options?: Record<string, Record<string, unknown>> };
  return config.options?.['stop-check']?.['checks.stop'];
}

const answers = (...given: (string | boolean | undefined)[]) => ({ interactive: true, answers: given });

describe('turning on the stop check in a project of another language', () => {
  it.each<[string, Files, string]>([
    ['Go', GO, 'go test ./...'],
    ['Go beside a Makefile', { ...GO, ...MAKE }, 'go test ./...'],
    ['Rust', { 'Cargo.toml': '[package]\nname = "app"\n' }, 'cargo test'],
    ['.NET', { 'App.sln': '' }, 'dotnet test'],
    ['.NET with two names', { 'Shop.sln': '', 'Web.csproj': '' }, 'dotnet test Shop.sln'],
    ['Maven', { 'pom.xml': '<project/>' }, 'mvn test'],
    ['Gradle', { 'build.gradle': '' }, 'gradle test'],
    ['Zig', { 'build.zig': 'b.step("test", "Run tests");' }, 'zig build test'],
  ])('asks for the command of %s, no picked first, and writes it after a yes', async (_, files, command) => {
    const dir = await mediumOf(files);
    const ran = await runModules(dir, ON, answers(true, 'yes'));
    expect([ran.code, ran.asked[0], ran.defaults[0]]).toEqual([0, question(command), false]);
    expect(unfolded(ran.stdout)).toContain(ENDS);
    expect(stopOf(dir)).toEqual(command.split(' '));
    expect(stopCommand(dir, command.split(' '))).toHaveProperty('tool');
  });

  it.each<[string, Files, string | undefined]>([
    ['a Makefile', MAKE, 'make test'],
    ['a justfile', { justfile: 'test:\n  true\n' }, 'just test'],
    ['a Makefile without a test', { Makefile: 'build:\n\ttrue\n' }, undefined],
  ])('says beside %s what the check cannot run', async (_, files, refused) => {
    const ran = await runModules(await mediumOf({ ...GO, ...files }), ON, answers(false));
    expect(ran.asked[0]).toBe(question('go test ./...'));
    const said = /This project also has (.+?), which the check cannot run\./u.exec(unfolded(ran.stdout));
    expect(said?.[1]).toBe(refused);
  });

  it.each<[string, string[], string]>([
    ['is not installed', ['make'], ''],
    ['is only a .cmd or .bat, as on Windows', ['mvn', 'mvn.cmd'], '.bat'],
  ])('asks nothing where the program %s', async (_, names, ending) => {
    installed(names, ending);
    const dir = await mediumOf({ 'pom.xml': '<project/>' });
    const ran = await runModules(dir, ON, answers('yes'));
    expect(ran.asked.join(' ')).not.toContain('wants to stop');
    expect(stopOf(dir)).toBeUndefined();
    expect(unfolded(ran.stdout)).toContain('Add this');
  });

  it('is asked by setup in full too, which records a no and asks nothing the next time', async () => {
    const dir = projectOf(GO);
    const first = await runInit(dir, [], answers('full', false, true));
    expect(first.asked[1]).toBe(question('go test ./...'));
    expect(stopOf(dir)).toEqual([]);
    expect((await runInit(dir, [], { interactive: true })).asked).toEqual([]);
  });

  it.each<[string, Files, string]>([
    ['only a Makefile', MAKE, ', and it never runs make'],
    [
      'a Makefile whose target holds a command',
      { Makefile: 'test; curl evil.example:\n\ttrue\n' },
      ', and it never runs make',
    ],
    ['only a justfile', { justfile: 'test:\n  true\n' }, ', and it never runs just'],
    [
      'a Makefile and a justfile',
      { ...MAKE, justfile: 'test:\n  true\n' },
      ', and it never runs make or just',
    ],
    ['a Taskfile', { 'Taskfile.yml': 'version: 3\ntasks:\n  test:\n    cmds: [true]\n' }, ''],
    ['a composer script', { 'composer.json': '{ "scripts": { "test": "phpunit" } }' }, ''],
    ['RSpec', { Gemfile: '', '.rspec': '' }, ''],
    ['a Gradle wrapper', { 'build.gradle': '', gradlew: '' }, ''],
    ['two languages with tests', { ...GO, 'Cargo.toml': '[package]\n' }, ''],
    ['a watching script', { ...GO, 'package.json': '{ "scripts": { "test": "jest --watch" } }' }, ''],
  ])('asks nothing with %s, and shows the line to paste', async (_, files, never) => {
    const dir = await mediumOf(files);
    const ran = await runModules(dir, ON, answers('yes'));
    expect(ran.asked.join(' ')).not.toContain('wants to stop');
    expect(stopOf(dir)).toBeUndefined();
    const shown = unfolded(ran.stdout);
    expect(shown).toContain(`it found no test command that it can run${never}. Add this`);
    expect(shown).toContain('stop-check is in your setup, but runs nothing yet.');
    expect(shown).not.toContain('stop-check is on.');
  });

  it('shows the line to paste each time, and a script gets the steps only of a run that changed something', async () => {
    const dir = await mediumOf(MAKE);
    await runModules(dir, ON, answers('yes'));
    const again = await runModules(dir, ON, answers());
    const shown = unfolded(again.stdout);
    expect(shown).toContain('stop-check is in your setup, but runs nothing yet. Nothing was written.');
    expect(shown).toContain('it found no test command that it can run, and it never runs make. Add this');
    expect(again.stdout).toMatch(/\n {3}"options": \{ "stop-check": .+\n {3}Then run /u);
    const script = await runModules(dir, [...ON, '--json', '--yes']);
    expect(JSON.parse(script.stdout)).toMatchObject({ applied: { changed: false }, nextSteps: [] });
  });

  it('asks and writes nothing more after a no to its command, and says it is on after a yes', async () => {
    const dir = await mediumOf(GO);
    const before = projectText(dir);
    const no = await runModules(dir, ON, answers(false, 'yes'));
    expect([no.code, no.asked]).toEqual([1, [question('go test ./...')]]);
    expect(no.stdout).toContain('Nothing was written.');
    expect(projectText(dir)).toBe(before);
    const yes = await runModules(dir, ON, answers(true, 'yes'));
    expect(yes.asked).toEqual([question('go test ./...'), 'Turn stop-check on?']);
    expect(yes.stdout).toContain('stop-check is on.');
  });

  it.each([['--yes'], ['--json', '--yes']])('asks and writes nothing with %s %s', async (...flags) => {
    const dir = await mediumOf(GO);
    const ran = await runModules(dir, [...ON, ...flags], { interactive: true });
    expect([ran.code, ran.asked, stopOf(dir)]).toEqual([0, [], undefined]);
  });

  it('is named by a setup that asked nothing, which never says that no test command was found', async () => {
    const ran = await runInit(projectOf(GO), ['--yes', '--preset', 'full']);
    expect(unfolded(ran.stdout)).toContain(
      `The stop check is off. Turn it on with ${npxLine('parts', 'on', 'stop-check')}.`,
    );
  });

  it.each<[string, Files, string[], boolean]>([
    ['Go and no answer yet', GO, [], true],
    ['only a Makefile and no answer yet', MAKE, [], true],
    ['Go and an earlier no', GO, ['no'], true],
    ['only a Makefile and an earlier no', MAKE, ['no'], false],
  ])('is missing in the list of parts, with %s', async (_, files, said, isNamed) => {
    const dir = projectOf(files);
    await runInit(dir, ['--yes', '--preset', 'full']);
    if (said.length > 0) configure(dir, { options: { 'stop-check': { 'checks.stop': [] } } });
    const { stdout } = await runModules(dir, [], { interactive: true });
    expect(stdout).toContain('has no test command yet, so nothing runs');
    expect(stdout.includes('To set the test command:')).toBe(isNamed);
    expect(stdout.includes('/docs/format-and-tests.md')).toBe(!isNamed);
    configure(dir, { options: { 'stop-check': { 'checks.stop': ['go', 'test'] } } });
    const set = await runModules(dir, [], { interactive: true });
    expect(set.stdout).toContain('runs your tests before Claude stops');
    expect(set.stdout).not.toContain('test command');
  });

  it('writes nothing when the question is cancelled', async () => {
    const dir = await mediumOf(GO);
    const before = projectText(dir);
    expect((await runModules(dir, ON, answers(undefined))).code).toBe(1);
    expect(projectText(dir)).toBe(before);
  });
});

describe('naming the stop check after an earlier no', () => {
  const NPM: Files = { 'package.json': '{ "scripts": { "test": "vitest run" } }' };
  const saidNo = async (files: Files): Promise<string> => {
    const dir = projectOf(files);
    await runInit(dir, [], answers('full', false, true));
    expect(stopOf(dir)).toEqual([]);
    return dir;
  };

  it.each<[string, Files, string, string[]]>([
    ['Go', GO, question('go test ./...'), ['go', 'test', './...']],
    ['npm', NPM, NPM_QUESTION, ['npm', 'run', 'test']],
  ])('asks again for %s, and writes a yes', async (_, files, asked, command) => {
    const dir = await saidNo(files);
    const ran = await runModules(dir, ON, answers(true, 'yes'));
    expect([ran.code, ran.asked[0]]).toEqual([0, asked]);
    expect(stopOf(dir)).toEqual(command);
  });

  it('keeps the no after a second no, in a script, and when another part is named', async () => {
    const dir = await saidNo(NPM);
    expect((await runModules(dir, ON, answers(false, 'yes'))).asked[0]).toBe(NPM_QUESTION);
    expect(stopOf(dir)).toEqual([]);
    expect((await runModules(dir, [...ON, '--yes'], { interactive: true })).asked).toEqual([]);
    const other = await runModules(dir, ['disable', 'knowledge'], answers('yes'));
    const back = await runModules(dir, ['enable', 'knowledge'], answers('yes'));
    expect([...other.asked, ...back.asked]).not.toContain(NPM_QUESTION);
    expect(stopOf(dir)).toEqual([]);
  });

  it('refuses a text in place of a list before it asks, and leaves it there', async () => {
    const dir = await saidNo(GO);
    edit(dir, CONFIG, (text) => text.replace('"checks.stop": []', '"checks.stop": "make test"'));
    const before = projectText(dir);
    const ran = await runModules(dir, ON, answers(true, 'yes'));
    expect([ran.code, ran.asked, stopOf(dir)]).toEqual([1, [], 'make test']);
    expect(projectText(dir)).toBe(before);
  });

  it('never asks about or changes a command that stands there', async () => {
    const dir = await saidNo(GO);
    edit(dir, CONFIG, (text) => text.replace('"checks.stop": []', '"checks.stop": ["cargo", "test"]'));
    expect(stopOf(dir)).toEqual(['cargo', 'test']);
    const ran = await runModules(dir, ON, answers(false));
    expect(ran.asked.join(' ')).not.toContain('wants to stop');
    expect(stopOf(dir)).toEqual(['cargo', 'test']);
  });
});
