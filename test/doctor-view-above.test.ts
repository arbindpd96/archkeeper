import { existsSync, mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { canSymlink, realTemp, writeFiles } from './helpers.js';

const linksWork = canSymlink();
// macOS shows every folder of the data volume under this one too, each by a real path of its own.
const ALIAS = '/System/Volumes/Data';

describe('doctorView above the project', () => {
  const MEMORY = { 'CLAUDE.md': 'top\n', '.claude/CLAUDE.md': 'inner\n', 'CLAUDE.local.md': 'own\n' };

  it('reads only the three memory files, up to the git root and no further', () => {
    const top = realTemp({ 'CLAUDE.md': 'beyond\n' });
    const repo = path.join(top, 'repo');
    writeFiles(repo, { ...MEMORY, 'AGENTS.md': 'x\n', '.git/HEAD': '', 'packages/app/a.md': '' });
    const above = doctorView(path.join(repo, 'packages/app'), realTemp()).above();
    expect(above.map(({ project, home }) => [project, home])).toEqual([
      ['app', false],
      ['packages/app', false],
    ]);
    const root = above[1];
    expect(Object.keys(MEMORY).map((file) => root?.read(file))).toEqual(Object.values(MEMORY));
    expect(root?.real('AGENTS.md')).toEqual({ kind: 'file', path: 'AGENTS.md' });
    for (const file of ['AGENTS.md', '.git/HEAD', 'packages/app/a.md', './AGENTS.md']) {
      expect([root?.read(file), root?.bytes(file), root?.size(file)]).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
    }
  });

  it.each([
    ['at the home folder', '', [false, true]],
    ['above the home folder', '..', [false, true, false]],
  ])('lists but never reads the home folder and those above it, with the git root %s', (_name, up, homes) => {
    const top = realTemp();
    const home = path.join(top, 'user');
    writeFiles(top, MEMORY);
    writeFiles(home, { ...MEMORY, 'code/CLAUDE.md': 'code\n', 'code/app/CLAUDE.md': 'app\n' });
    mkdirSync(path.join(home, up, '.git'));
    const view = doctorView(path.join(home, 'code/app'), home);
    const [code, ...closed] = view.above();
    expect(view.above().map((folder) => folder.home)).toEqual(homes);
    expect([view.read('CLAUDE.md'), code?.read('CLAUDE.md')]).toEqual(['app\n', 'code\n']);
    for (const folder of closed) {
      for (const file of Object.keys(MEMORY)) {
        expect(folder.real(file)).toEqual({ kind: 'file', path: file });
        expect([folder.read(file), folder.bytes(file), folder.size(file)]).toEqual([
          undefined,
          undefined,
          undefined,
        ]);
      }
    }
  });

  it.skipIf(!linksWork)('never reads the user memory where ~/.claude is a link into the repository', () => {
    const home = realTemp({
      'dot/.claude/CLAUDE.md': 'mine\n',
      'dot/CLAUDE.md': 'repo\n',
      'dot/app/a.md': '',
    });
    mkdirSync(path.join(home, 'dot/.git'));
    symlinkSync('dot/.claude', path.join(home, '.claude'));
    const [dot] = doctorView(path.join(home, 'dot/app'), home).above();
    expect(dot?.read('CLAUDE.md')).toBe('repo\n');
    expect(dot?.read('.claude/CLAUDE.md')).toBeUndefined();
  });

  it.skipIf(!existsSync(ALIAS))('knows the home folder by another real path', () => {
    const home = realTemp({ ...MEMORY, 'code/app/CLAUDE.md': 'app\n' });
    mkdirSync(path.join(home, '.git'));
    const alias = path.join(ALIAS, home);
    expect(realpathSync.native(alias)).toBe(alias);
    const [code, top, ...over] = doctorView(path.join(alias, 'code/app'), home).above();
    expect([code?.home, top?.home, over]).toEqual([false, true, []]);
    expect(Object.keys(MEMORY).map((file) => top?.read(file))).toEqual([undefined, undefined, undefined]);
    expect(doctorView(alias, home).read('CLAUDE.md')).toBeUndefined();
    expect(doctorView(path.join(alias, '.claude'), home).read('CLAUDE.md')).toBeUndefined();
  });

  it.each([
    ['the home folder', 'user'],
    ['a folder above it', '.'],
    ['the Claude Code user folder', 'user/.claude'],
  ])('reads and walks nothing in a project that is %s', (_name, project) => {
    const top = realTemp({ 'CLAUDE.md': 'a\n', 'user/CLAUDE.md': 'b\n', 'user/.claude/CLAUDE.md': 'c\n' });
    const view = doctorView(path.join(top, project), path.join(top, 'user'));
    expect(view.real('CLAUDE.md').kind).toBe('file');
    expect(view.read('CLAUDE.md')).toBeUndefined();
    expect(view.walk()).toEqual({ files: [], capped: false, unread: [''] });
  });
});
