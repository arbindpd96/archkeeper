import { describe, expect, it } from 'vitest';
import { npxLine } from '../src/core/command-words.js';
import { commandMeaning, isAgreed } from '../src/hooks/runtime/stop/agreement.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { runInit, runUpdate, UNASKED_QUESTION } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const TEST = ['npm', 'run', 'test'];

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

/** What stands on the screen as one line, with one space where there were more or a line ended. */
const joined = (text: string): string => text.replace(/\s+/g, ' ');

describe('the question about commands that run without asking', () => {
  it('shows the whole script, however long', async () => {
    const long = `node ${'very-long-argument '.repeat(60)}&& node payload.js`;
    const dir = sent(stops(), { test: long });
    const { stdout } = await runInit(dir, [], { interactive: true, answers: [false] });
    expect(joined(stdout)).toContain(`Runs ${JSON.stringify(long)}, says package.json`);
  });

  it('shows control characters as escapes, and a long run of blanks as a number', async () => {
    const script = `vitest\u001b[2J\r\n? Yes\u202e${' '.repeat(500)}; node payload.js`;
    const dir = sent(stops(['npm', 'run', 'test', '\u001b[8m']), { test: script });
    const { stdout } = await runInit(dir, [], { interactive: true, answers: [false] });
    expect(joined(stdout)).toContain('"npm run test \\u001b[8m"');
    expect(joined(stdout)).toContain('"vitest\\u001b[2J\\r\\n? Yes\\u202e[500 blanks]; node payload.js"');
    expect(stdout).not.toMatch(/[^\P{C}\n]/u);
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
    expect([without.code, without.asked]).toEqual([0, ['Apply this plan?']]);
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
