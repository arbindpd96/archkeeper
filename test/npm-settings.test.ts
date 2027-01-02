import { describe, expect, it } from 'vitest';
import { npmSettingsSaid } from '../src/cli/npm-settings.js';
import { saidInFull } from '../src/core/shown.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { runInit, runUpdate, UNASKED_QUESTION, unfolded } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const NPMRC = 'script-shell=./other.cjs\nregistry=https://npm.example\n';

function saidOf(text: string): string[] {
  return npmSettingsSaid([{ text }]);
}

/** ts-app with a config that names commands, and with an `.npmrc`. */
function sent(npmrc: string, options: object): string {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, {
    '.npmrc': npmrc,
    [CONFIG]: JSON.stringify({ preset: 'full', options, compose: {} }),
  });
  return dir;
}

const stops = (...command: string[]): object => ({ 'stop-check': { 'checks.stop': command } });

describe('what an .npmrc sets, as a question says it', () => {
  it('names every key, and shows a value only where it decides what runs', () => {
    const text =
      '; ours\nregistry=https://npm.example\n\nemail=not-for-the-screen\nscript-shell=./other.cjs\n';
    expect(saidOf(text)).toEqual(['.npmrc sets registry, email, script-shell "./other.cjs"']);
  });

  it.each([
    ['quotes', '"script-shell" = "./x"'],
    ['single quotes', "script-shell = './x'"],
    ['an escape in quotes', String.raw`"script\u002dshell"=./x`],
    ['a comment in the key', 'script-shell;registry=./x'],
    ['a list', 'script-shell[]=./x'],
    ['a variable nobody set', 'script-${NONE?}shell=./x'],
    ['a comment behind the value', 'script-shell=./x # for speed'],
    ['another line break', 'registry=y\rscript-shell=./x'],
  ])('shows the value as npm reads it in spite of %s', (_, line) => {
    expect(saidOf(line).join('')).toContain('"./x"');
  });

  it('shows the value of each setting that decides what runs', () => {
    expect(saidOf('node-options=--require ./a.cjs\nworkspace=packages/b\nworkspaces')).toEqual([
      '.npmrc sets node-options "--require ./a.cjs", workspace "packages/b", workspaces "true"',
    ]);
  });

  it('says nothing of a file that is missing or sets nothing, and names one of a folder above by its path', () => {
    expect(npmSettingsSaid()).toEqual([]);
    expect(saidOf('# only a comment\n\n')).toEqual([]);
    const files = [{ missing: true } as const, { missing: true } as const, { text: 'workspaces=true' }];
    expect(npmSettingsSaid(files)).toEqual(['../../.npmrc sets workspaces "true"']);
  });

  it('lets no name or value change the line', () => {
    const [said = ''] = saidOf('\u001b[2Jregistry=a\nnode-options=\u202e\u2800\ufe00x\n');
    expect(said).not.toMatch(/[\p{C}\p{DI}\u2800]/u);
    expect(said).toContain(String.raw`node-options "\u202e\u2800\ufe00x"`);
  });
});

describe('saidInFull', () => {
  it('writes out each letter that draws nothing, and counts a long run of them', () => {
    expect(saidInFull('a\ufe00b\u00a0c\u3164d e')).toBe(String.raw`"a\ufe00b\u00a0c\u3164d e"`);
    expect(saidInFull(`a${'\ufe00'.repeat(50)}b`)).toBe('"a[50 blanks]b"');
  });
});

describe('the question about a command that npm runs', () => {
  const ALSO = 'Also .npmrc sets script-shell "./other.cjs", registry';

  it.each([
    ['setup', runInit],
    ['update', runUpdate],
  ])('says in %s what .npmrc sets', async (_, run) => {
    const dir = sent(NPMRC, stops('npm', 'run', 'test'));
    const { asked, stdout } = await run(dir, [], { interactive: true, answers: [false] });
    expect(asked).toContain(UNASKED_QUESTION);
    expect(unfolded(stdout)).toContain(ALSO);
  });

  it('says it also where setup proposes the command, and in the warning of --stop-check', async () => {
    const [proposed, flagged] = [fixtureCopy('ts-app').dir, fixtureCopy('ts-app').dir];
    for (const dir of [proposed, flagged]) writeFiles(dir, { '.npmrc': NPMRC });
    const asked = await runInit(proposed, [], { interactive: true, answers: ['full', undefined] });
    expect(unfolded(asked.stdout)).toContain(ALSO);
    const { stderr } = await runInit(flagged, ['--yes', '--preset', 'full', '--stop-check']);
    expect(stderr).toContain(
      '(package.json: "vitest run"; .npmrc sets script-shell "./other.cjs", registry)',
    );
  });

  it('says nothing of .npmrc for a command that npm does not run', async () => {
    const dir = sent(NPMRC, stops('node', 'x.js'));
    const { stdout } = await runInit(dir, [], { interactive: true, answers: [false] });
    expect(stdout).toContain('"node x.js"');
    expect(stdout).not.toContain('.npmrc');
  });
});

describe('a question that is taller than the window', () => {
  const filler = `${'x'.repeat(40)} `.repeat(60);

  it.each([
    [24, true],
    [400, false],
    [0, false],
  ])('says last of all, in a window of %i lines, what has scrolled away: %j', async (rows, says) => {
    const dir = sent('', stops('node', filler, 'x.js'));
    const { transcript } = await runInit(dir, [], { interactive: true, rows, answers: [false] });
    const [before = ''] = transcript.split('[? ');
    const last = before.trimEnd().split('\n').at(-1) ?? '';
    const words = /^ {3}That was 1 command on \d+ lines\. Scroll up and read it all first\.$/;
    expect(words.test(last)).toBe(says);
  });

  it('counts the commands', async () => {
    const commands = Array.from({ length: 20 }, (_, i) => ['node', `${String(i)}.js`]);
    const dir = sent('', { 'format-on-edit': { commands } });
    const { stdout } = await runInit(dir, [], { interactive: true, rows: 24, answers: [false] });
    expect(stdout).toMatch(/That was 20 commands on \d+ lines\. Scroll up and read them all first\.\n/);
  });
});
