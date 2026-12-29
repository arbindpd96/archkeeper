import { spawnSync } from 'node:child_process';
import { realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import type { MemoryView } from '../src/core/doctor/view.js';
import { addSubmodule, canSymlink, git, tempDir, tempRepo, writeFiles } from './helpers.js';

const NONE: ReadonlySet<string> = new Set();

function viewOf(dir: string): MemoryView {
  return doctorView(realpathSync.native(dir), tempDir());
}

describe('ignored, past links and in repositories of their own (#42)', () => {
  it.skipIf(!canSymlink())(
    'asks about the place a path through a link names, and about a link itself',
    () => {
      const repo = tempRepo({
        '.gitignore': 'real/x.md\nCLAUDE.local.md\n',
        'real/a.md': '',
        'AGENTS.md': '',
      });
      symlinkSync('real', path.join(repo, 'link'));
      symlinkSync('AGENTS.md', path.join(repo, 'CLAUDE.local.md'));
      symlinkSync('gone', path.join(repo, 'dangling'));
      symlinkSync(tempDir(), path.join(repo, 'out'));
      const paths = ['link/x.md', 'link/a.md', 'CLAUDE.local.md', 'dangling/a.md', 'out/a.md'];
      expect(viewOf(repo).ignored(paths)).toEqual({
        ignored: new Set(['link/x.md', 'CLAUDE.local.md']),
        inSubmodule: NONE,
        unanswered: new Set(['dangling/a.md', 'out/a.md']),
      });
    },
  );

  it('says a nested clone in an ignored folder is ignored, since only this machine has it', () => {
    const repo = tempRepo({ '.gitignore': 'tmp/\n/lone/\n' });
    for (const clone of ['tmp/clone', 'lone', 'kept']) {
      writeFiles(repo, { [`${clone}/a.md`]: '', [`${clone}/deep/.git`]: '' });
      git(path.join(repo, clone), 'init', '-q');
    }
    const files = ['tmp/clone/a.md', 'lone/a.md', 'lone/deep/b.md', 'kept/a.md', 'kept/deep/b.md'];
    expect(viewOf(repo).ignored(files)).toEqual({
      ignored: new Set(files.slice(0, 3)),
      inSubmodule: new Set(files.slice(3)),
      unanswered: NONE,
    });
  });

  it.skipIf(!canSymlink())('puts every path in one set, or git itself says that it is not ignored', () => {
    const repo = tempRepo({ '.gitignore': 'tmp/\n*.log\n!kept.log\n', 'real/a.md': '', 'AGENTS.md': '' });
    addSubmodule(repo, 'sub', { 'a.md': '' });
    writeFiles(repo, { 'tmp/clone/.git': '', 'clone/.git': '' });
    const links = { link: 'real', gone: 'nowhere', out: tempDir(), 'file-link': 'AGENTS.md', loop: 'loop' };
    for (const [name, target] of Object.entries(links)) symlinkSync(target, path.join(repo, name));
    const folders = ['', 'tmp/', 'real/', 'sub/', 'tmp/clone/', 'clone/', 'absent/', 'AGENTS.md/', '../'];
    const names = [
      'a.md',
      'a.log',
      'kept.log',
      'e\u0301.md',
      '\u00e9.log',
      'b "c".md',
      'x\0',
      'y'.repeat(5_000),
    ];
    const within = [...folders, ...Object.keys(links).map((name) => `${name}/`)];
    const paths = [...within.flatMap((folder) => names.map((name) => folder + name)), ...Object.keys(links)];
    const answer = viewOf(repo).ignored(paths);
    const setsWith = (one: string): number =>
      [answer.ignored, answer.inSubmodule, answer.unanswered].filter((set) => set.has(one)).length;
    const free = paths.filter((one) => setsWith(one) === 0);
    expect(paths.filter((one) => setsWith(one) > 1)).toEqual([]);
    const real = free.map((one) => one.replace(/^link\//, 'real/'));
    const check = spawnSync('git', ['check-ignore', '--stdin', '-z'], { cwd: repo, input: real.join('\0') });
    expect([check.status, check.stdout.toString()]).toEqual([1, '']);
    expect(free).toEqual(
      expect.arrayContaining(['a.md', 'kept.log', 'e\u0301.md', 'link/a.md', 'gone', 'out', 'absent/a.md']),
    );
  });
});
