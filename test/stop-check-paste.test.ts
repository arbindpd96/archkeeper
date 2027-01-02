import { expect, it } from 'vitest';
import { projectView } from '../src/cli/project-view.js';
import { stopExample } from '../src/cli/stop-example.js';
import { npxLine } from '../src/core/command-words.js';
import { detectStack } from '../src/core/detect.js';
import { stopCommand } from '../src/hooks/runtime/stop/runner.js';
import { stubEnv, tempDir, writeFiles } from './helpers.js';
import { runInit, runUpdate, unfolded } from './init-helpers.js';
import { CONFIG, edit, read } from './update-helpers.js';

const WINDOWS = process.platform === 'win32';
const MAVEN = { 'pom.xml': '<project/>' };
const GRADLE = { 'build.gradle': '', gradlew: '' };
const WHOLE = /Add this in \S+, with your command: ("options": .+ \} \})/u;
const IN_OPTIONS = /Add this under "options" in \S+, with your command: ("stop-check": .+? \})/u;
const IN_STOP_CHECK = /Add this under "stop-check" in \S+, with your command: ("checks.stop": .+?\])/u;

it.each([
  ['whole, where the config has no options', {}, WHOLE],
  [
    'under the options that are there',
    { 'package.json': '{ "devDependencies": { "prettier": "^3.0.0" } }' },
    IN_OPTIONS,
  ],
  ['under options that are empty', { [CONFIG]: '{ "preset": "full", "options": {} }' }, IN_OPTIONS],
  [
    'under a stop check that is empty',
    { [CONFIG]: '{ "preset": "full", "options": { "stop-check": {} } }' },
    IN_STOP_CHECK,
  ],
])('setup shows what to paste, %s, and an update then asks for the yes', async (_, files, shown) => {
  const dir = tempDir();
  writeFiles(dir, files);
  const first = await runInit(dir, ['--yes', '--preset', 'full'], { interactive: true });
  const text = unfolded(first.stdout);
  const line = shown.exec(text)?.[1] ?? '';
  expect(text).toContain(`${line} Then run ${npxLine('update')}, which asks for your yes.`);
  expect(first.stdout.split('\n').map((shownLine) => shownLine.trim())).toContain(line);
  const place = /under ("[\w-]+") in/u.exec(text)?.[1];
  const into = place === undefined ? '{' : `${place}: {`;
  edit(dir, CONFIG, (config) => config.replace(into, `${into} ${line},`).replace(/,(\s*\})/gu, '$1'));
  const command = 'package.json' in files ? ['vitest', 'run'] : ['cargo', 'test'];
  expect(JSON.parse(read(dir, CONFIG))).toMatchObject({
    options: { 'stop-check': { 'checks.stop': command } },
  });
  expect(stopCommand(dir, command)).not.toHaveProperty('refused');
  const update = await runUpdate(dir, [], { interactive: true, answers: [true] });
  expect(update.asked).toEqual(['Let it run without asking?']);
  expect(update.stdout).toContain(`"${command.join(' ')}"`);
  expect(update.stdout + update.stderr).not.toContain('The stop check is off');
});

it.each<[string, Record<string, string>, string[]]>([
  ['Go', { 'go.mod': 'module app\n' }, ['go', 'test', './...']],
  ['Rust', { 'Cargo.toml': '[package]\nname = "app"\n' }, ['cargo', 'test']],
  ['.NET', { 'App.sln': '' }, ['dotnet', 'test']],
  ['Maven', MAVEN, WINDOWS ? ['cargo', 'test'] : ['mvn', 'test']],
  ['Gradle with its wrapper', GRADLE, WINDOWS ? ['cargo', 'test'] : ['gradle', 'test']],
  ['Zig', { 'build.zig': '' }, ['zig', 'build', 'test']],
  ['Python', { 'pyproject.toml': '[project]\nname = "app"\n' }, ['pytest']],
  ['Ruby, which has no example of its own', { Gemfile: '' }, ['cargo', 'test']],
])('the example is one for %s, which the stop check would run', async (_, files, command) => {
  // Without any program on this computer, no language's own test is offered and the line to paste comes.
  stubEnv('PATH', tempDir());
  const dir = tempDir();
  writeFiles(dir, files);
  const { stdout } = await runInit(dir, ['--yes', '--preset', 'full'], { interactive: true });
  const words = command.map((word) => `"${word}"`).join(', ');
  expect(unfolded(stdout)).toContain(`"checks.stop": [${words}]`);
  expect(stopCommand(dir, command)).not.toHaveProperty('refused');
});

// On Windows the stop check starts an .exe alone, which neither of the two has.
it.each([
  ['Maven', MAVEN, 'mvn'],
  ['Gradle', GRADLE, 'gradle'],
])('the example for %s is another one on Windows', (_, files, program) => {
  const dir = tempDir();
  writeFiles(dir, files);
  const view = projectView(dir);
  const profile = detectStack(view);
  expect(stopExample(profile, view, 'linux')).toEqual([program, 'test']);
  expect(stopExample(profile, view, 'win32')).toEqual(['cargo', 'test']);
});
