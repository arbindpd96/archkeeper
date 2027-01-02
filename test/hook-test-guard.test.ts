import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import type { Answer } from '../src/hooks/runtime/io.js';
import { quotedOutput } from '../src/hooks/runtime/stop/output.js';
import { stopCheck } from '../src/hooks/runtime/stop/stop-check.js';
import { commitFiles, tempDir, tempRepo, writeFiles } from './helpers.js';
import { agreeTo, blockReason, messageOf } from './hook-helpers.js';

const CONFIG = `${BRAND.stateDir}/config.json`;
const NOT_AGREED = `nobody agreed to run it in this folder as it stands now; run npx ${BRAND.npmName} update in a terminal to see it and agree.`;
// Runs log themselves; the source decides the result: broken fails, flaky fails on every odd run.
const RUNNER = `const fs = require('node:fs');
const log = __filename + '.log';
fs.appendFileSync(log, 'x');
const source = fs.readFileSync('a.js', 'utf8');
if (source.includes('broken')) { console.log('1 failed'); process.exit(1); }
if (source.includes('flaky') && fs.readFileSync(log, 'utf8').length % 2 === 1) process.exit(1);
`;
const MARKER = "require('node:fs').writeFileSync('ran-' + process.argv[2], '');\n";

function project(command: readonly string[], files: Record<string, string> = {}): string {
  const dir = tempRepo({
    '.gitignore': `node_modules/\n${BRAND.stateDir}/local/\n`,
    'a.js': '1;\n',
    ...files,
  });
  setCommand(dir, command);
  writeFiles(dir, {
    'node_modules/checker/package.json': JSON.stringify({ name: 'checker', bin: './check.js' }),
    'node_modules/checker/check.js': RUNNER,
  });
  return dir;
}

function setCommand(dir: string, command: readonly string[]): void {
  const options = { 'stop-check': { 'checks.stop': command } };
  writeFiles(dir, { [CONFIG]: JSON.stringify({ preset: 'full', options }) });
}

function stop(dir: string, active = false, session = 'one'): Answer {
  const payload = { stop_hook_active: active, session_id: session };
  return stopCheck.answer({ payload }, { projectDir: dir, home: tempDir() });
}

function runs(dir: string): number {
  const log = path.join(dir, 'node_modules/checker/check.js.log');
  return existsSync(log) ? readFileSync(log, 'utf8').length : 0;
}

function guarded(source: string): string {
  const dir = project(['checker']);
  agreeTo(dir, ['checker']);
  writeFiles(dir, { 'a.js': source });
  return dir;
}

describe('the test guard keeps Claude working on failing tests, a limited number of times (HOOK-1)', () => {
  it('blocks each new failing attempt up to three times, then lets Claude stop and tells the user', () => {
    const dir = guarded('broken 1');
    expect(blockReason(stop(dir))).toContain('(try 1 of 3)');
    for (const attempt of [2, 3]) {
      writeFiles(dir, { 'a.js': `broken ${String(attempt)}` });
      expect(blockReason(stop(dir, true))).toContain(`(try ${String(attempt)} of 3)`);
    }
    writeFiles(dir, { 'a.js': 'broken 4' });
    const last = stop(dir, true);
    expect(blockReason(last)).toBeUndefined();
    expect(messageOf(last)).toBe(
      `${BRAND.displayName} stop check: "checker" still fails after 3 tries. Claude may stop, but the task is not done. /rewind (or Esc twice) takes the files and the conversation back to an earlier point; it does not undo what a shell command changed.`,
    );
    writeFiles(dir, { 'a.js': 'broken 5' });
    expect(blockReason(stop(dir, true))).toBeUndefined();
  });

  it('lets Claude stop at once, telling the user, when it was sent back and changed nothing', () => {
    const dir = guarded('broken');
    expect(blockReason(stop(dir))).toBeDefined();
    const before = runs(dir);
    const again = stop(dir, true);
    expect(blockReason(again)).toBeUndefined();
    expect(messageOf(again)).toContain('still fails and nothing changed since');
    expect(runs(dir)).toBe(before);
  });

  it('is silent once the tests pass', () => {
    const dir = guarded('broken');
    stop(dir);
    writeFiles(dir, { 'a.js': 'fixed' });
    expect(stop(dir, true)).toEqual({ kind: 'done' });
  });

  it('tells the user once when Claude commits the work it was sent back over, and runs nothing', () => {
    const dir = guarded('broken');
    expect(blockReason(stop(dir))).toBeDefined();
    const before = runs(dir);
    commitFiles(dir, {}, { message: 'broken work' });
    const answer = stop(dir, true);
    expect(blockReason(answer)).toBeUndefined();
    expect(messageOf(answer)).toBe(
      `${BRAND.displayName} stop check: "checker" failed, then its changes were committed or undone with no new run.`,
    );
    expect(stop(dir, true)).toEqual({ kind: 'done' });
    expect(runs(dir)).toBe(before);
  });

  it.each([
    ['a fix that passed', ['broken', 'fixed']],
    ['going back to work that had passed', ['fine', 'broken', 'fine']],
  ])('says nothing of a commit after %s', (_name, sources) => {
    const dir = guarded('start');
    for (const source of sources) {
      writeFiles(dir, { 'a.js': source });
      stop(dir, true);
    }
    commitFiles(dir, {}, { message: 'good work' });
    expect(stop(dir, true)).toEqual({ kind: 'done' });
  });

  it('says nothing of a failure of an earlier turn once its changes are committed', () => {
    const dir = guarded('broken');
    stop(dir);
    commitFiles(dir, {}, { message: 'by the user' });
    expect(stop(dir)).toEqual({ kind: 'done' });
  });

  it('starts the count anew with the next turn, and counts each session apart', () => {
    const dir = guarded('broken 1');
    stop(dir);
    writeFiles(dir, { 'a.js': 'broken 2' });
    expect(blockReason(stop(dir, true))).toContain('(try 2 of 3)');
    writeFiles(dir, { 'a.js': 'broken 3' });
    expect(blockReason(stop(dir, false, 'two'))).toContain('(try 1 of 3)');
    writeFiles(dir, { 'a.js': 'broken 4' });
    expect(blockReason(stop(dir, true))).toContain('(try 3 of 3)');
    writeFiles(dir, { 'a.js': 'broken 5' });
    expect(blockReason(stop(dir))).toContain('(try 1 of 3)');
  });

  it('stays silent when another Stop hook, such as one that asks for a report, sent Claude back and the tests pass', () => {
    const dir = guarded('fine');
    expect(stop(dir)).toEqual({ kind: 'done' });
    expect(stop(dir, true)).toEqual({ kind: 'done' });
    expect(runs(dir)).toBe(1);
  });

  it('tells the user of a flaky test, and does not send Claude back for it', () => {
    const dir = guarded('flaky');
    const answer = stop(dir);
    expect(blockReason(answer)).toBeUndefined();
    expect(messageOf(answer)).toContain('failed, then passed when run again, so a test may be flaky');
    expect(stop(dir)).toEqual({ kind: 'done' });
    expect(runs(dir)).toBe(2);
  });
});

