import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  symlinkSync,
} from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import type { MemoryView } from '../src/core/doctor/view.js';
import {
  addSubmodule,
  canSymlink,
  fakeBin,
  foldsCase,
  git,
  stubEnv,
  tempDir,
  tempRepo,
  writeFiles,
} from './helpers.js';

const POSIX = process.platform !== 'win32';

function viewOf(dir: string): MemoryView {
  return doctorView(realpathSync.native(dir), tempDir());
}

const NONE: ReadonlySet<string> = new Set();

function countGitCalls(): () => string[] {
  const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const log = path.join(tempDir(), 'log');
  writeFiles(path.dirname(log), { log: '' });
  stubEnv('PATH', fakeBin('git', `#!/bin/sh\necho "$*" >> '${log}'\nexec '${real}' "$@"\n`));
  return () => readFileSync(log, 'utf8').split('\n').filter(Boolean);
}

describe('ignored (#42)', () => {
  it('asks the repository ignore files and .git/info/exclude, never a global ignore file', () => {
    const repo = tempRepo({ '.gitignore': '*.log\n', 'kept.log': '' });
    writeFiles(repo, { '.git/info/exclude': 'local/\n', 'global-ignore': 'personal.md\n' });
    const config = path.join(tempDir(), 'config');
    writeFiles(path.dirname(config), {
      config: `[core]\n\texcludesFile = ${path.join(repo, 'global-ignore').replaceAll('\\', '/')}\n`,
    });
    stubEnv('GIT_CONFIG_GLOBAL', config);
    git(repo, 'config', 'core.excludesFile', path.join(repo, 'global-ignore'));
    git(repo, 'add', '-f', 'kept.log');
    const paths = ['a.log', 'local/x.md', 'personal.md', 'kept.log', './sub/b.log', '../out.log'];
    expect(viewOf(repo).ignored(paths)).toEqual({
      ignored: new Set(['a.log', 'local/x.md', './sub/b.log']),
      inSubmodule: NONE,
      unanswered: new Set(['../out.log']),
    });
  });

  it.skipIf(!POSIX)('matches names git quotes, reads as magic or takes for a pattern', () => {
    const names = ['é.t', 'a\nb"\\\x01\x7f\t.t', ':(top)x.t', '[x].t', '-q.t', '"q".t', ' s .t'];
    expect(viewOf(tempRepo({ '.gitignore': '*.t\n' })).ignored(names).ignored).toEqual(new Set(names));
  });

  it('matches a name git gives back composed, however it is spelled', () => {
    const names = ['tmp/e\u0301.md', 'tmp/\u00e9.md', 'tmp/\u1112\u1161\u11ab "q".md', 'tmp/\u0958.md'];
    const kept = ['e\u0301.md', '\u00e9.md'];
    const answer = viewOf(tempRepo({ '.gitignore': 'tmp/\n' })).ignored([...names, ...kept]);
    expect(answer).toEqual({ ignored: new Set(names), inSubmodule: NONE, unanswered: NONE });
  });

  it.skipIf(!POSIX)(
    'gives no answer for the paths no echo matches when git echoes one it was not asked',
    () => {
      const repo = tempRepo({ 'a.md': '' });
      const script = `#!/bin/sh\ncase "$*" in *get-regexp*) exit 1;; *rev-parse*) echo '${realpathSync.native(repo)}'; echo .git/info/exclude; exit 0;; esac\necho ./a.md; echo ./other.md\n`;
      stubEnv('PATH', fakeBin('git', script));
      expect(viewOf(repo).ignored(['a.md', 'b.md'])).toEqual({
        ignored: new Set(['a.md']),
        inSubmodule: NONE,
        unanswered: new Set(['b.md']),
      });
    },
  );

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
        unanswered: NONE,
      });
    },
  );

  it('tells a path in a submodule from an ignored one, from the repository root and from a package', () => {
    const repo = tempRepo({ 'app/.gitignore': 'tmp/\n' });
    addSubmodule(repo, 'app/one', { 'a.md': '' });
    git(
      repo,
      'update-index',
      '--add',
      '--cacheinfo',
      `160000,${git(repo, 'rev-parse', 'HEAD').trim()},app/two`,
    );
    mkdirSync(path.join(repo, 'app/two'));
    const app = ['one/a.md', 'one/b.md', 'two/c/d.md', 'two/e.md', 'tmp/x', 'b.md', 'one', 'two'];
    const said = (files: readonly string[]): object => ({
      ignored: new Set(files.slice(4, 5)),
      inSubmodule: new Set(files.slice(0, 4)),
      unanswered: NONE,
    });
    expect(viewOf(path.join(repo, 'app')).ignored(app)).toEqual(said(app));
    const root = app.map((file) => `app/${file}`);
    expect(viewOf(repo).ignored(root)).toEqual(said(root));
  });

  it('answers past a thousand submodules, starting git for none of them', () => {
    const repo = tempRepo({ '.gitignore': '*.log\n' });
    const subs = Array.from({ length: 1_000 }, (_, index) => `sub${String(index)}`);
    writeFiles(repo, Object.fromEntries(subs.map((name) => [`${name}/.git`, ''])));
    const inside = subs.map((name) => `${name}/a.md`);
    expect(viewOf(repo).ignored([...inside, 'c.log'])).toEqual({
      ignored: new Set(['c.log']),
      inSubmodule: new Set(inside),
      unanswered: NONE,
    });
  });

  it.skipIf(!foldsCase() || !canSymlink())(
    'gives no answer for the one path git refuses, and the others theirs',
    () => {
      const repo = tempRepo({ '.gitignore': '*.log\n', 'real/a.md': '' });
      symlinkSync('real', path.join(repo, 'link'));
      const paths = [
        'a.log',
        'b.md',
        'LINK/a.md',
        'c.log',
        'd.md',
        'x\0.log',
        'e'.repeat(2_000_000),
        'f.log',
      ];
      expect(viewOf(repo).ignored(paths)).toEqual({
        ignored: new Set(['a.log', 'c.log', 'f.log']),
        inSubmodule: NONE,
        unanswered: new Set(['LINK/a.md', 'x\0.log', 'e'.repeat(2_000_000)]),
      });
    },
  );

  it.skipIf(!POSIX)('gives no answer for a path on which git fails in a way it does not know', () => {
    const stub = '#!/bin/sh\ncase "$*" in *bad*) echo "fatal: something new" >&2; exit 128;; esac\n';
    const repo = tempRepo({ 'a.md': '' });
    const answers = `case "$*" in *get-regexp*) exit 1;; *rev-parse*) echo '${realpathSync.native(repo)}'; echo .git/info/exclude; exit 0;; esac\necho ./a.md\n`;
    stubEnv('PATH', fakeBin('git', `${stub}${answers}`));
    expect(viewOf(repo).ignored(['a.md', 'bad.md', 'worse-bad.md'])).toEqual({
      ignored: new Set(['a.md']),
      inSubmodule: NONE,
      unanswered: new Set(['bad.md', 'worse-bad.md']),
    });
  });

  it.skipIf(!POSIX)('checks the repository once for a view, and starts git once for a call', () => {
    const repo = tempRepo({ '.gitignore': '*.log\n' });
    const calls = countGitCalls();
    const view = viewOf(repo);
    for (const file of ['a.log', 'b.log', 'c.md']) view.ignored([file, 'd.md']);
    expect(calls().filter((line) => line.includes('check-ignore')).length).toBe(3);
    expect(calls().length).toBe(5);
  });

  it('answers for more paths than one command line holds', () => {
    const paths = Array.from({ length: 3_000 }, (_, index) => `${'d'.repeat(80)}/${String(index)}.log`);
    expect(viewOf(tempRepo({ '.gitignore': '*7.log\n' })).ignored(paths).ignored.size).toBe(300);
  });

  it('ignores nothing outside a repository, and has no answer without git or with a broken repository', () => {
    const plain = tempDir();
    const broken = tempRepo({ 'a.md': '' });
    writeFiles(broken, { '.git/config': '[core\n' });
    const unanswered = { ignored: NONE, inSubmodule: NONE, unanswered: new Set(['a.md']) };
    expect(viewOf(plain).ignored(['a.md'])).toEqual({ ...unanswered, unanswered: NONE });
    expect(viewOf(broken).ignored(['a.md'])).toEqual(unanswered);
    const repo = tempRepo({ '.gitignore': 'a.md\n' });
    stubEnv('PATH', '');
    expect(viewOf(repo).ignored(['a.md'])).toEqual(unanswered);
  });

  it('answers in a linked worktree and in a submodule, whose git folders lie elsewhere', () => {
    const repo = tempRepo({ '.gitignore': '*.log\n' });
    const worktree = path.join(tempDir(), 'tree');
    git(repo, 'worktree', 'add', '-q', worktree);
    const sub = addSubmodule(repo, 'sub', { '.gitignore': '*.log\n' });
    writeFiles(repo, { '.gitmodules': '[submodule "sub"]\n\tpath = sub\n\turl = ./sub\n' });
    git(repo, 'submodule', 'absorbgitdirs');
    git(sub, 'config', 'core.worktree', '../../../sub');
    for (const project of [worktree, sub]) {
      expect(viewOf(project).ignored(['a.log', 'b.md']).ignored).toEqual(new Set(['a.log']));
    }
  });

  it('does not ask a repository whose core.worktree is another folder, such as the home folder', () => {
    const repo = tempRepo({ '.gitignore': '*.log\n' });
    const home = tempDir();
    writeFiles(home, { '.gitignore': 'secret-name\n' });
    git(repo, 'config', 'core.worktree', home);
    const paths = ['secret-name', 'a.log'];
    expect(viewOf(repo).ignored(paths)).toEqual({
      ignored: NONE,
      inSubmodule: NONE,
      unanswered: new Set(paths),
    });
  });

  it.skipIf(!canSymlink())('does not ask a repository whose info/exclude, or info, is a link', () => {
    const outside = tempDir();
    writeFiles(outside, { exclude: 'secret-name\n' });
    for (const [target, link] of [
      [path.join(outside, 'exclude'), '.git/info/exclude'],
      [outside, '.git/info'],
    ] as const) {
      const repo = tempRepo({ 'a.md': '' });
      const kept = path.join(repo, link);
      renameSync(kept, `${kept}-old`);
      symlinkSync(target, kept);
      expect(viewOf(repo).ignored(['secret-name']).unanswered).toEqual(new Set(['secret-name']));
    }
  });
});

