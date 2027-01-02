import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CliContext } from '../src/cli/context.js';
import { errorPage, mistypedPage } from '../src/cli/error-screen.js';
import type { Theme } from '../src/cli/look/theme.js';
import { main } from '../src/cli/main.js';
import { BRAND } from '../src/core/brand.js';
import { npxLine } from '../src/core/command-words.js';
import { ApplyError, ConfigError, UsageError } from '../src/core/errors.js';
import { tempDir } from './helpers.js';
import { INFO, KIT } from './init-helpers.js';
import { plainTheme, shownLines, terminal } from './look-helpers.js';
import { checkHostile, checkScreens, NASTY } from './screen-checks.js';

const MISSING = new UsageError({
  file: `${BRAND.stateDir}/lock.json`,
  location: '',
  problem: `is missing, so remove cannot tell what ${BRAND.displayName} wrote`,
  hint: `bring it back with git restore ${BRAND.stateDir}/lock.json; if git never had it, ${BRAND.displayName} is not set up here`,
  run: [`git restore ${BRAND.stateDir}/lock.json`],
});
const COMMAND = new UsageError({
  file: 'parts',
  location: '',
  problem: 'takes on or off, and the name of one part',
  hint: `to see the parts, run ${npxLine('parts', '--verbose')}`,
  run: [npxLine('parts', '--verbose')],
});
const PLACED = new ConfigError({
  file: 'package.json',
  location: 'line 12',
  problem: 'a comma is missing',
  hint: 'add the comma, then run it again',
});

describe('a command in a hint', () => {
  it('gets no line to copy where it is a part of a file name', () => {
    const hint = `remove the broken link docs/${npxLine('remove')} --force`;
    const page = errorPage(
      plainTheme(200),
      new UsageError({ file: 'a', location: '', problem: 'b', hint }),
      'parts',
      BRAND,
    );
    expect(page).toContain(`Remove the broken link docs/${npxLine('remove')} --force.`);
  });
});

const draw =
  (error: unknown, command = 'parts') =>
  (theme: Theme): string =>
    errorPage(theme, error, command, BRAND);

checkScreens({
  'error-file': draw(MISSING, 'remove'),
  'error-command': draw(COMMAND),
  'error-place': draw(PLACED, 'update'),
  'error-unexpected': draw(new TypeError('x is undefined'), ''),
  'error-mistyped': (theme) =>
    mistypedPage(theme, "error: unknown command 'chek'\n(Did you mean check?)", '', BRAND),
});
checkHostile({
  error: draw(new ApplyError({ file: NASTY, location: NASTY, problem: NASTY, hint: NASTY })),
  'error from a name': draw(new ApplyError({ file: NASTY, location: '', problem: NASTY, hint: NASTY })),
  'unexpected error': draw(new Error(NASTY)),
});

async function ran(args: readonly string[], changed: Partial<CliContext> = {}) {
  const written = { stdout: '', stderr: '' };
  const code = await main(args, {
    output: {
      stdout: (text) => void (written.stdout += text),
      stderr: (text) => void (written.stderr += text),
    },
    readInfo: () => INFO,
    loadKit: () => KIT,
    cwd: tempDir(),
    home: tempDir(),
    interactive: false,
    terminal: terminal(),
    errors: terminal(),
    ...changed,
  });
  return { code, ...written };
}

describe('a mistyped command line', () => {
  it.each([
    ['a command', ['chek'], "Unknown command 'chek'. Did you mean check?", []],
    ['a word like none', ['zzzzzz'], "Unknown command 'zzzzzz'.", []],
    ['an old name', ['doctor', '--jsn'], "Unknown option '--jsn'. Did you mean --json?", ['check']],
    ['an option before any command', ['-C'], "Option '-C, --cwd <dir>' argument missing.", []],
  ])('gets a page that names the nearest word and the help: %s', async (_, args, why, of) => {
    const { code, stdout, stderr } = await ran(args);
    expect([code, stdout]).toEqual([1, '']);
    const [title, ...lines] = shownLines(stderr);
    expect(title).toMatch(new RegExp(`${[BRAND.displayName, ...of].join(' ')}$`, 'u'));
    const help = [npxLine(), ...of, '--help'].join(' ');
    const sought = why.startsWith('Unknown command') ? 'commands' : 'options';
    const [stopped, see] = [`   ✗ Stopped. ${why}`, `   To see all ${sought}, run:`];
    expect(lines).toEqual(['', stopped, '', see, `   ${help}`, '', '   Nothing was written.']);
  });

  it('points to how the command is used where a word is too many', async () => {
    const { stderr } = await ran(['check', 'a']);
    const lines = shownLines(stderr);
    const at = lines.indexOf('   To see how it is used, run:');
    expect(lines[at + 1]).toBe(`   ${npxLine('check', '--help')}`);
  });

  it('keeps its two lines for a script', async () => {
    const { code, stderr } = await ran(['chek'], { errors: terminal({ isScreen: false }) });
    expect(code).toBe(1);
    expect(stderr).toBe(`error: unknown command 'chek'\n(Did you mean check?)\nTry: ${npxLine()} --help\n`);
  });
});

describe('where an error goes', () => {
  const failing = (args: readonly string[], changed: Partial<CliContext> = {}) =>
    ran([...args, 'modules', 'on', 'nothing'], changed);

  it('is a screen on stderr for a person, named by the word of today', async () => {
    const { code, stdout, stderr } = await failing([]);
    expect([code, stdout]).toEqual([1, '']);
    expect(stderr).toContain('parts');
    expect(stderr).toContain('Stopped. parts "nothing" is not a part.');
    expect(shownLines(stderr)).toContain(`   ${npxLine('parts', '--verbose')}`);
    expect(stderr).toContain('Nothing was written.');
    expect(stderr).not.toContain('Error:');
  });

  it('is headed by the command, not by a folder with the name of one', async () => {
    const cwd = tempDir();
    mkdirSync(path.join(cwd, 'scan'));
    const { stderr } = await failing(['-C', 'scan'], { cwd });
    expect(shownLines(stderr)[0]).toMatch(/ parts$/u);
  });

  it.each([
    ['--json', ['--json'], {}],
    ['a dumb terminal', [], { terminal: terminal({ env: { TERM: 'dumb' } }) }],
    ['stderr in a file', [], { errors: terminal({ isScreen: false }) }],
    ['stdout in a pipe', [], { terminal: terminal({ isScreen: false }) }],
  ])('stays the two lines of before with %s', async (_, args, changed) => {
    const { code, stderr } = await failing(args, changed);
    expect(code).toBe(1);
    expect(stderr).toMatch(/^Error: parts: "nothing" is not a part\nTry: .+\n$/u);
  });

  it('has the stack trace only with --debug', async () => {
    expect((await failing([])).stderr).not.toContain('UsageError');
    expect((await failing(['--debug'])).stderr).toContain('UsageError');
  });
});
