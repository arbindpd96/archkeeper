import { chmodSync, existsSync, realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { gitState, trackedFiles, trackedFolders } from '../src/cli/git-state.js';
import { gitRunner, repositoryRoot } from '../src/hooks/runtime/git.js';
import { projectStatus } from '../src/hooks/runtime/git-status.js';
import { absoluteFolders } from '../src/hooks/runtime/tools.js';
import { canSymlink, git, stubEnv, tempDir, tempRepo, writeFiles } from './helpers.js';

const CALLERS: [string, (project: string) => unknown][] = [
  ['gitState', gitState],
  ['trackedFiles', trackedFiles],
  ['trackedFolders', (project) => trackedFolders(project, ['src'])],
  ['projectStatus', (project) => projectStatus(project, true)],
  ['doctorView.ignored', (project) => doctorView(realpathSync.native(project), tempDir()).ignored(['a.md'])],
  ['doctorView.walk', (project) => doctorView(realpathSync.native(project), tempDir()).walk()],
];

// A program that only leaves a marker, put first on PATH.
function plantGit(folder: string): () => boolean {
  const marker = path.join(tempDir(), 'ran');
  const stub = `#!/bin/sh\ntouch '${marker}'\nexit 1\n`;
  writeFiles(folder, { git: stub, 'git.exe': stub });
  for (const name of ['git', 'git.exe']) chmodSync(path.join(folder, name), 0o755);
  stubEnv('PATH', [folder, process.env.PATH ?? ''].join(path.delimiter));
  return () => existsSync(marker);
}

describe.each(CALLERS)('the git %s runs', (_name, call) => {
  it.each([
    ['node_modules/.bin of the monorepo, as npm run puts it on PATH', true, 'node_modules/.bin'],
    ['a node_modules/.bin above a project in no repository', false, 'node_modules/.bin'],
    ['another folder of the monorepo', true, 'tools/bin'],
  ])('is never one from %s', (_place, inRepository, folder) => {
    const files = { 'packages/app/a.md': 'a\n' };
    const top = inRepository ? tempRepo(files) : tempDir();
    if (!inRepository) writeFiles(top, files);
    const ran = plantGit(path.join(top, folder));
    call(path.join(top, 'packages/app'));
    expect(ran()).toBe(false);
  });
});

describe('gitRunner', () => {
  it.skipIf(!canSymlink())('takes no git from a link to a node_modules/.bin outside the repository', () => {
    const repo = tempRepo({ 'a.md': 'a\n' });
    const other = tempDir();
    const ran = plantGit(path.join(other, 'node_modules/.bin'));
    symlinkSync(path.join(other, 'node_modules/.bin'), path.join(other, 'tools'));
    stubEnv('PATH', [path.join(other, 'tools'), process.env.PATH ?? ''].join(path.delimiter));
    expect(trackedFiles(repo)).toEqual(['a.md']);
    expect(ran()).toBe(false);
  });

  it('still finds the git of the machine past the folders it leaves out', () => {
    const repo = tempRepo({ 'packages/app/a.md': 'a\n' });
    plantGit(path.join(repo, 'node_modules/.bin'));
    expect(trackedFiles(path.join(repo, 'packages/app'))).toEqual(['a.md']);
  });

  it('leaves out the node_modules/.bin of the repository a linked worktree lies in', () => {
    const repo = tempRepo({ 'a.md': 'a\n' });
    const worktree = path.join(repo, '.trees/one');
    git(repo, 'worktree', 'add', '-q', worktree);
    const ran = plantGit(path.join(repo, 'node_modules/.bin'));
    expect(trackedFiles(worktree)).toEqual(['a.md']);
    expect(repositoryRoot(worktree)).toBe(worktree);
    expect(ran()).toBe(false);
  });

  it('gives git no GIT_* variable of its caller but the ceiling', () => {
    const repo = tempRepo({ 'a.md': 'a\n' });
    const other = tempRepo({ 'b.md': 'b\n' });
    const marker = path.join(tempDir(), 'ran');
    stubEnv('GIT_DIR', path.join(other, '.git'));
    stubEnv('GIT_WORK_TREE', other);
    stubEnv('GIT_INDEX_FILE', path.join(other, '.git/index'));
    stubEnv('GIT_CONFIG_COUNT', '1');
    stubEnv('GIT_CONFIG_KEY_0', 'core.fsmonitor');
    stubEnv('GIT_CONFIG_VALUE_0', `touch '${marker}'; false`);
    stubEnv('GIT_EXEC_PATH', other);
    stubEnv('GIT_TRACE', path.join(other, 'trace'));
    expect(trackedFiles(repo)).toEqual(['a.md']);
    expect(gitState(repo)).toBe('clean');
    expect(existsSync(marker) || existsSync(path.join(other, 'trace'))).toBe(false);
  });

  it('ends every call at its shared deadline', () => {
    const run = gitRunner(tempRepo({ 'a.md': '' }), 0)?.(['--version']);
    expect(run?.status).toBeNull();
  });

  it('finds the nearest repository, with no git on PATH', () => {
    const repo = tempRepo({ 'a/b/c.md': '' });
    stubEnv('PATH', '');
    expect(repositoryRoot(path.join(repo, 'a/b'))).toBe(repo);
  });
});

describe('absoluteFolders', () => {
  it('leaves out a folder in a node_modules, in any case, and keeps one that only sounds like it', () => {
    const base = tempDir();
    const kept = [path.join(base, 'bin'), path.join(base, 'node_modules_old/bin')];
    const out = ['node_modules/.bin', 'Node_Modules/x/bin', 'node_modules'].map((name) =>
      path.join(base, name),
    );
    expect(absoluteFolders([...out, ...kept].join(path.delimiter))).toEqual(kept);
  });
});
