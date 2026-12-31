import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inspectView } from '../src/cli/inspect-view.js';
import { INSPECT_LIMITS, type InspectLimits } from '../src/core/inspect/limits.js';
import { notCheckedProblem, type SkippedPlace } from '../src/core/inspect/view.js';
import { canSymlink, realTemp, writeFiles } from './helpers.js';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, openSync: vi.fn(actual.openSync) };
});

const realOpen = vi.mocked(fs.openSync).getMockImplementation() ?? fs.openSync;

afterEach(() => {
  vi.mocked(fs.openSync).mockImplementation(realOpen);
});

const SETTINGS = '.claude/settings.json';

function lowered(limits: Partial<InspectLimits>): InspectLimits {
  return { ...INSPECT_LIMITS, ...limits };
}

function link(root: string, file: string, target: string): void {
  const absolute = path.join(root, file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  const isFolder = fs.statSync(path.resolve(path.dirname(absolute), target), { throwIfNoEntry: false });
  fs.symlinkSync(target, absolute, isFolder?.isDirectory() === true ? 'dir' : 'file');
}

function notCheckedAt(root: string, limits: Partial<InspectLimits> = {}): readonly SkippedPlace[] {
  return inspectView(root, lowered(limits)).notChecked();
}

describe('the caps of inspectView (ADR-0020, R4)', () => {
  it('reads a file of exactly the cap and not one byte more', () => {
    const root = realTemp({ 'a/.mcp.json': '1234', 'b/.mcp.json': '12345' });
    const view = inspectView(root, lowered({ fileBytes: 4 }));
    expect(view.read('a/.mcp.json')).toEqual({ kind: 'text', text: '1234' });
    expect(view.read('b/.mcp.json')).toEqual({ kind: 'unchecked' });
    expect(view.notChecked()).toEqual([{ file: 'b/.mcp.json', reason: 'file-too-large' }]);
  });

  it('adds up the bytes of every path, and keeps what it has read', () => {
    const root = realTemp({ 'a/.mcp.json': '1234', 'b/.mcp.json': '1234', 'c/.mcp.json': '12' });
    const view = inspectView(root, lowered({ totalBytes: 6 }));
    expect(view.read('a/.mcp.json').kind).toBe('text');
    expect(view.read('b/.mcp.json').kind).toBe('unchecked');
    expect(view.read('a/.mcp.json').kind).toBe('text');
    expect(view.read('c/.mcp.json').kind).toBe('text');
    expect(view.notChecked()).toEqual([{ file: 'b/.mcp.json', reason: 'too-many-bytes' }]);
  });

  it('walks exactly the capped number of entries as a complete walk', () => {
    const root = realTemp({ 'a/1': '', 'a/2': '', 'b/1': '' });
    expect(notCheckedAt(root, { entries: 5 })).toEqual([]);
    expect(notCheckedAt(root, { entries: 4 })).toEqual([{ file: '.', reason: 'too-many-entries' }]);
  });

  it('caps the entries below configuration folders too, over all of them', () => {
    const root = realTemp({
      '.claude/agents/a.md': '',
      '.claude/agents/b.md': '',
      'x/.claude/agents/c.md': '',
    });
    const view = inspectView(root, lowered({ entries: 8 }));
    expect(view.notChecked()).toEqual([]);
    for (let turn = 0; turn < 4; turn += 1) expect(view.below('.claude/agents').files).toHaveLength(2);
    expect(view.notChecked()).toEqual([]);
    expect(view.below('.claude/agents').files).toEqual([]);
    expect(view.notChecked()).toEqual([{ file: '.', reason: 'too-many-entries' }]);
  });

  it('enters folders down to the capped level and names the one where it stopped', () => {
    const root = realTemp({ 'a/b/c/file': '', 'x/y/file': '' });
    expect(inspectView(root, lowered({ depth: 2 })).folders).toEqual(['', 'a', 'x', 'a/b', 'x/y']);
    expect(notCheckedAt(root, { depth: 2 })).toEqual([{ file: 'a/b', reason: 'too-deep' }]);
    expect(notCheckedAt(root, { depth: 3 })).toEqual([]);
  });

  it('caps the levels below a configuration folder too', () => {
    const root = realTemp({ '.claude/agents/a/b/c.md': '' });
    const view = inspectView(root, lowered({ depth: 4 }));
    expect(view.below('.claude/agents').files).toEqual(['.claude/agents/a/b/c.md']);
    const shallow = inspectView(root, lowered({ depth: 1 }));
    expect(shallow.below('.claude/agents').files).toEqual([]);
    expect(shallow.notChecked()).toContainEqual({ file: '.claude/agents/a/b', reason: 'too-deep' });
  });

  it('names the folder where a path grows past the cap, and refuses to look one up', () => {
    const root = realTemp({ 'folder/long-name': '', 'folder/x': '' });
    const view = inspectView(root, lowered({ pathLength: 10 }));
    expect(view.notChecked()).toEqual([{ file: 'folder', reason: 'path-too-long' }]);
    expect(view.read('folder/long-name')).toEqual({ kind: 'unchecked' });
    expect(view.notChecked()).toContainEqual({ file: 'folder/long-name', reason: 'path-too-long' });
  });
});

describe('what inspectView finds and where', () => {
  it('enters dependencies and hidden folders, and never .git at any depth', () => {
    const root = realTemp({ 'node_modules/a/x': '', '.git/hooks/x': '', 'sub/.git/x': '', '.hidden/x': '' });
    expect(inspectView(root).folders).toEqual(['', '.hidden', 'node_modules', 'sub', 'node_modules/a']);
  });

  it('gives files and folders in a fixed order, and nothing for a file or a missing folder', () => {
    const root = realTemp({ '.claude/skills/b/SKILL.md': '', '.claude/skills/a/SKILL.md': '' });
    const view = inspectView(root);
    expect(view.below('.claude/skills')).toEqual({
      files: ['.claude/skills/a/SKILL.md', '.claude/skills/b/SKILL.md'],
      folders: ['.claude/skills/a', '.claude/skills/b'],
    });
    expect(view.below('.claude/skills/a/SKILL.md')).toEqual({ files: [], folders: [] });
    expect(view.below('.claude/agents')).toEqual({ files: [], folders: [] });
    expect(view.read('.claude/agents/a.md')).toEqual({ kind: 'absent' });
    expect(view.notChecked()).toEqual([]);
  });

  it('keeps a byte-order mark, and names a folder that has the name of a file', () => {
    const root = realTemp({ '.mcp.json': '\uFEFF{}', [`${SETTINGS}/x`]: '' });
    const view = inspectView(root);
    expect(view.read('.mcp.json')).toEqual({ kind: 'text', text: '\uFEFF{}' });
    expect(view.read(SETTINGS)).toEqual({ kind: 'unchecked' });
    expect(view.notChecked()).toEqual([{ file: SETTINGS, reason: 'not-a-file' }]);
  });

  it.skipIf(process.platform === 'win32')('names a pipe under any name, and opens none', () => {
    const root = realTemp({ 'docs/a': '' });
    execFileSync('mkfifo', [path.join(root, 'docs/pipe')]);
    expect(notCheckedAt(root)).toEqual([{ file: 'docs/pipe', reason: 'not-a-file' }]);
  });

  it('finds a name the file system folds in a way that lower case does not', (context) => {
    const root = realTemp({ '.claude/\u017Fettings.json': '{}' });
    if (!fs.existsSync(path.join(root, SETTINGS))) context.skip();
    expect(inspectView(root).read(SETTINGS)).toEqual({ kind: 'text', text: '{}' });
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'names a folder and a file it may not read',
    () => {
      const root = realTemp({ 'closed/x': '', [SETTINGS]: '{}' });
      fs.chmodSync(path.join(root, 'closed'), 0);
      fs.chmodSync(path.join(root, SETTINGS), 0);
      const view = inspectView(root);
      expect(view.read(SETTINGS)).toEqual({ kind: 'unchecked' });
      fs.chmodSync(path.join(root, 'closed'), 0o755);
      expect(view.notChecked()).toEqual([
        { file: SETTINGS, reason: 'unreadable' },
        { file: 'closed', reason: 'unreadable' },
      ]);
    },
  );

  it('says each reason in words of its own that never hold "safe"', () => {
    const reasons = ['outside', 'dangling', 'in-git', 'not-a-file', 'unreadable', 'changed'] as const;
    const caps = [
      'file-too-large',
      'too-many-bytes',
      'too-many-entries',
      'too-many-links',
      'too-deep',
      'path-too-long',
    ] as const;
    const problems = [...reasons, 'not-text' as const, ...caps].map((reason) =>
      notCheckedProblem(reason, INSPECT_LIMITS),
    );
    expect(new Set(problems).size).toBe(13);
    expect(problems.join('\n')).not.toMatch(/safe/i);
    expect(notCheckedProblem('too-deep', INSPECT_LIMITS)).toBe('folders below level 64 were not walked');
  });
});

describe.skipIf(!canSymlink())('links in inspectView (ADR-0020, R3)', () => {
  it('names a linked .claude folder that leaves the project once, and reads nothing through it', () => {
    const root = path.join(realTemp({ 'outside/settings.json': 'OUTSIDE', 'project/a': '' }), 'project');
    link(root, '.claude', '../outside');
    const view = inspectView(root);
    expect(view.read(SETTINGS)).toEqual({ kind: 'unchecked' });
    expect(view.below('.claude/skills')).toEqual({ files: [], folders: [] });
    expect(view.notChecked()).toEqual([{ file: '.claude', reason: 'outside' }]);
  });

  it('names a link that leaves the project under any name, and leaves out one that leads to nothing', () => {
    const root = path.join(realTemp({ 'outside/x': '', 'project/a': '' }), 'project');
    link(root, 'docs', '../outside');
    link(root, 'above', '..');
    link(root, 'gone', 'nothing');
    expect(inspectView(root).notChecked()).toEqual([
      { file: 'above', reason: 'outside' },
      { file: 'docs', reason: 'outside' },
    ]);
  });

  it('names a link to a place outside that does not exist, as it says nothing of what is there', () => {
    const root = realTemp();
    link(root, SETTINGS, '/no-such-folder-here/settings.json');
    link(root, '.mcp.json', '../no-such-file.json');
    expect(inspectView(root).notChecked()).toEqual([
      { file: SETTINGS, reason: 'outside' },
      { file: '.mcp.json', reason: 'outside' },
    ]);
  });

  it('follows links inside: through folders, by an absolute path, and out and back in', () => {
    const root = path.join(realTemp({ 'project/shared/s.json': '{}' }), 'project');
    link(root, 'alias', 'shared');
    link(root, SETTINGS, '../alias/s.json');
    link(root, 'a/.mcp.json', path.join(root, 'shared/s.json'));
    link(root, 'b/.mcp.json', '../../project/shared/s.json');
    const view = inspectView(root);
    for (const file of [SETTINGS, 'a/.mcp.json', 'b/.mcp.json']) {
      expect(view.read(file)).toEqual({ kind: 'text', text: '{}' });
    }
    expect(view.notChecked()).toEqual([]);
  });

  it('ends on links that lead round in a loop, as a file and below a folder', () => {
    const root = realTemp({ '.claude/agents/a.md': '' });
    link(root, SETTINGS, 'settings.json');
    link(root, '.claude/agents/again', '.');
    const view = inspectView(root);
    expect(view.read(SETTINGS)).toEqual({ kind: 'unchecked' });
    expect(view.below('.claude/agents').files).toEqual(['.claude/agents/a.md']);
    expect(view.notChecked()).toEqual([{ file: SETTINGS, reason: 'unreadable' }]);
  });

  it('follows as many links in a row as Windows does, and the walk names a link that needs more', () => {
    const root = realTemp({ '0': '{}' });
    for (let index = 1; index <= 63; index += 1) {
      fs.symlinkSync(String(index - 1), path.join(root, String(index)), 'file');
    }
    fs.symlinkSync('62', path.join(root, '.mcp.json'), 'file');
    fs.symlinkSync('63', path.join(root, 'any-name'), 'file');
    const view = inspectView(root);
    expect(view.notChecked()).toEqual([{ file: 'any-name', reason: 'unreadable' }]);
    expect(view.read('.mcp.json')).toEqual({ kind: 'text', text: '{}' });
    expect(view.read('any-name')).toEqual({ kind: 'unchecked' });
  });

  it('caps the names in all link targets together, so long targets cannot use up the time', () => {
    const root = realTemp({ 'd/e/f/g/h/x': '' });
    for (const name of ['a', 'b']) fs.symlinkSync('d/e/f/g/h/x', path.join(root, name), 'file');
    expect(notCheckedAt(root, { linkNames: 12 })).toEqual([]);
    expect(notCheckedAt(root, { linkNames: 11 })).toEqual([{ file: 'b', reason: 'too-many-links' }]);
  });

  it('gives a skill folder that is a link, and names the entries it cannot follow', () => {
    const root = path.join(realTemp({ 'project/shared/SKILL.md': 'x', 'outside/x': '' }), 'project');
    link(root, '.claude/skills/one', '../../shared');
    link(root, '.claude/skills/out', '../../../outside');
    link(root, '.claude/skills/gone', 'nothing');
    const view = inspectView(root);
    expect(view.below('.claude/skills').files).toEqual(['.claude/skills/one/SKILL.md']);
    expect(view.notChecked()).toEqual([
      { file: '.claude/skills/gone', reason: 'dangling' },
      { file: '.claude/skills/out', reason: 'outside' },
    ]);
  });

  it('names a folder link into .git, where the walk does not go', () => {
    const root = realTemp({ '.git/hidden/.claude/settings.json': '{}' });
    link(root, 'app', '.git/hidden');
    expect(inspectView(root).notChecked()).toEqual([{ file: 'app', reason: 'in-git' }]);
  });

  it('gives no text through a folder swapped for a link between two reads', () => {
    const local = '.claude/settings.local.json';
    const outside = realTemp({ 'settings.json': '[]', 'settings.local.json': '[]' });
    const root = realTemp({ [SETTINGS]: '{}', [local]: '{}' });
    const view = inspectView(root);
    expect(view.read(SETTINGS).kind).toBe('text');
    fs.renameSync(path.join(root, '.claude'), path.join(root, 'aside'));
    fs.symlinkSync(outside, path.join(root, '.claude'));
    expect(view.read(SETTINGS)).toEqual({ kind: 'text', text: '{}' });
    expect(view.read(local)).toEqual({ kind: 'unchecked' });
    expect(view.notChecked()).toEqual([{ file: local, reason: 'changed' }]);
  });

  it('gives no text through a folder swapped for a link after the lookup', () => {
    const outside = realTemp({ 'settings.json': '[]' });
    const root = realTemp();
    writeFiles(root, { [SETTINGS]: '{}' });
    const view = inspectView(root);
    vi.mocked(fs.openSync).mockImplementation((...args) => {
      fs.renameSync(path.join(root, '.claude'), path.join(root, 'aside'));
      fs.symlinkSync(outside, path.join(root, '.claude'));
      return realOpen(...args);
    });
    expect(view.read(SETTINGS)).toEqual({ kind: 'unchecked' });
    expect(view.notChecked()).toEqual([{ file: SETTINGS, reason: 'changed' }]);
  });
});
