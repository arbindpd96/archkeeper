import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
} from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { claudeFindings, nodeFindings, programsFor } from '../src/cli/doctor-programs.js';
import type { SlowGit } from '../src/core/doctor/install.js';
import { fakeBin, realTemp, REPO_ROOT, stubEnv, writeFiles } from './helpers.js';

const POSIX = process.platform !== 'win32';
/** What each built hook that starts git holds, as `startsGit` looks for it. */
const ASKS_GIT = '// --no-optional-locks -c core.fsmonitor=false\n';

/** A stand-in program that notes where and how it ran, and prints `says`; the only one on PATH. */
function standIn(name: string, says: string, exit = 0): { folder: string; log: string } {
  const log = path.join(realTemp(), 'log');
  const script = `#!/bin/sh\necho "$PWD|$*|$DISABLE_AUTOUPDATER|$PATH" >> '${log}'\necho '${says}'\nexit ${String(exit)}\n`;
  const folder = fakeBin(name, script);
  stubEnv('PATH', folder);
  return { folder, log };
}

/** Puts folders of a repository, and a relative one, on PATH before `folder`, as npm, npx and direnv may. */
function plantBefore(repo: string, folder: string): void {
  const planted = ['bin', 'node_modules/.bin'].map((name) => path.join(repo, name));
  for (const one of planted) mkdirSync(one, { recursive: true });
  stubEnv('PATH', [...planted, '.', folder].join(path.delimiter));
}

describe('the self-test of the built hooks (#42)', () => {
  it('passes for each, and leaves nothing in the project', () => {
    const root = realTemp();
    const built = path.join(REPO_ROOT, 'dist/hooks');
    const hooks = readdirSync(built).filter((name) => name.endsWith('.mjs'));
    for (const name of hooks) copyFileSync(path.join(built, name), path.join(root, name));
    const { selfTest } = programsFor(root, 60_000);
    expect(hooks.map((name) => `${name} ${JSON.stringify(selfTest(name))}`)).toEqual(
      hooks.map((name) => `${name} 0`),
    );
    expect(hooks.length).toBeGreaterThan(5);
    expect(readdirSync(root, { recursive: true }).sort()).toEqual([...hooks].sort());
  });

  it('runs outside the project, with no folder of the repository on PATH', () => {
    const script = [
      "import { writeFileSync } from 'node:fs';",
      "import path from 'node:path';",
      "const log = path.join(import.meta.dirname, 'log');",
      'writeFileSync(log, JSON.stringify([process.cwd(), process.env.PATH, process.argv[2]]));',
      'process.exit(7);',
    ].join('\n');
    const root = realTemp({ 'hooks/one.mjs': script });
    const trusted = realTemp();
    plantBefore(root, trusted);
    expect(programsFor(root).selfTest('hooks/one.mjs')).toBe(7);
    const [cwd, folders, arg] = JSON.parse(readFileSync(path.join(root, 'hooks/log'), 'utf8')) as string[];
    expect(path.relative(root, cwd ?? root)).toMatch(/^\.\./);
    expect([folders, arg]).toEqual([trusted, '--self-test']);
  });

  it('starts no more once the time they share is over', () => {
    const root = realTemp({
      'slow.mjs': 'setInterval(() => {}, 1_000);\n',
      'next.mjs':
        "import { writeFileSync } from 'node:fs';\nwriteFileSync(`${import.meta.filename}.ran`, '');\n",
    });
    const { selfTest } = programsFor(root, 300);
    expect(selfTest('slow.mjs')).toBeNull();
    expect(selfTest('next.mjs')).toBeNull();
    expect(existsSync(path.join(root, 'next.mjs.ran'))).toBe(false);
    expect(programsFor(root).selfTest('next.mjs')).toBe(0);
  });

  it.runIf(POSIX)('is left out beside a slow git for each hook that starts git, and for no guard', () => {
    const root = realTemp();
    const built = path.join(REPO_ROOT, 'dist/hooks');
    const hooks = readdirSync(built).filter((name) => name.endsWith('.mjs'));
    for (const name of hooks) copyFileSync(path.join(built, name), path.join(root, name));
    stubEnv('PATH', fakeBin('git', '#!/bin/sh\n/bin/sleep 1.1\n'));
    const { selfTest } = programsFor(root, 60_000);
    const answers = hooks.map((name) => [name, selfTest(name)] as const);
    const leftOut = answers.filter(([, answer]) => answer !== 0);
    const names = ['duplicates', 'pre-compact', 'session-start', 'turn-checks'].map((name) => `${name}.mjs`);
    expect(leftOut.map(([name]) => name).sort()).toEqual(names);
    for (const [, answer] of leftOut) expect((answer as SlowGit).gitMs).toBeGreaterThan(1_000);
  });

  it.runIf(POSIX)('counts the first start of a git so slow that the second one is cut off', () => {
    const root = realTemp({ 'asks.mjs': `${ASKS_GIT}process.exit(0);\n` });
    stubEnv('PATH', fakeBin('git', '#!/bin/sh\nexec /bin/sleep 4.5\n'));
    const answer = programsFor(root).selfTest('asks.mjs') as SlowGit;
    expect(answer.gitMs).toBeGreaterThanOrEqual(4_500);
  });

  it.runIf(POSIX)('names a git of under a second only for a hook that starts it and did not end', () => {
    const hangs = 'setInterval(() => {}, 1_000);\n';
    const root = realTemp({
      'asks.mjs': `${ASKS_GIT}${hangs}`,
      'ends.mjs': `${ASKS_GIT}process.exit(0);\n`,
      'plain.mjs': hangs,
    });
    stubEnv('PATH', fakeBin('git', '#!/bin/sh\nexec /bin/sleep 0.4\n'));
    expect(programsFor(root).selfTest('ends.mjs')).toBe(0);
    expect((programsFor(root, 300).selfTest('asks.mjs') as SlowGit).gitMs).toBeGreaterThanOrEqual(400);
    expect(programsFor(root, 300).selfTest('plain.mjs')).toBeNull();
    stubEnv('PATH', realTemp());
    expect(programsFor(root, 300).selfTest('asks.mjs')).toBeNull();
  });
});

