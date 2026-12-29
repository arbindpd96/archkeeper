import { realpathSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { memoryFindings } from '../src/core/doctor/memory-checks.js';
import { findingsAt, findingsIn, line, seen, withoutEstimate } from './doctor-projects.js';
import { canSymlink, realTemp, tempRepo } from './helpers.js';

/** CLAUDE.md > 1.md > 2.md > 3.md > 4.md > 5.md, a fifth hop. */
const CHAIN = {
  'CLAUDE.md': '@1.md\n',
  '1.md': '@2.md\n',
  '2.md': '@3.md\n',
  '3.md': '@4.md\n',
  '4.md': 'Four.\n\n@5.md\n',
  '5.md': '@6.md\n',
  '6.md': '',
};

describe('MEM-05, an import past the fourth hop', () => {
  it('names the chain, and an import from its start', () => {
    const findings = findingsIn(CHAIN);
    expect(findings.map(line)).toEqual(['MEM-05 error 4.md:3']);
    expect(findings[0]?.problem).toContain('(CLAUDE.md > 1.md > 2.md > 3.md > 4.md)');
    expect(findings[0]?.fix).toBe('import it from CLAUDE.md instead: @5.md');
  });

  it('says nothing when a shorter chain, another root or an always-on rule loads the file', () => {
    expect(seen({ ...CHAIN, '1.md': '@2.md\n\n@5.md\n' })).toEqual([]);
    expect(seen({ ...CHAIN, 'CLAUDE.local.md': '@5.md\n' })).toEqual([]);
    expect(seen({ ...CHAIN, '4.md': '@.claude/rules/r.md\n', '.claude/rules/r.md': 'Rule.\n' })).toEqual([]);
  });

  it.each([
    ['a rule imports it', { '.claude/rules/r.md': '@../../5.md\n' }],
    [
      'a rule for some paths is the file',
      { '4.md': '@.claude/rules/r.md\n', '.claude/rules/r.md': '---\npaths: "a"\n---\n' },
    ],
    ['a nested CLAUDE.md imports it', { 'src/CLAUDE.md': '@../5.md\n' }],
    ['a nested AGENTS.md imports it', { 'src/AGENTS.md': '@../5.md\n' }],
    [
      'a file on the way was not analysed',
      { '2.md': '@3.md\n\n@deep.md\n', 'deep.md': `${'> '.repeat(80)}x\n` },
    ],
  ])('is only information when %s', (_name, files) => {
    expect(seen({ ...CHAIN, ...files }).filter((one) => one.startsWith('MEM-05'))).toEqual([
      `MEM-05 info 4.md:${'4.md' in files ? '1' : '3'}`,
    ]);
  });

  it('is unsure past a file that is not UTF-8, but not past one Claude Code skips for its size', () => {
    const root = realTemp({ ...CHAIN, '2.md': '@3.md\n\n@odd.md\n', 'odd.md': '' });
    writeFileSync(path.join(root, 'odd.md'), Buffer.from([0x61, 0xe9, 0x0a]));
    expect(findingsAt(root).map(line)).toEqual(['MEM-05 info 4.md:3', 'MEM-19 info odd.md:-']);
    truncateSync(path.join(root, 'odd.md'), 4_194_305);
    expect(findingsAt(root).map(line)).toEqual(['MEM-05 error 4.md:3', 'MEM-11 error odd.md:-']);
  });

  it('is the only finding on the imports of a file at the fourth hop, none of which load', () => {
    expect(seen({ ...CHAIN, '4.md': '@5.md\n\n@./gone.md\n' })).toEqual(['MEM-05 error 4.md:1']);
  });

  it('is only information when the walk stopped at its cap', () => {
    const view = doctorView(realTemp(CHAIN), realTemp(), 2);
    expect(withoutEstimate(memoryFindings(view)).map(line)).toEqual(['MEM-05 info 4.md:3']);
  });

  it('reports the imports of a .claude/CLAUDE.md that CLAUDE.md reaches at its fourth hop', () => {
    const files = { ...CHAIN, '3.md': '@.claude/CLAUDE.md\n', '.claude/CLAUDE.md': '@../x.md\n', 'x.md': '' };
    expect(seen(files)).toEqual(['MEM-05 error .claude/CLAUDE.md:1']);
    expect(seen({ ...files, 'CLAUDE.md': '@1.md\n\n@.claude/CLAUDE.md\n' })).toEqual([
      'MEM-05 info .claude/CLAUDE.md:1',
    ]);
  });

  it('ends on imports that go round in a circle', () => {
    expect(seen({ 'CLAUDE.md': '@AGENTS.md\n', 'AGENTS.md': '@CLAUDE.md\n\n@AGENTS.md\n' })).toEqual([]);
  });
});

describe('memory files above the project (#42)', () => {
  const app = (top: Record<string, string>, files: Record<string, string>): string => {
    const inApp = Object.entries(files).map(([name, text]) => [`packages/app/${name}`, text]);
    return path.join(
      tempRepo({ ...top, ...(Object.fromEntries(inApp) as Record<string, string>) }),
      'packages/app',
    );
  };

  it('count as a way to load a project file, and get no finding of their own', () => {
    const top = { 'CLAUDE.md': '@packages/app/5.md\n\n@./gone.md\n' };
    expect(findingsAt(app(top, CHAIN)).map(line)).toEqual([]);
    const nearer = { 'packages/CLAUDE.md': '@app/a.md\n' };
    expect(findingsAt(app(nearer, { 'a.md': '@./gone.md\n' })).map(line)).toEqual(['MEM-01 error a.md:1']);
  });

  it('make a file that never loads uncertain when they import what doctor does not read', () => {
    const top = { 'CLAUDE.md': '@shared.md\n', 'shared.md': '' };
    expect(findingsAt(app(top, CHAIN)).map(line)).toEqual(['MEM-05 info 4.md:3']);
  });

  it('make it uncertain when a project file imports one of the repository, but not one that is missing', () => {
    const files = { ...CHAIN, 'CLAUDE.md': '@1.md\n\n@../../AGENTS.md\n' };
    const top = { 'AGENTS.md': '@packages/app/5.md\n' };
    expect(findingsAt(app(top, files)).map(line)).toEqual(['MEM-05 info 4.md:3', 'MEM-07 info CLAUDE.md:3']);
    expect(findingsAt(app({}, files)).map(line)).toEqual(['MEM-05 error 4.md:3', 'MEM-07 info CLAUDE.md:3']);
    const quoted = { 'CLAUDE.md': '@../../AGENTS.md\n\n`@5.md`\n', '5.md': '' };
    expect(findingsAt(app(top, quoted)).map(line)).toEqual([
      'MEM-07 info CLAUDE.md:1',
      'MEM-03 info CLAUDE.md:3',
    ]);
  });

  it('make it uncertain when there are rules above the project', () => {
    const rule = { '.claude/rules/r.md': '@../../packages/app/5.md\n' };
    expect(findingsAt(app(rule, CHAIN)).map(line)).toEqual(['MEM-05 info 4.md:3']);
  });

  it.skipIf(!canSymlink())('are not read when they link to a private file, nor taken for absent', () => {
    const root = app({ 'settings.local.json': '@packages/app/5.md\n' }, CHAIN);
    symlinkSync('settings.local.json', path.join(root, '../../CLAUDE.md'));
    expect(findingsAt(root).map(line)).toEqual(['MEM-05 info 4.md:3']);
  });

  it('turn off the AGENTS.md that Claude Code would read by itself', () => {
    const files = { 'AGENTS.md': '@./gone.md\n' };
    expect(findingsAt(app({}, files)).map(line)).toEqual(['MEM-01 warn AGENTS.md:1']);
    expect(findingsAt(app({ 'CLAUDE.md': 'Top.\n' }, files)).map(line)).toEqual(['MEM-09 warn AGENTS.md:-']);
  });

  it("do not count the user's own .claude/CLAUDE.md in a home folder that is a repository", () => {
    const root = realpathSync.native(
      app({ '.claude/CLAUDE.md': 'Mine.\n' }, { 'AGENTS.md': '@./gone.md\n' }),
    );
    const inHome = withoutEstimate(memoryFindings(doctorView(root, path.join(root, '../..'))));
    expect(inHome.map(line)).toEqual(['MEM-01 warn AGENTS.md:1']);
    expect(findingsAt(root).map(line)).toEqual(['MEM-09 warn AGENTS.md:-']);
  });
});
