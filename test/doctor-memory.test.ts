import { appendFileSync, lstatSync, readdirSync, readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { BRAND } from '../src/core/brand.js';
import { memoryFindings } from '../src/core/doctor/memory-checks.js';
import {
  brokenMemoryProject,
  findingsAt,
  findingsIn,
  line,
  lookBrokenProject,
  rowsOf,
  watchedView,
} from './doctor-projects.js';
import {
  canSymlink,
  fixtureCopy,
  git,
  realTemp,
  REPO_ROOT,
  stubEnv,
  tempRepo,
  writeFiles,
} from './helpers.js';
import { existingClaudeSetup, runInit } from './init-helpers.js';

function serious(dir: string): string[] {
  return findingsAt(dir)
    .filter(({ severity }) => severity !== 'info')
    .map((finding) => `${line(finding)} ${finding.problem}`);
}

describe('memoryFindings (#42)', () => {
  it('reports every seeded problem at its line, and nothing else', async () => {
    const { dir, expected } = await brokenMemoryProject();
    const findings = findingsAt(dir);
    expect(rowsOf(findings)).toEqual(expected);
    expect(findings.map(({ local }) => local)).toEqual(
      expected.map(({ file }) => file === '.claude/settings.local.json'),
    );
  });

  it('gives no error or warning on a project that only looks broken', async () => {
    const { dir, expected } = await lookBrokenProject();
    expect(rowsOf(findingsAt(dir))).toEqual(expected);
  });

  it.each(['small', 'medium', 'full'])('finds nothing on a fresh %s init', async (preset) => {
    const fixtures = ['ts-app', 'py-app', 'mixed'].map((name) => fixtureCopy(name).dir);
    for (const dir of [...fixtures, existingClaudeSetup()]) {
      await runInit(dir, ['--yes', '--preset', preset], { brand: BRAND });
      expect(findingsAt(dir)).toEqual([]);
    }
  });

  it('gives no error or warning on this repository', () => {
    expect(serious(REPO_ROOT)).toEqual([]);
  });

  it('writes nothing', async () => {
    const { dir } = await brokenMemoryProject();
    const state = (): string[] =>
      readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((name) => {
        const stats = lstatSync(path.join(dir, name));
        const text = stats.isFile() ? readFileSync(path.join(dir, name), 'base64') : '';
        return `${name} ${String(stats.mtimeMs)} ${text}`;
      });
    const before = state();
    findingsAt(dir);
    expect(state()).toEqual(before);
  });

  it('asks git what is ignored in one call', () => {
    const root = realTemp({ 'CLAUDE.md': '@./a.md\n\n@./b.md\n', '.claude/rules/r.md': '@./c.md\n' });
    const view = doctorView(root, realTemp());
    let calls = 0;
    const ignored: typeof view.ignored = (paths) => {
      calls += 1;
      return view.ignored(paths);
    };
    expect(memoryFindings({ ...view, ignored }).filter(({ id }) => id === 'MEM-01')).toHaveLength(3);
    expect(calls).toBe(1);
  });

  it('gives nothing where there is no memory file', () => {
    expect(findingsIn({ 'README.md': '@./gone.md\n' })).toEqual([]);
  });
});

describe('a finding is local (#42)', () => {
  it('in a file git ignores and in CLAUDE.local.md, never in a submodule', () => {
    const repo = tempRepo({
      '.gitignore': 'mine/\n',
      'CLAUDE.md': '@mine/a.md\n\n@sub/a.md\n\n@shared.md\n',
      'shared.md': '@./gone.md\n',
    });
    const broken = { 'a.md': '@./gone.md\n' };
    writeFiles(path.join(repo, 'mine'), broken);
    writeFiles(path.join(repo, 'sub'), { ...broken, '.git': '' });
    writeFiles(repo, { 'CLAUDE.local.md': '@./gone.md\n' });
    const local = findingsAt(repo).map((finding) => [finding.file, finding.local]);
    expect(local).toEqual([
      ['CLAUDE.local.md', true],
      ['mine/a.md', true],
      ['shared.md', false],
      ['sub/a.md', false],
    ]);
  });

  it('is said to be unknown where git gives no answer', () => {
    const repo = tempRepo({ 'CLAUDE.md': '@./gone.md\n' });
    git(repo, 'config', 'filter.x.clean', 'cat');
    expect(findingsAt(repo).map(line)).toEqual(['MEM-19 info -:-', 'MEM-01 info CLAUDE.md:1']);
    expect(findingsAt(repo).at(-1)?.why).toContain('git could not say');
    stubEnv('PATH', '');
    expect(findingsAt(repo).map(({ local }) => local)).toEqual([false, false]);
  });
});

describe('what doctor prints of a hostile project', () => {
  it('escapes control characters and bidirectional overrides, and hides a likely secret', () => {
    const token = `ghp_${'a1B2'.repeat(10)}`;
    const findings = findingsIn({ 'CLAUDE.md': `@./a\u001b[2J\u202e.md\n\n@./${token}.md\n` });
    const printed = findings.map(({ problem, why, fix }) => problem + why + fix).join('\n');
    expect(findings).toHaveLength(2);
    expect(printed).toContain(String.raw`\u001b[2J\u202e`);
    for (const hidden of ['\u001b', '\u202e']) expect(printed).not.toContain(hidden);
    expect(printed).not.toContain(token);
  });

  it('never quotes the text around an import, nor any text of a file it could not analyse', () => {
    const deep = `${'> '.repeat(80)}private words\n`;
    const findings = findingsIn({
      'CLAUDE.md': 'private words @./gone.md private words\n\n@deep.md\n',
      'deep.md': deep,
    });
    expect(findings.map(line)).toEqual(['MEM-01 error CLAUDE.md:1', 'MEM-19 info deep.md:-']);
    expect(JSON.stringify(findings)).not.toContain('private');
  });

  it.skipIf(!canSymlink())('never reads a private file, whatever name leads to it', () => {
    const root = realTemp({ 'CLAUDE.md': '@settings.txt\n\n@.envrc\n', '.envrc': '@./leak.md\n' });
    symlinkSync('.envrc', path.join(root, 'settings.txt'));
    symlinkSync('.envrc', path.join(root, 'CLAUDE.local.md'));
    const { view, opened } = watchedView(root);
    expect(memoryFindings(view).map(line)).toEqual([
      'MEM-19 info CLAUDE.local.md:-',
      'MEM-13 info CLAUDE.md:-',
      'MEM-19 info CLAUDE.md:1',
      'MEM-19 info CLAUDE.md:3',
    ]);
    expect(opened).toEqual(['CLAUDE.md']);
  });

  it('opens each memory file once', () => {
    const root = realTemp({
      'CLAUDE.md': '@a.md\n\n`@b.md`\n',
      'a.md': '',
      '.claude/rules/r.md': '@../../a.md\n',
    });
    const { view, opened } = watchedView(root);
    memoryFindings(view);
    expect(opened.sort()).toEqual(['.claude/rules/r.md', 'CLAUDE.md', 'a.md']);
  });

  it('ends on many imports of missing files, each found once', () => {
    const root = realTemp({ 'AGENTS.md': '' });
    const many = Array.from({ length: 5_000 }, (_, index) => `@./gone-${String(index)}.md`);
    appendFileSync(path.join(root, 'CLAUDE.md'), `${many.join(' ')}\n`);
    expect(findingsAt(root)).toHaveLength(5_000);
  });
});