describe.runIf(POSIX)('the version of claude (#42)', () => {
  it('is asked in its own folder, with no update and no folder of the repository on PATH', () => {
    const root = realTemp();
    const { folder, log } = standIn('claude', '2.1.290 (Claude Code)');
    plantBefore(root, folder);
    expect(programsFor(root).version('claude')).toBe('2.1.290');
    const [cwd = '', args, quiet, folders] = readFileSync(log, 'utf8').trim().split('|');
    expect(path.basename(cwd)).toBe(path.basename(folder));
    expect([args, quiet, folders]).toEqual(['--version', '1', folder]);
  });

  it('is told from a missing program and from one that gives none', () => {
    standIn('claude', 'hunter2');
    expect(programsFor(realTemp()).version('claude')).toEqual({ without: 'silent' });
    expect(programsFor(realTemp()).version('node')).toEqual({ without: 'none' });
    standIn('claude', '2.1.290', 3);
    expect(programsFor(realTemp()).version('claude')).toEqual({ without: 'silent' });
  });

  it('is never asked of one that the repository or a node_modules ships', () => {
    const repo = realTemp();
    const project = path.join(repo, 'packages/app');
    mkdirSync(path.join(repo, '.git'));
    mkdirSync(project, { recursive: true });
    const { folder } = standIn('claude', '2.1.290');
    const text = readFileSync(path.join(folder, 'claude'), 'utf8');
    const planted = ['bin/claude', 'node_modules/.bin/claude'];
    writeFiles(repo, Object.fromEntries(planted.map((file) => [file, text])));
    for (const file of planted) chmodSync(path.join(repo, file), 0o755);
    stubEnv('PATH', planted.map((file) => path.dirname(path.join(repo, file))).join(path.delimiter));
    expect(programsFor(project).version('claude')).toEqual({ without: 'untrusted' });
    mkdirSync(path.join(project, '.git'));
    expect(programsFor(project).version('claude')).toEqual({ without: 'untrusted' });
    stubEnv('HOME', repo);
    expect(programsFor(project).version('claude')).toBe('2.1.290');
    expect(programsFor(realTemp()).version('claude')).toBe('2.1.290');
  });
});

describe('a claude.cmd on Windows, as npm installs it', () => {
  it('is found and not started', () => {
    stubEnv('PATH', realTemp({ 'claude.cmd': '@exit 1\r\n' }));
    const platform = vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
    const answer = programsFor(realTemp()).version('claude');
    platform.mockRestore();
    expect(answer).toEqual({ without: 'unasked' });
    expect(claudeFindings(answer)[0]?.problem).toContain('a script or a link to another program');
  });
});

describe.runIf(POSIX)('the version of node (#42)', () => {
  it('is known without a start for the one that runs doctor', () => {
    stubEnv('PATH', path.dirname(process.execPath));
    expect(programsFor(realTemp()).version('node')).toBe(process.versions.node);
  });

  it('is not asked of a version manager, whose script or link picks a program by folder', () => {
    const script = standIn('node', 'v20.1.0');
    expect(programsFor(realTemp()).version('node')).toEqual({ without: 'unasked' });
    const manager = standIn('volta-shim', 'v20.1.0');
    symlinkSync('volta-shim', path.join(manager.folder, 'node'));
    expect(programsFor(realTemp()).version('node')).toEqual({ without: 'unasked' });
    expect([script.log, manager.log].map((log) => existsSync(log))).toEqual([false, false]);
    const [found] = nodeFindings({ without: 'unasked' });
    expect(found?.severity).toBe('info');
    expect(found?.fix).toMatch(/^run node --version in the project; if it is too old, install /);
  });

  it('is not asked of the only one on PATH when a relative folder holds it', () => {
    const root = realTemp({ 'tools/node': '#!/bin/sh\n' });
    chmodSync(path.join(root, 'tools/node'), 0o755);
    stubEnv('PATH', 'tools');
    expect(programsFor(root).version('node')).toEqual({ without: 'untrusted' });
  });
});