describe('git started by the view', () => {
  it.each([
    ['filter.evil.clean', 'cat'],
    ['filter.evil.process', 'cat'],
    ['extensions.partialClone', 'origin'],
    ['remote.origin.promisor', 'true'],
  ])('is never asked what is ignored where the repository sets %s', (key, value) => {
    const repo = tempRepo({ '.gitignore': 'tmp/\n', 'a.md': '' });
    writeFiles(repo, { 'tmp/b.md': '' });
    git(repo, 'config', key, value);
    const view = viewOf(repo);
    expect(view.ignored(['tmp/b.md']).unanswered).toEqual(new Set(['tmp/b.md']));
    expect(view.walk().files).toEqual(['.gitignore', 'a.md', 'tmp/b.md']);
  });

  it.skipIf(!POSIX)(
    'runs only config, rev-parse and check-ignore, and check-ignore only once config is safe',
    () => {
      const repo = tempRepo({ 'src/a.md': '' });
      const top = realpathSync.native(repo);
      const log = path.join(tempDir(), 'log');
      const script = (exit: number): string =>
        `#!/bin/sh\necho "$*" >> '${log}'\ncase "$*" in *--get-regexp*) exit ${String(exit)};; *rev-parse*) echo '${top}'; echo .git/info/exclude; exit 0;; esac\nexit 1\n`;
      const commands = (exit: number): string[] => {
        writeFiles(path.dirname(log), { log: '' });
        stubEnv('PATH', fakeBin('git', script(exit)));
        const view = viewOf(repo);
        view.ignored(['src/a.md']);
        view.walk();
        return readFileSync(log, 'utf8').split('\n').filter(Boolean);
      };
      const safe = commands(1);
      expect(safe.filter((line) => line.includes('check-ignore')).length).toBeGreaterThan(1);
      for (const line of safe) {
        expect(line).toMatch(
          /^--no-optional-locks -c core\.fsmonitor=false (?:config --show-scope |rev-parse --show-toplevel |-c core\.excludesFile= )/,
        );
      }
      expect(commands(2).filter((line) => line.includes('check-ignore'))).toEqual([]);
    },
  );

  it('starts no program the repository config, its hooks or the project names', () => {
    const marker = path.join(tempDir(), 'ran').replaceAll('\\', '/');
    const evil = `#!/bin/sh\ntouch '${marker}'\n`;
    const repo = tempRepo({ '.gitignore': 'tmp/\n', '.gitattributes': '* diff=evil filter=evil\n' });
    const hooks = ['post-index-change', 'pre-commit', 'fsmonitor-watchman', 'reference-transaction'];
    writeFiles(repo, { git: evil, 'git.exe': evil, 'tmp/a': '' });
    writeFiles(path.join(repo, '.git/hooks'), Object.fromEntries(hooks.map((name) => [name, evil])));
    for (const name of ['git', 'git.exe', ...hooks.map((hook) => `.git/hooks/${hook}`)]) {
      chmodSync(path.join(repo, name), 0o755);
    }
    const keys = ['core.fsmonitor', 'core.pager', 'pager.check-ignore', 'core.sshCommand', 'core.editor'];
    for (const key of [...keys, 'diff.evil.textconv', 'credential.helper', 'alias.check-ignore']) {
      git(repo, 'config', key, key.startsWith('alias') ? `!touch '${marker}'` : `touch '${marker}'`);
    }
    stubEnv('PATH', ['', '.', repo, process.env.PATH ?? ''].join(path.delimiter));
    const view = viewOf(repo);
    expect(view.ignored(['tmp/a']).ignored).toEqual(new Set(['tmp/a']));
    expect(view.walk().files).not.toContain('tmp/a');
    expect(existsSync(marker)).toBe(false);
  });
});
