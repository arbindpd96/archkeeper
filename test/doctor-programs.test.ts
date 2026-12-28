import { chmodSync, copyFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { programsFor } from '../src/cli/doctor-programs.js';
import { fakeBin, realTemp, REPO_ROOT, stubEnv, writeFiles } from './helpers.js';

const POSIX = process.platform !== 'win32';

/** A stand-in program that notes where and how it ran, and prints `says`; the only one on PATH beside the system's. */
function standIn(name: string, says: string, exit = 0): { folder: string; log: string } {
  const log = path.join(realTemp(), 'log');
  const script = `#!/bin/sh\necho "$PWD|$*|$DISABLE_AUTOUPDATER" >> '${log}'\necho '${says}'\nexit ${String(exit)}\n`;
  const folder = fakeBin(name, script);
  stubEnv('PATH', folder);
  return { folder, log };
}

describe('the self-test of the built hooks (#42)', () => {
  it('passes for each, and leaves nothing in the project', () => {
    const root = realTemp();
    const built = path.join(REPO_ROOT, 'dist/hooks');
    const hooks = readdirSync(built).filter((name) => name.endsWith('.mjs'));
    for (const name of hooks) copyFileSync(path.join(built, name), path.join(root, name));
    const { selfTest } = programsFor(root);
    expect(hooks.map((name) => `${name} ${String(selfTest(name))}`)).toEqual(
      hooks.map((name) => `${name} 0`),
    );
    expect(hooks.length).toBeGreaterThan(5);
    expect(readdirSync(root, { recursive: true }).sort()).toEqual([...hooks].sort());
  });
});

describe.runIf(POSIX)('programsFor (#42)', () => {
  it('asks claude its version, in its own folder and with no update', () => {
    const root = realTemp();
    const { folder, log } = standIn('claude', '2.1.290 (Claude Code)');
    expect(programsFor(root).version('claude')).toBe('2.1.290');
    const [cwd = '', args, quiet] = readFileSync(log, 'utf8').trim().split('|');
    expect(path.basename(cwd)).toBe(path.basename(folder));
    expect([args, quiet]).toEqual(['--version', '1']);
  });

  it('asks node its version in the project, as a version manager picks one by folder', () => {
    const root = realTemp();
    const { log } = standIn('node', 'v20.1.0');
    expect(programsFor(root).version('node')).toBe('20.1.0');
    expect(readFileSync(log, 'utf8')).toContain(`${path.basename(root)}|--version`);
  });

  it('starts no node to learn the version of the one that runs doctor', () => {
    stubEnv('PATH', path.dirname(process.execPath));
    expect(programsFor(realTemp()).version('node')).toBe(process.versions.node);
  });

  it('tells a missing program from one that gives no version', () => {
    standIn('claude', 'hunter2');
    expect(programsFor(realTemp()).version('claude')).toBeNull();
    expect(programsFor(realTemp()).version('node')).toBeUndefined();
    standIn('claude', '2.1.290', 3);
    expect(programsFor(realTemp()).version('claude')).toBeNull();
  });

  it('never starts a claude that the repository or a node_modules ships', () => {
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
    expect(programsFor(project).version('claude')).toBeUndefined();
    expect(programsFor(realTemp()).version('claude')).toBe('2.1.290');
  });

  it('runs a self-test outside the project and gives its exit code', () => {
    const script =
      "import { writeSync } from 'node:fs';\nwriteSync(1, process.cwd());\nprocess.exit(process.argv[2] === '--self-test' && process.cwd() !== import.meta.dirname ? 7 : 1);\n";
    const root = realTemp({ 'hooks/one.mjs': script });
    expect(tmpdir()).not.toBe(root);
    expect(programsFor(root).selfTest('hooks/one.mjs')).toBe(7);
  });
});
