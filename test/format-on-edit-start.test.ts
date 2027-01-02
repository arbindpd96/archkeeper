import { chmodSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { startOf } from '../src/hooks/runtime/format/jobs.js';
import { edit, project } from './format-on-edit-helpers.js';
import { canSymlink, fakeBin, stubEnv, tempDir, writeFiles } from './helpers.js';

const onWindows = process.platform === 'win32';

// It writes down where it started, what a file there says, the settings nearest to the edited file, and its cache.
const STARTER = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const file = process.argv.at(-1);
const read = (from) => (fs.existsSync(from) ? fs.readFileSync(from, 'utf8') : 'none');
const nearest = (folder) => {
  const settings = path.join(folder, 'ruff.toml');
  return fs.existsSync(settings) || folder === path.dirname(folder) ? read(settings) : nearest(path.dirname(folder));
};
const seen = { cwd: process.cwd(), version: read('version.txt'), settings: nearest(path.dirname(file)), noCache: process.env.RUFF_NO_CACHE };
fs.writeFileSync(file, JSON.stringify(seen));
`;

const FILES = { 'app/main.py': 'x = 1\n', 'app/ruff.toml': 'of the app', 'version.txt': 'of the project' };

/** What the starter wrote into the edited file. */
const seenIn = (dir: string): unknown => JSON.parse(readFileSync(path.join(dir, 'app', 'main.py'), 'utf8'));

/** Puts the starter on PATH under this name and returns its real folder. */
function onPath(name: string): string {
  const folder = fakeBin(name, STARTER);
  stubEnv('PATH', [folder, process.env.PATH ?? ''].join(path.delimiter));
  return realpathSync.native(folder);
}

// A compiled program cannot be made up for every system, so these ask only where it would start.
describe('where a compiled ruff would start', () => {
  const COMPILED = '\u007fELF';
  const startIn = (dir: string, program: string): object =>
    startOf({ list: 'formatters', name: 'ruff' }, { program }, dir);

  it('is the project, with nothing changed for it', () => {
    const [dir, tools] = [project({}), realpathSync.native(tempDir())];
    writeFiles(tools, { 'bin/ruff': COMPILED, 'bin/Ruff.exe': COMPILED });
    expect(startIn(dir, path.join(tools, 'bin', 'ruff'))).toEqual({ cwd: dir });
    expect(startIn(dir, path.join(tools, 'bin', 'Ruff.exe'))).toEqual({ cwd: dir });
  });

  it.skipIf(!canSymlink)('is the project for a link to ruff itself', () => {
    const [dir, tools] = [project({}), realpathSync.native(tempDir())];
    writeFiles(tools, { 'real/ruff': COMPILED, 'bin/x': '' });
    symlinkSync(path.join(tools, 'real', 'ruff'), path.join(tools, 'bin', 'ruff'));
    expect(startIn(dir, path.join(tools, 'bin', 'ruff'))).toEqual({ cwd: dir });
  });

  it('is the folder `shims` for a starter there', () => {
    const [dir, tools] = [project({}), realpathSync.native(tempDir())];
    writeFiles(tools, { 'shims/ruff': COMPILED });
    const start = startIn(dir, path.join(tools, 'shims', 'ruff'));
    expect(start).toMatchObject({ cwd: path.join(tools, 'shims'), env: { RUFF_NO_CACHE: 'true' } });
  });
});

describe.skipIf(onWindows)('where format-on-edit starts a tool', () => {
  it.each(['formatters', 'linters'])('starts a script for ruff, one of the %s, in its own folder', (list) => {
    const folder = onPath('ruff');
    const dir = project({ [list]: ['ruff'] });
    writeFiles(dir, FILES);
    expect(edit(dir, 'app/main.py')).toEqual({ kind: 'done' });
    expect(seenIn(dir)).toEqual({ cwd: folder, version: 'none', settings: 'of the app', noCache: 'true' });
  });

  it('starts a link to a program of another name in the folder on PATH that holds the link', () => {
    const program = path.join(fakeBin('starter', STARTER), 'starter');
    const links = realpathSync.native(tempDir());
    symlinkSync(program, path.join(links, 'ruff'));
    stubEnv('PATH', [links, process.env.PATH ?? ''].join(path.delimiter));
    const dir = project({ formatters: ['ruff'] });
    writeFiles(dir, FILES);
    edit(dir, 'app/main.py');
    expect(seenIn(dir)).toMatchObject({ cwd: links });
  });

  it('takes the folder of the real starter where a link on PATH stands in the project', () => {
    const folder = onPath('ruff');
    const dir = project({ formatters: ['ruff'] });
    writeFiles(dir, { ...FILES, 'bin/version.txt': 'of the project' });
    symlinkSync(path.join(folder, 'ruff'), path.join(dir, 'bin', 'ruff'));
    stubEnv('PATH', [path.join(dir, 'bin'), process.env.PATH ?? ''].join(path.delimiter));
    edit(dir, 'app/main.py');
    expect(seenIn(dir)).toMatchObject({ cwd: folder, version: 'none' });
  });

  it('starts ruff from .venv in the project', () => {
    const dir = project({ formatters: ['ruff'] });
    writeFiles(dir, { ...FILES, '.venv/bin/ruff': STARTER });
    chmodSync(path.join(dir, '.venv', 'bin', 'ruff'), 0o755);
    edit(dir, 'app/main.py');
    expect(seenIn(dir)).toMatchObject({ cwd: dir, version: 'of the project' });
  });

  it('starts a command of the config in the project', () => {
    onPath('mycheck');
    const dir = project({ commands: [['mycheck']] });
    writeFiles(dir, FILES);
    edit(dir, 'app/main.py');
    expect(seenIn(dir)).toMatchObject({ cwd: dir, version: 'of the project' });
  });
});
