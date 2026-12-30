import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { outliveClosedPipes } from '../src/cli/output.js';
import { BRAND } from '../src/core/brand.js';
import {
  commitFiles,
  fixtureCopy,
  git,
  realTemp,
  REPO_ROOT,
  runCliProcess,
  type RunResult,
  withEnv,
  writeFiles,
} from './helpers.js';

type Closed = 'stdout' | 'stderr';

/** Runs the CLI as a user does, with the reader of the `closed` streams gone before the first write. */
async function runClosed(args: readonly string[], ...closed: readonly Closed[]): Promise<RunResult> {
  const hook = pathToFileURL(path.join(REPO_ROOT, 'scripts/ts-resolve.mjs')).href;
  const bin = path.join(REPO_ROOT, 'src/cli/bin.ts');
  const child = spawn(process.execPath, ['--no-warnings', '--import', hook, bin, ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: withEnv(),
  });
  const read = (name: Closed): Promise<string> => {
    if (!closed.includes(name)) return text(child[name]);
    child[name].destroy();
    return Promise.resolve('');
  };
  const [stdout, stderr] = [read('stdout'), read('stderr')];
  const [status] = (await once(child, 'exit')) as [number | null];
  return { status, stdout: await stdout, stderr: await stderr };
}

const WARNED = { 'CLAUDE.md': 'Read `docs/gone.md` first.\n', 'docs/setup.md': '' };
const CONFIG = path.join(BRAND.stateDir, 'config.json');

describe('a run whose reader has gone', () => {
  it.each([[[]], [['--json']]])(
    'init %j writes everything, and update --check keeps its code',
    async (more) => {
      const { dir } = fixtureCopy('ts-app');
      git(dir, 'init', '-q');
      commitFiles(dir, {}, { message: 'Start' });
      const ran = await runClosed(['init', '--yes', '--cwd', dir, ...more], 'stdout');
      expect(ran).toEqual({ status: 0, stdout: '', stderr: '' });
      const check = ['update', '--check', '--cwd', dir, ...more];
      expect(runCliProcess(check).status).toBe(0);
      expect(await runClosed(check, 'stdout')).toEqual({ status: 0, stdout: '', stderr: '' });
      const config = readFileSync(path.join(dir, CONFIG), 'utf8');
      writeFiles(dir, { [CONFIG]: config.replace('"preset": "medium"', '"preset": "small"') });
      expect(await runClosed(check, 'stdout')).toEqual({ status: 1, stdout: '', stderr: '' });
    },
  );

  it.each([
    { args: ['doctor'], status: 0 },
    { args: ['doctor', '--json'], status: 0 },
    { args: ['doctor', '--strict'], status: 1 },
    { args: ['doctor', '--strict', '--json'], status: 1 },
    { args: ['--help'], status: 0 },
  ])('$args exits $status without a word', async ({ args, status }) => {
    const inProject = [...args, '--cwd', realTemp(WARNED)];
    expect(runCliProcess(inProject).status).toBe(status);
    expect(await runClosed(inProject, 'stdout')).toEqual({ status, stdout: '', stderr: '' });
  });

  it('finishes init and its report when a warning finds stderr closed', async () => {
    const { dir } = fixtureCopy('ts-app');
    const open = runCliProcess(['init', '--yes', '--cwd', fixtureCopy('ts-app').dir]);
    expect(open.stderr).toContain('is not a git repository');
    const ran = await runClosed(['init', '--yes', '--cwd', dir], 'stderr');
    expect(ran.status).toBe(0);
    expect(ran.stdout.split('\n')).toHaveLength(open.stdout.split('\n').length);
    expect(runCliProcess(['update', '--check', '--cwd', dir]).status).toBe(0);
  });

  it('exits 1 on an error it can tell nobody', async () => {
    expect((await runClosed(['--bogus'], 'stdout', 'stderr')).status).toBe(1);
  });
});

describe('outliveClosedPipes', () => {
  const failing = (code: string) => () => {
    const stream = new EventEmitter();
    outliveClosedPipes([stream]);
    stream.emit('error', Object.assign(new Error(`write ${code}`), { code }));
  };

  it.each(['EPIPE', 'EOF'])('drops %s, however often it comes', (code) => {
    expect(failing(code)).not.toThrow();
  });

  it('still throws any other error, such as a full disk', () => {
    expect(failing('ENOSPC')).toThrow('write ENOSPC');
  });
});