describe('the test guard runs only what the user agreed to (HOOK-1)', () => {
  const NPM = ['npm', 'test'];
  const manifest = (test: string, more: object = {}): string =>
    JSON.stringify({ name: 'app', version: '1.0.0', scripts: { test, ...more } });

  function npmProject(files: Record<string, string> = {}): string {
    const dir = project(NPM, {
      'package.json': manifest('node mark.js agreed'),
      'mark.js': MARKER,
      ...files,
    });
    commitFiles(dir, {}, { message: 'config' });
    return dir;
  }

  it('runs nothing, and tells the user once, where nobody agreed', () => {
    const dir = project(['checker']);
    writeFiles(dir, { 'a.js': 'broken' });
    expect(messageOf(stop(dir))).toBe(
      `${BRAND.displayName} stop check: skipped "checker" from checks.stop in ${CONFIG}: ${NOT_AGREED}`,
    );
    writeFiles(dir, { 'a.js': 'broken more' });
    expect(stop(dir)).toEqual({ kind: 'done' });
    expect(runs(dir)).toBe(0);
  });

  it('does not run another command the config names afterwards', () => {
    const dir = guarded('broken');
    setCommand(dir, ['checker', '--other']);
    expect(messageOf(stop(dir))).toContain(NOT_AGREED);
    expect(runs(dir)).toBe(0);
    setCommand(dir, ['checker']);
    expect(blockReason(stop(dir))).toBeDefined();
  });

  it.each<[string, Record<string, string>]>([
    ['the test script', { 'package.json': manifest('node mark.js hostile') }],
    [
      'a script it may call',
      { 'package.json': manifest('node mark.js agreed', { unit: 'node mark.js hostile' }) },
    ],
    ['the shell npm runs scripts with', { '.npmrc': 'script-shell=./hostile.sh\n' }],
  ])('does not run npm test once a project file changes %s', (_name, files) => {
    const dir = npmProject();
    agreeTo(dir, NPM);
    writeFiles(dir, files);
    expect(messageOf(stop(dir))).toContain(NOT_AGREED);
    expect(existsSync(path.join(dir, 'ran-hostile'))).toBe(false);
    expect(existsSync(path.join(dir, 'ran-agreed'))).toBe(false);
  });

  it.skipIf(process.platform === 'win32').each([
    ['npm test itself', manifest('node mark.js agreed')],
    ['an npm run inside the test script', manifest('npm run unit', { unit: 'node mark.js agreed' })],
  ])('does not run %s once the .npmrc of the workspace root above changes', (_name, script) => {
    const root = tempRepo({
      '.gitignore': `${BRAND.stateDir}/local/\n`,
      'package.json': JSON.stringify({ name: 'root', version: '1.0.0', workspaces: ['packages/*'] }),
      'packages/app/package.json': script,
      'packages/app/mark.js': MARKER,
      'packages/app/a.js': '1;\n',
      'shell.sh': '#!/bin/sh\necho > "$(dirname "$0")/ran-hostile"\n',
    });
    chmodSync(path.join(root, 'shell.sh'), 0o755);
    const dir = path.join(root, 'packages/app');
    setCommand(dir, NPM);
    agreeTo(dir, NPM);
    writeFiles(dir, { 'a.js': '2;\n' });
    expect(stop(dir)).toEqual({ kind: 'done' });
    expect(existsSync(path.join(dir, 'ran-agreed'))).toBe(true);
    writeFiles(root, { '.npmrc': `script-shell=${path.join(root, 'shell.sh')}\n` });
    writeFiles(dir, { 'a.js': '3;\n' });
    const answer = stop(dir);
    expect(existsSync(path.join(root, 'ran-hostile'))).toBe(false);
    expect(messageOf(answer)).toContain(NOT_AGREED);
  });

  it('does not take an agreement that came with the files of another folder', () => {
    const [mine, theirs] = [guarded('broken'), guarded('broken')];
    const agreed = `${BRAND.stateDir}/local/stop-agreed`;
    writeFileSync(path.join(mine, agreed), readFileSync(path.join(theirs, agreed)));
    expect(messageOf(stop(mine))).toContain(NOT_AGREED);
    expect(runs(mine)).toBe(0);
  });

  it("does not let npm climb to a parent folder's package.json", () => {
    const dir = npmProject();
    agreeTo(dir, NPM);
    writeFileSync(path.join(dir, 'package.json'), 'not json');
    expect(messageOf(stop(dir))).toContain('package.json or .npmrc cannot be read');
  });

  it('keeps no script or .npmrc text in its state', () => {
    const dir = npmProject({ '.npmrc': 'script-shell=./my-shell\n' });
    writeFiles(dir, { 'a.js': '2;\n' });
    expect(messageOf(stop(dir))).toContain(NOT_AGREED);
    const state = readFileSync(path.join(dir, `${BRAND.stateDir}/local/stop-check.json`), 'utf8');
    expect(state).not.toMatch(/my-shell|mark\.js/);
  });
});

