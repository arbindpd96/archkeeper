import { mkdirSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { activeFeature } from '../src/hooks/runtime/memory/active-feature.js';
import { preCompact } from '../src/hooks/runtime/memory/pre-compact.js';
import { canSymlink, runScript, tempDir, writeFiles } from './helpers.js';
import { memoryText } from './hook-helpers.js';

type Files = Record<string, string>;

const POINTER = `${BRAND.stateDir}/local/active-feature`;
const SECOND_GIT = 'main/.git/worktrees/b';

const notesOf = (name: string): string => `docs/features/${name}/MEMORY.md`;
const head = (branch: string): string => `ref: refs/heads/${branch}\n`;

/** Notes in progress, each feature by the branch its notes name. */
const notes = (branches: Readonly<Record<string, string>>): Files =>
  Object.fromEntries(
    Object.entries(branches).map(([name, branch]) => [
      notesOf(name),
      memoryText({ branch, next: `Go on with ${name}.` }),
    ]),
  );

const TWO = notes({ login: 'feat/login', search: 'feat/search' });
const LOGIN = notes({ login: 'feat/login' });
const WITHOUT_BRANCH = { [notesOf('login')]: '# Login\n\nStatus: in progress\n\n## Next step\n\nGo on.\n' };

/** A project in the repository's first folder, where `.git` is a folder. */
function firstFolder(headText: string, files: Files): string {
  const dir = tempDir();
  writeFiles(dir, { '.git/HEAD': headText, ...files });
  return dir;
}

/** A project in a second worktree, whose `.git` is a file that names its folder in the first one. */
function secondFolder(headText: string, files: Files, gitFile = `gitdir: ../${SECOND_GIT}\n`): string {
  const dir = tempDir();
  writeFiles(dir, { [`${SECOND_GIT}/HEAD`]: headText });
  writeFiles(path.join(dir, 'b'), { '.git': gitFile, ...files });
  return path.join(dir, 'b');
}

/** What the built hook tells Claude as a session starts there. */
function startText(projectDir: string): string {
  const { stdout } = runScript('dist/hooks/session-start.mjs', {
    payload: { hook_event_name: 'SessionStart', source: 'startup' },
    cwd: projectDir,
    env: { CLAUDE_PROJECT_DIR: projectDir },
  });
  const answer = JSON.parse(stdout) as { hookSpecificOutput: { additionalContext: string } };
  return answer.hookSpecificOutput.additionalContext;
}

/** The feature a session starts with, `asks` when it is to ask which one, or `none`. */
function startsWith(projectDir: string): string {
  const text = startText(projectDir);
  if (text.includes('several features say')) return 'asks';
  return /the active feature is (\S+)/.exec(text)?.[1] ?? 'none';
}

/** The same answer by the lookup that the start, the stop and the snapshot share. */
function found(projectDir: string): string {
  const feature = activeFeature(projectDir);
  if ('memory' in feature) return feature.memory.name;
  return feature.inProgress.length > 1 && feature.elsewhere === undefined ? 'asks' : 'none';
}

describe('each session starts with the feature of its own branch', () => {
  it.each<[session: string, wanted: string, project: () => string]>([
    ['the first folder, two in progress', 'login', () => firstFolder(head('feat/login'), TWO)],
    ['a second worktree, two in progress', 'search', () => secondFolder(head('feat/search'), TWO)],
    ['a new worktree, one of another branch', 'none', () => secondFolder(head('worktree-billing'), LOGIN)],
    ['a new worktree, two of other branches', 'none', () => secondFolder(head('worktree-billing'), TWO)],
    [
      'a new worktree, one of another branch and one without a branch',
      'asks',
      () => secondFolder(head('b'), { ...notes({ search: 'feat/search' }), ...WITHOUT_BRANCH }),
    ],
    ['the first folder on main, one in progress', 'login', () => firstFolder(head('main'), LOGIN)],
    ['no branch checked out, two in progress', 'asks', () => firstFolder(`${'a'.repeat(40)}\n`, TWO)],
    [
      'two features that name this branch',
      'asks',
      () => firstFolder(head('feat/login'), notes({ login: 'feat/login', search: 'feat/login' })),
    ],
    ['a new worktree, notes without a branch', 'login', () => secondFolder(head('b'), WITHOUT_BRANCH)],
    [
      'a folder of a larger repository',
      'search',
      () => {
        const dir = firstFolder(head('feat/search'), {});
        writeFiles(path.join(dir, 'apps/web'), TWO);
        return path.join(dir, 'apps/web');
      },
    ],
  ])('%s: %s', (_session, wanted, project) => {
    expect(startsWith(project())).toBe(wanted);
  });

  it('says how it found the feature, and still asks Claude to confirm it', () => {
    const text = startText(secondFolder(head('feat/search'), TWO));
    expect(text).toContain(
      `the active feature is search (${notesOf('search')}, whose notes name this branch).`,
    );
    expect(text).toContain('confirm it with them before acting on its Next step');
    expect(text).toContain('Go on with search.');
  });

  it('names a feature of another branch in one line, without its notes', () => {
    const text = startText(secondFolder(head('worktree-billing'), LOGIN));
    expect(text).toContain('No feature is in progress on this branch.');
    expect(text).toContain('login is, on `feat/login`: leave its notes alone unless the user asks for it.');
    expect(text).not.toContain('Go on with login.');
  });

  it.each<[branches: Readonly<Record<string, string>>, line: string]>([
    [
      { login: 'feat/login', search: 'feat/search' },
      'login and search are, on other branches: leave their notes alone unless the user asks for them.',
    ],
    [
      { login: 'feat/login', search: 'feat/login' },
      'login and search are, on `feat/login`: leave their notes alone unless the user asks for them.',
    ],
    [
      Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => [name, `feat/${name}`])),
      'a, b, c, d, e and 2 more are, on other branches: leave their notes alone unless the user asks for them.',
    ],
  ])('names all the features of other branches in one line: %j', (branches, line) => {
    const text = startText(secondFolder(head('worktree-billing'), notes(branches)));
    expect(text).toContain(`No feature is in progress on this branch. ${line} Do what the user asks.`);
    expect(text.split('\n')).toHaveLength(1);
  });

  it('gives the summary before a compaction the same feature', () => {
    const answer = preCompact.answer(
      { payload: { hook_event_name: 'PreCompact', trigger: 'auto' } },
      { projectDir: secondFolder(head('feat/search'), TWO), home: tempDir() },
    );
    expect(answer.kind === 'done' ? answer.plain : undefined).toContain('Go on with search.');
  });
});

