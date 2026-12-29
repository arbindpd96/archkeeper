import * as fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inspectLookup } from '../src/cli/inspect-lookup.js';
import { inspectView } from '../src/cli/inspect-view.js';
import { INSPECT_LIMITS } from '../src/core/inspect/limits.js';
import { canSymlink, foldsCase, realTemp } from './helpers.js';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, lstatSync: vi.fn(actual.lstatSync) };
});

const realLstat = vi.mocked(fs.lstatSync).getMockImplementation() ?? fs.lstatSync;

afterEach(() => {
  vi.mocked(fs.lstatSync).mockImplementation(realLstat);
});

/** Has each look at a path answered by `answer`, where that gives anything but `real`. */
function lstatAnswers(answer: (file: string, options: unknown) => 'gone' | 'refused' | 'real'): void {
  const stand = (file: fs.PathLike, options?: fs.StatSyncOptions): unknown => {
    const given = answer(String(file), options);
    if (given === 'refused') throw new Error('EACCES');
    return given === 'gone' ? undefined : realLstat(file, options);
  };
  vi.mocked(fs.lstatSync).mockImplementation(stand as typeof fs.lstatSync);
}

describe.skipIf(!canSymlink())('a folder link and .git (ADR-0020, R3)', () => {
  const HIDDEN = '.git/nested/.claude/settings.json';

  it.runIf(foldsCase())('is named where the link has the name in other letters', () => {
    const root = realTemp({ [HIDDEN]: '{}' });
    fs.symlinkSync('.GIT/nested', path.join(root, 'app'), 'dir');
    fs.symlinkSync('.Git', path.join(root, 'whole'), 'dir');
    expect(inspectView(root).notChecked()).toEqual([
      { file: 'app', reason: 'in-git' },
      { file: 'whole', reason: 'in-git' },
    ]);
  });

  it('is named below the .git of a folder further down', () => {
    const root = realTemp({ [`sub/${HIDDEN}`]: '{}' });
    fs.symlinkSync(path.join('sub', '.git', 'nested'), path.join(root, 'app'), 'dir');
    expect(inspectView(root).notChecked()).toEqual([{ file: 'app', reason: 'in-git' }]);
  });

  it('is not named for a folder beside .git, which the walk enters', () => {
    const root = realTemp({ [HIDDEN]: '{}', '.github/x': '', 'sub/git/x': '' });
    fs.symlinkSync('.github', path.join(root, 'app'), 'dir');
    fs.symlinkSync(path.join('sub', 'git'), path.join(root, 'other'), 'dir');
    expect(inspectView(root).notChecked()).toEqual([]);
  });

  it('is named as unreadable where the file system does not say which folder it is', () => {
    const root = realTemp({ 'sub/x': '' });
    fs.symlinkSync('sub', path.join(root, 'app'), 'dir');
    lstatAnswers((file) => (path.basename(file) === '.git' ? 'refused' : 'real'));
    expect(inspectView(root).notChecked()).toEqual([{ file: 'app', reason: 'unreadable' }]);
  });
});

describe('an entry that is listed and then not found', () => {
  it.runIf(canSymlink())('is named by the walk', () => {
    const root = realTemp({ 'sub/x': '' });
    fs.symlinkSync('sub', path.join(root, 'app'), 'dir');
    lstatAnswers((file) => (path.basename(file) === 'app' ? 'gone' : 'real'));
    expect(inspectView(root).notChecked()).toEqual([{ file: 'app', reason: 'unreadable' }]);
  });

  it('is named below a configuration folder', () => {
    const root = realTemp({ '.claude/agents/a.md': '', '.claude/agents/b.md': '' });
    lstatAnswers((file) => (path.basename(file) === 'a.md' ? 'gone' : 'real'));
    const view = inspectView(root);
    expect(view.below('.claude/agents').files).toEqual(['.claude/agents/b.md']);
    expect(view.notChecked()).toEqual([{ file: '.claude/agents/a.md', reason: 'unreadable' }]);
  });

  it.runIf(process.platform === 'linux')('is named where its name is not UTF-8', () => {
    const root = realTemp({ 'sub/x': '' });
    fs.symlinkSync('sub', Buffer.concat([Buffer.from(`${root}/app`), Buffer.from([0xff])]), 'dir');
    expect(inspectView(root).notChecked()).toEqual([{ file: 'app\uFFFD', reason: 'unreadable' }]);
  });
});

describe.skipIf(!canSymlink())('a link target with two readings', () => {
  it.skipIf(process.platform === 'win32')(
    'is named where it is not UTF-8, by the walk and for a file',
    () => {
      const root = realTemp({ 'sub/x': '', '.claude/x': '' });
      const target = Buffer.concat([Buffer.from('sub/'), Buffer.from([0xff])]);
      fs.symlinkSync(target, path.join(root, 'app'), 'dir');
      fs.symlinkSync(target, path.join(root, '.claude/settings.json'), 'file');
      const view = inspectView(root);
      expect(view.read('.claude/settings.json')).toEqual({ kind: 'unchecked' });
      expect(view.notChecked()).toEqual([
        { file: '.claude/settings.json', reason: 'unreadable' },
        { file: 'app', reason: 'unreadable' },
      ]);
    },
  );

  it('is not followed on Windows where it goes back up after a name', () => {
    const root = path.join(realTemp({ 'project/far/deep/x': '', 'project/s.json': '{}' }), 'project');
    fs.symlinkSync(path.join('far', 'deep'), path.join(root, 'alias'), 'dir');
    const back = ['alias', '..', 's.json'].join(path.sep);
    fs.symlinkSync(back, path.join(root, 'back.json'), 'file');
    fs.symlinkSync(path.join('..', '..', 'project', 's.json'), path.join(root, 'far/up.json'), 'file');
    const locate = inspectLookup(root, INSPECT_LIMITS, true);
    expect(locate('back.json')).toEqual({ kind: 'unreadable', file: 'back.json' });
    expect(locate('far/up.json')).toEqual({ kind: 'file', real: path.join(root, 's.json') });
  });

  it('is followed name by name elsewhere, as the system does', () => {
    const root = realTemp({ 'far/deep/x': '', 'far/s.json': '{}' });
    fs.symlinkSync(path.join('far', 'deep'), path.join(root, 'alias'), 'dir');
    fs.symlinkSync(['alias', '..', 's.json'].join(path.sep), path.join(root, 'back.json'), 'file');
    const locate = inspectLookup(root, INSPECT_LIMITS, false);
    expect(locate('back.json')).toEqual({ kind: 'file', real: path.join(root, 'far', 's.json') });
  });
});
