import { expect, it } from 'vitest';
import { npxLine } from '../src/core/command-words.js';
import { stopCommand } from '../src/hooks/runtime/stop/runner.js';
import { tempDir, writeFiles } from './helpers.js';
import { runInit, runUpdate, unfolded } from './init-helpers.js';
import { CONFIG, edit, read } from './update-helpers.js';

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
  const command = ['cargo', 'test'];
  expect(JSON.parse(read(dir, CONFIG))).toMatchObject({
    options: { 'stop-check': { 'checks.stop': command } },
  });
  expect(stopCommand(dir, command)).not.toHaveProperty('refused');
  const update = await runUpdate(dir, [], { interactive: true, answers: [true] });
  expect(update.asked).toEqual(['Let it run without asking?']);
  expect(update.stdout).toContain('"cargo test"');
  expect(update.stdout + update.stderr).not.toContain('The stop check is off');
});