describe('what counts as the branch of a folder', () => {
  it('lets the feature a person chose in this folder win', () => {
    const chosen = { [POINTER]: 'login\n', [`${path.posix.dirname(POINTER)}/.gitignore`]: '*\n' };
    expect(found(secondFolder(head('feat/search'), { ...TWO, ...chosen }))).toBe('login');
  });

  it.each([
    ['a Windows line end', 'gitdir: ../main/.git/worktrees/b\r\n'],
    ['no line end', 'gitdir: ../main/.git/worktrees/b'],
  ])('follows a .git file with %s', (_what, gitFile) => {
    expect(found(secondFolder(head('feat/search'), TWO, gitFile))).toBe('search');
  });

  it.each([
    ['names no folder', 'gitdir: ../gone\n'],
    ['names a folder on another computer', 'gitdir: //server/share/b\n'],
    ['says something else', 'hello\n'],
  ])('asks as before when a .git file %s', (_what, gitFile) => {
    expect(found(secondFolder(head('feat/search'), TWO, gitFile))).toBe('asks');
    expect(found(secondFolder(head('feat/search'), LOGIN, gitFile))).toBe('login');
  });

  it.each([
    ['no branch is checked out', `${'a'.repeat(40)}\n`],
    ['git keeps its branches in tables', 'ref: refs/heads/.invalid\n'],
    ['HEAD is empty', ''],
  ])('takes the only feature in progress in a second worktree where %s', (_what, headText) => {
    expect(found(secondFolder(headText, LOGIN))).toBe('login');
  });

  it('reads the branch from a long HEAD, and from a status line in backticks', () => {
    expect(found(firstFolder(`${head('feat/search')}${'x'.repeat(5_000)}`, TWO))).toBe('search');
    expect(found(firstFolder(head('feat/search'), { ...TWO, ...notes({ search: '`feat/search`' }) }))).toBe(
      'search',
    );
  });

  it.each(['\n', '\r\n', '\n\n'])('reads a branch on a line of its own, after %j', (between) => {
    const text = `# Search\n\nStatus: in progress${between}Branch: feat/search\n\n## Next step\n\nGo on.\n`;
    expect(found(firstFolder(head('feat/search'), { ...TWO, [notesOf('search')]: text }))).toBe('search');
    expect(found(secondFolder(head('b'), { [notesOf('search')]: text }))).toBe('none');
  });

  it.each(['<branch>', 'feat/<name>', `feat/${'x'.repeat(100)}`])('takes %s for no branch', (branch) => {
    expect(found(secondFolder(head('b'), notes({ login: branch })))).toBe('login');
  });

  it.each(['feat/search, against main', 'feat/search (stacked on main)', 'feat/search.'])(
    'reads the branch in "%s"',
    (branch) => {
      const both = notes({ login: 'feat/login', search: branch });
      expect(found(secondFolder(head('feat/search'), both))).toBe('search');
    },
  );

  it('does not follow a path on another computer behind a second space', () => {
    const dir = secondFolder(head('feat/search'), TWO);
    writeFiles(dir, { '.git': `gitdir:  /${path.join(path.dirname(dir), SECOND_GIT)}\n` });
    expect(found(dir)).toBe('asks');
  });

  it.each(['.git/modules/b', '.git/worktrees/a/modules/b'])(
    'gives a submodule the only feature in progress, whatever branch %s is on',
    (gitDir) => {
      const dir = tempDir();
      writeFiles(dir, { [`${gitDir}/HEAD`]: head('main'), '.git/worktrees/a/HEAD': head('main') });
      writeFiles(path.join(dir, 'b'), { '.git': `gitdir: ../${gitDir}\n`, ...LOGIN });
      expect(found(path.join(dir, 'b'))).toBe('login');
    },
  );

  it('keeps an unprintable branch name on its line', () => {
    const text = startText(secondFolder(head('b'), notes({ login: 'feat/\u202elogin' })));
    expect(text).toContain('login is, on `feat/');
    expect(text).not.toContain('\u202e');
  });

  it.skipIf(!canSymlink())('follows no symlink, neither as .git nor as HEAD', () => {
    const dir = firstFolder(head('feat/search'), {});
    const linked = tempDir();
    writeFiles(linked, TWO);
    symlinkSync(path.join(dir, '.git'), path.join(linked, '.git'), 'dir');
    expect(found(linked)).toBe('asks');
    const other = tempDir();
    writeFiles(other, TWO);
    mkdirSync(path.join(other, '.git'));
    symlinkSync(path.join(dir, '.git/HEAD'), path.join(other, '.git/HEAD'));
    expect(found(other)).toBe('asks');
  });
});