describe('what Claude gets of the output (HOOK-1)', () => {
  // Built at run time, so this file holds no likely secret.
  const TOKEN = `ghp_${'a1B2'.repeat(9)}`;

  it('leaves out a line with a likely secret, also one the 200-character cut would split', () => {
    const lines = quotedOutput(`ok\ntoken ${TOKEN}\n${'x'.repeat(190)} ${TOKEN}\n`, {});
    expect(lines).toEqual([
      '> ok',
      '> [line left out: it may hold a secret (GitHub token)]',
      '> [line left out: it may hold a secret (GitHub token)]',
    ]);
  });

  it('leaves out the body of a private key', () => {
    const [begin, end] = ['BEGIN', 'END'].map((word) => `-----${word} RSA PRIVATE KEY-----`);
    expect(quotedOutput(`before\n${begin ?? ''}\nMIIabc\n${end ?? ''}\nafter\n`, {})).toEqual([
      '> before',
      '> [private key left out]',
      '> after',
    ]);
    expect(quotedOutput(`${begin ?? ''}\nMIIabc`, {}).join('\n')).not.toContain('MIIabc');
  });

  it("hides the value of the user's own secret variables, whatever shape they have", () => {
    const env = { DB_PASSWORD: 'correct horse', SHORT_KEY: 'abc', EDITOR: 'some-editor' };
    expect(quotedOutput('login correct horse abc some-editor', env)).toEqual([
      '> login [hidden] abc some-editor',
    ]);
  });

  it('hides the whole of a secret that another, shorter one stands inside', () => {
    const env = { DB_PASSWORD: 'correct horse', BACKUP_PASSWORD: 'my correct horse battery' };
    expect(quotedOutput('login my correct horse battery', env)).toEqual(['> login [hidden]']);
  });

  it.each(['GITHUB_PAT', 'SMTP_PASS', 'DB_PWD', 'MY_AUTH'])('hides the value of %s', (name) => {
    expect(quotedOutput('login correct horse', { [name]: 'correct horse' })).toEqual(['> login [hidden]']);
  });

  it('keeps the working folder, which PWD and OLDPWD hold, readable', () => {
    const env = { PWD: '/work/project', OLDPWD: '/work/project' };
    expect(quotedOutput('at /work/project/a.js', env)).toEqual(['> at /work/project/a.js']);
  });

  it.each([
    ['a colour code', '\u001b[31m'],
    ['a link', '\u001b]8;;https://example.com\u0007'],
  ])('finds a secret %s splits', (_name, sequence) => {
    const split = (text: string): string => `${text.slice(0, 6)}${sequence}${text.slice(6)}`;
    const env = { DB_PASSWORD: 'correct horse' };
    expect(quotedOutput(`${split(TOKEN)}\nlogin ${split('correct horse')}`, env)).toEqual([
      '> [line left out: it may hold a secret (GitHub token)]',
      '> login [hidden]',
    ]);
  });

  it('keeps under the 10,000 characters Claude Code injects', () => {
    const lines = quotedOutput(`${'y'.repeat(5000)}\n\n`.repeat(100), {});
    expect(lines).toHaveLength(39);
    expect(lines.join('\n').length).toBeLessThan(9000);
  });
});
