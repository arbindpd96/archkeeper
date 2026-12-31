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

  it('is named beside another link into the same place, however deep', () => {
    const root = realTemp({ 'sub/.git/a/b/c/x': '', 'sub/.git/a/b/d/x': '' });
    for (const name of ['c', 'd']) {
      fs.symlinkSync(path.join('sub', '.git', 'a', 'b', name), path.join(root, name), 'dir');
    }
    expect(inspectView(root).notChecked()).toEqual([
      { file: 'c', reason: 'in-git' },
      { file: 'd', reason: 'in-git' },
    ]);
  });

  it('costs about the same processor time far down as at the top', { timeout: 120_000 }, () => {
    const cost = (depth: number): number => {
      const folder = 'd/'.repeat(depth);
      const root = realTemp({ [`${folder}to/x`]: '' });
      for (let index = 0; index < 10_000; index += 1) {
        fs.symlinkSync('to', path.join(root, folder, `l${String(index)}`), 'dir');
      }
      const before = process.cpuUsage();
      expect(inspectView(root).notChecked()).toEqual([]);
      const { user, system } = process.cpuUsage(before);
      return (user + system) / 1000;
    };
    cost(1);
    const [top, down] = [cost(1), cost(62)];
    expect(down).toBeLessThan(top * 4);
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

describe.skipIf(!canSymlink())('a link to a folder whose name starts like the project’s', () => {
  it('leaves the project, and nothing there is asked about', () => {
    const parent = realTemp({ 'web/x': '', 'web-next/x': '' });
    fs.symlinkSync('../web-next', path.join(parent, 'web', 'out'), 'dir');
    vi.mocked(fs.lstatSync).mockClear();
    const view = inspectView(path.join(parent, 'web'));
    expect(view.notChecked()).toEqual([{ file: 'out', reason: 'outside' }]);
    const asked = vi.mocked(fs.lstatSync).mock.calls.map(([file]) => String(file));
    expect(asked.filter((file) => file.includes('web-next'))).toEqual([]);
  });
});

describe('a folder in which nothing is looked up', () => {
  const FILE = 'a/.mcp.json';

  it('is one that the walk read to its end and found empty', () => {
    const root = realTemp({ 'b/x': '' });
    fs.mkdirSync(path.join(root, 'a'));
    const view = inspectView(root);
    vi.mocked(fs.lstatSync).mockClear();
    expect([view.kindOf(FILE), view.kindOf('a/.claude/settings.json')]).toEqual(['absent', 'absent']);
    expect(fs.lstatSync).not.toHaveBeenCalled();
    expect(view.kindOf('b/x')).toBe('file');
  });

  it('is not one where the walk had to stop', () => {
    const root = realTemp({ [FILE]: '{}' });
    expect(inspectView(root, { ...INSPECT_LIMITS, entries: 1 }).kindOf(FILE)).toBe('file');
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'is not one that cannot be listed',
    () => {
      const root = realTemp({ [FILE]: '{}' });
      fs.chmodSync(path.join(root, 'a'), 0o311);
      const view = inspectView(root);
      expect(view.kindOf(FILE)).toBe('file');
      fs.chmodSync(path.join(root, 'a'), 0o755);
      expect(view.notChecked()).toEqual([{ file: 'a', reason: 'unreadable' }]);
    },
  );
});

describe('a name that can stand for two entries', () => {
  const APP = 'app\uFFFD';
  const SKILL = '.claude/skills/one\uFFFD';

  it('is named by the walk and below a configuration folder, and not entered', () => {
    const view = inspectView(realTemp({ [`${APP}/x`]: '', [`${SKILL}/SKILL.md`]: '' }));
    expect(view.below('.claude/skills')).toEqual({ files: [], folders: [] });
    expect(view.folders).not.toContain(APP);
    expect(view.notChecked()).toEqual([
      { file: SKILL, reason: 'unreadable' },
      { file: APP, reason: 'unreadable' },
    ]);
  });

  it.runIf(process.platform === 'linux')('is named where a folder that is not UTF-8 lies beside it', () => {
    const root = realTemp({ [`${APP}/x`]: '' });
    const other = Buffer.concat([Buffer.from(`${root}/app`), Buffer.from([0xff])]);
    fs.mkdirSync(other);
    fs.writeFileSync(Buffer.concat([other, Buffer.from('/.mcp.json')]), '{}');
    expect(inspectView(root).notChecked()).toEqual([{ file: APP, reason: 'unreadable' }]);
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
