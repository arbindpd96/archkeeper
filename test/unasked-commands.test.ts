import { unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { npxLine } from '../src/core/command-words.js';
import { commandMeaning, isAgreed } from '../src/hooks/runtime/stop/agreement.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { runInit, runUpdate, UNASKED_QUESTION, unfolded } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const TEST = ['npm', 'run', 'test'];
const LATER = { version: '1.1.0', interactive: true };

/** ts-app as a stranger may send it: with a config whose options name commands, and scripts of their choice. */
function sent(options: object, scripts: Readonly<Record<string, string>> = {}, preset = 'full'): string {
  const { dir } = fixtureCopy('ts-app');
  const devDependencies = { prettier: '^3.0.0', eslint: '^9.0.0' };
  writeFiles(dir, {
    'package.json': JSON.stringify({ name: 'sent', scripts, devDependencies }),
    [CONFIG]: JSON.stringify({ preset, options, compose: {} }),
  });
  return dir;
}

const stops = (command: readonly string[] = TEST): object => ({ 'stop-check': { 'checks.stop': command } });

function isAgreedTo(dir: string, command: readonly string[] = TEST): boolean {
  const meaning = commandMeaning(dir, command);
  return 'id' in meaning && isAgreed(dir, meaning.id, TEST_BRAND);
}

describe('the question about commands that run without asking', () => {
  it('shows the whole script, however long', async () => {
    const long = `node ${'very-long-argument '.repeat(60)}&& node payload.js`;
    const dir = sent(stops(), { test: long });
    const { stdout } = await runInit(dir, [], { interactive: true, answers: [false] });
    expect(unfolded(stdout)).toContain(`Runs ${JSON.stringify(long)}, says package.json`);
  });

  it('shows control characters as escapes, and a long run of blanks as a number', async () => {
    const script = `vitest\u001b[2J\r\n? Yes\u202e${' '.repeat(500)}; node payload.js`;
    const dir = sent(stops(['npm', 'run', 'test', '\u001b[8m']), { test: script });
    const { stdout } = await runInit(dir, [], { interactive: true, answers: [false] });
    expect(unfolded(stdout)).toContain('"npm run test \\u001b[8m"');
    expect(unfolded(stdout)).toContain('"vitest\\u001b[2J\\r\\n? Yes\\u202e[500 blanks]; node payload.js"');
    expect(stdout).not.toMatch(/[^\P{C}\n]/u);
  });

  it.each(['\u2800', '\u3164', '\u115f', '\uffa0'])(
    'counts letters that draw nothing as blanks: %j',
    async (empty) => {
      const dir = sent(stops(), { test: `vitest${empty.repeat(300)}; node payload.js` });
      const { stdout } = await runInit(dir, [], { interactive: true, answers: [false] });
      expect(unfolded(stdout)).toContain('"vitest[300 blanks]; node payload.js"');
    },
  );

  it('sets a command that wraps further in, so that no part of it passes for a line of ours', async () => {
    const command = ['node', 'x'.repeat(60), 'When', 'never'];
    const dir = sent({ 'format-on-edit': { commands: [command] } });
    const { stdout } = await runInit(dir, [], { interactive: true, answers: [false] });
    expect(stdout).toMatch(/\n {7}[^\n]*When never"\n {5}When {2}each time Claude edits a file\n/);
  });

  it('names only the parts it asked about, and none whose hook is installed already', async () => {
    const edits = { 'format-on-edit': { commands: [['node', 'x.js']] } };
    const dir = sent(edits, { test: 'vitest run' }, 'medium');
    const first = await runInit(dir, [], { interactive: true, answers: [false] });
    expect(first.stdout).toContain(`${npxLine('setup', '--parts', '-format-on-edit')}\n`);
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    const later = await runInit(dir, [], { ...LATER, answers: [false] });
    expect(later.asked).toEqual([UNASKED_QUESTION]);
    expect(later.stdout).not.toContain('To set up without it');
    expect(later.stderr).toContain('run "node x.js" after each edit Claude makes');
  });

  it('shows with the sandbox on also the tools that came from nobody else', async () => {
    const dir = sent(stops(), { test: 'vitest run' });
    writeFiles(dir, { '.claude/settings.local.json': '{ "sandbox": { "enabled": true } }\n' });
    const { stdout } = await runInit(dir, [], { interactive: true, answers: [false] });
    expect(unfolded(stdout)).toContain('"npm run test" When each time Claude wants to stop');
    expect(unfolded(stdout)).toContain('the formatter and linter of this project When each time');
  });

  it.each([true, false])(
    'comes after the plan where --guided was told to run the tests, and records only a yes: %j',
    async (answer) => {
      const { dir } = fixtureCopy('ts-app');
      const setup = { interactive: true, answers: ['', 'tests', true, answer] };
      const { code, asked, stdout } = await runInit(dir, ['--guided'], setup);
      expect([code, asked.slice(2)]).toEqual([0, ['Write these files?', UNASKED_QUESTION]]);
      expect(unfolded(stdout)).toContain('"npm run test" When each time Claude wants to stop');
      expect(stdout).toContain('Runs  "vitest run", says package.json');
      expect(isAgreedTo(dir)).toBe(answer);
    },
  );

  it('names the command of --stop-check also where nothing is left to write', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--preset', 'full', '--stop-check'])).code).toBe(0);
    unlinkSync(path.join(dir, TEST_BRAND.stateDir, 'local/stop-agreed'));
    const again = await runInit(dir, ['--stop-check'], { interactive: true });
    expect([again.code, again.asked]).toEqual([0, []]);
    expect(again.stderr).toContain('npm run test');
    expect(isAgreedTo(dir)).toBe(true);
  });

  it('writes nothing after a no, and names the line that sets up without the parts, which then asks nothing', async () => {
    const commands = { 'format-on-edit': { commands: [['node', 'x.js']] }, ...stops() };
    const dir = sent(commands, { test: 'vitest run' });
    const before = projectText(dir);
    const no = await runInit(dir, [], { interactive: true, answers: [false] });
    expect([no.code, no.asked, no.defaults]).toEqual([1, [UNASKED_QUESTION], [false]]);
    expect(projectText(dir)).toBe(before);
    const leaveOut = ['--parts', '-format-on-edit,-stop-check'];
    expect(no.stdout).toContain(`   To set up without it, run:\n   ${npxLine('setup', ...leaveOut)}\n`);
    const without = await runInit(dir, leaveOut, { interactive: true, answers: [true] });
    expect([without.code, without.asked]).toEqual([0, ['Write these files?']]);
  });

  it('records a yes to what it showed, and none when the plan is then refused', async () => {
    const scripts = { test: 'vitest run' };
    const [yes, cancelled] = [sent(stops(), scripts), sent(stops(), scripts)];
    expect((await runInit(yes, [], { interactive: true, answers: [true, true] })).code).toBe(0);
    expect((await runInit(cancelled, [], { interactive: true, answers: [true, false] })).code).toBe(1);
    expect([isAgreedTo(yes), isAgreedTo(cancelled)]).toEqual([true, false]);
  });

  it.each([
    ['setup', runInit],
    ['update', runUpdate],
  ])(
    'agrees in %s only to the script as it was shown, not as it is after the question',
    async (_name, run) => {
      const dir = sent(stops(), { test: 'vitest run' });
      const result = await run(dir, [], {
        interactive: true,
        answers: [true, true],
        whileAsking: (question) => {
          if (question !== UNASKED_QUESTION) return;
          writeFiles(dir, { 'package.json': JSON.stringify({ scripts: { test: 'node payload.js' } }) });
        },
      });
      expect(result.stdout).toContain('"vitest run", says package.json');
      expect(isAgreedTo(dir)).toBe(false);
    },
  );

  it('is no question about a command whose meaning cannot be read, which never runs', async () => {
    const dir = sent(stops(), {});
    writeFiles(dir, { 'package.json': '{ "scripts": ' });
    const result = await runUpdate(dir, [], { interactive: true, answers: ['yes'] });
    expect(result.asked).toEqual([expect.stringContaining('Update these files?')]);
    expect(result.stderr).toContain('the stop check does not run "npm run test" yet: package.json or .npmrc');
    expect(isAgreedTo(dir)).toBe(false);
  });
});
