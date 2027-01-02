import { chmodSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectView } from '../src/cli/project-view.js';
import { namedCommands } from '../src/core/command-table.js';
import { detectStack } from '../src/core/detect.js';
import { directDependencies } from '../src/core/direct-dependencies.js';
import { openView } from '../src/core/open-view.js';
import type { ProjectView } from '../src/core/stack-profile.js';
import { packageJson, viewOf } from './command-roots.js';
import { tempDir, writeFiles } from './helpers.js';
import { runInit, runUpdate } from './init-helpers.js';

const isRoot = process.getuid?.() === 0;
const closes = process.platform !== 'win32' && !isRoot;

function failing(code: string): ProjectView {
  const fail = (): never => {
    throw Object.assign(new Error(code), { code });
  };
  return { ...viewOf({}), read: fail, list: fail };
}

describe('a file or folder that may not be read', () => {
  it.each(['EACCES', 'EPERM'])('counts as absent, with one warning: %s', (code) => {
    const warnings: Parameters<typeof openView>[1] = [];
    const view = openView(failing(code), warnings);
    expect([view.list('a'), view.list('a'), view.read('b'), view.read('b')]).toEqual([
      [],
      [],
      undefined,
      undefined,
    ]);
    expect(warnings.map(({ file }) => file)).toEqual(['a', 'b']);
  });

  it('is not what another failure is', () => {
    expect(() => openView(failing('EIO')).read('a')).toThrow('EIO');
  });

  it.runIf(closes)('stops no detection, and each is named in a warning', () => {
    const dir = tempDir();
    const shut = ['packages/data', 'packages/web/package.json', 'Makefile', '.pre-commit-config.yaml'];
    writeFiles(dir, {
      'package.json': packageJson(['test'], { workspaces: ['packages/*'] }),
      'packages/data/x': '',
      'packages/web/package.json': '{}',
      'packages/api/package.json': JSON.stringify({ dependencies: { react: '19.0.0' } }),
      Makefile: 'lint:\n\tx\n',
      '.pre-commit-config.yaml': '',
      'go.mod': '',
      '.github/workflows/ci.yml': 'run: go test ./...\n',
      'main.go': 'package main\n',
    });
    const all = [...shut, 'main.go'].map((file) => path.join(dir, file));
    for (const file of all) chmodSync(file, 0o000);
    try {
      const view = projectView(realpathSync.native(dir));
      const profile = detectStack(view);
      expect(profile.frameworks).toEqual(['react']);
      expect(profile.warnings.map(({ file }) => file).sort()).toEqual([...shut, 'main.go'].sort());
      expect([...directDependencies(view).ts]).toEqual(['react']);
      const commands = namedCommands(profile, profile.stack, view).map(({ command }) => command);
      expect(commands).toEqual(['npm run test', 'go test ./...']);
    } finally {
      for (const file of all) chmodSync(file, 0o700);
    }
  });

  it.runIf(closes)('stops neither setup nor update', async () => {
    const dir = tempDir();
    writeFiles(dir, {
      'package.json': packageJson(['test'], { workspaces: ['packages/*'] }),
      'packages/data/x': '',
      Makefile: 'lint:\n\tx\n',
    });
    const shut = ['packages/data', 'Makefile'];
    const tracked = ['package.json', 'Makefile'];
    for (const file of shut) chmodSync(path.join(dir, file), 0o000);
    try {
      const runs = [
        await runInit(dir, ['--yes'], { tracked }),
        await runUpdate(dir, ['--yes'], { tracked }),
        await runUpdate(dir, ['--check'], { tracked }),
      ];
      expect(runs.map(({ code, stderr }) => (code === 0 ? '' : stderr))).toEqual(['', '', '']);
      for (const { stdout, stderr } of runs.slice(0, 2)) {
        for (const file of shut) expect(`${stdout}${stderr}`).toContain(file);
      }
    } finally {
      for (const file of shut) chmodSync(path.join(dir, file), 0o700);
    }
  });
});
