import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readKit } from '../src/cli/kit.js';
import { BRAND } from '../src/core/brand.js';
import { withoutImportedBlocks, withoutRefusedImports } from '../src/core/import-blocks.js';
import type { KitModule } from '../src/core/loader.js';
import { planInstall } from '../src/core/plan.js';
import { projectValues } from '../src/core/project-values.js';
import { render, type RenderTree } from '../src/core/render.js';
import type { StackProfile } from '../src/core/stack-profile.js';
import { viewOf } from './command-roots.js';
import { git, REPO_ROOT, tempRepo, writeFiles } from './helpers.js';
import { blockEntry } from './kit-fixtures.js';
import { processorTime, timeLimit } from './time-limit.js';

const catalog = readKit(REPO_ROOT);
const MIB = 1_048_576;

function baseModule(): KitModule {
  const base = catalog.modules.get('base');
  if (base === undefined) throw new Error('modules/base is missing');
  return base;
}

const PROFILE: StackProfile = {
  stack: ['ts', 'python'],
  languages: ['typescript', 'python'],
  packageManager: 'pnpm',
  pythonManager: 'uv',
  tools: { formatters: [], linters: [], typeCheckers: [], testRunners: [] },
  frameworks: [],
  monorepo: false,
  commands: [
    { stack: 'ts', purpose: 'test', command: 'pnpm run test' },
    { stack: 'python', purpose: 'lint', command: 'uv run ruff check .' },
  ],
  docs: ['README.md'],
  claude: { claudeMd: false, agentsMd: false, settings: false, hooks: false, skills: false },
  warnings: [],
};

function baseTree(profile: StackProfile = PROFILE, stack = profile.stack): RenderTree {
  return render([baseModule()], {
    stack,
    values: projectValues(profile, stack, viewOf({})),
  });
}

function freshFile(tree: RenderTree, file: string): string {
  const plan = planInstall(tree, new Map(), undefined, {
    kit: { name: 'kit', version: '1.0.0' },
    modules: ['base'],
  });
  return plan.writes.get(file) ?? '';
}

function blockOf(tree: RenderTree, file: string, id: string): string {
  return tree.get(file)?.find((entry) => entry.blockId === id)?.content ?? '';
}

describe('the base module', () => {
  it('writes a fresh CLAUDE.md under 100 lines that imports AGENTS.md exactly once, first', () => {
    const claude = freshFile(baseTree(), 'CLAUDE.md');
    const lines = claude.split('\n');
    expect(lines.length).toBeLessThan(100);
    expect(lines.filter((line) => line.includes('@AGENTS.md'))).toEqual(['@AGENTS.md']);
    expect(lines.slice(1, 4)).toEqual(['', '@AGENTS.md', '']);
  });

  it('keeps the Claude-specific CLAUDE.md block to at most five pointer lines', () => {
    const pointers = blockOf(baseTree(), 'CLAUDE.md', 'claude-code').split('\n');
    expect(pointers.filter((line) => line.startsWith('- ')).length).toBeLessThanOrEqual(5);
  });

  it('names plan mode, /rewind and /clear only in the CLAUDE.md block, which other agents do not read', () => {
    const tree = baseTree();
    for (const name of ['plan mode', '`/rewind`', '`/clear`']) {
      expect(blockOf(tree, 'CLAUDE.md', 'claude-code'), name).toContain(name);
      expect(blockOf(tree, 'AGENTS.md', 'agent-rules'), name).not.toContain(name);
    }
  });

  it('gives AGENTS.md the five principles, the reuse rule and the commands of the stacks in effect', () => {
    const rules = blockOf(baseTree(), 'AGENTS.md', 'agent-rules');
    const principles = ['Think before coding', 'Simplicity first', 'Surgical changes', 'Goal-driven'];
    for (const heading of [...principles, 'Small reads']) expect(rules).toContain(`**${heading}.**`);
    expect(rules).toContain('## Before creating anything new');
    expect(rules).toMatch(/^\| `pnpm run test` +\| Run the tests +\|$/m);
    expect(rules).toMatch(/^\| `uv run ruff check \.` +\| Lint +\|$/m);
    expect(blockOf(baseTree(PROFILE, ['ts']), 'AGENTS.md', 'agent-rules')).not.toContain('ruff');
  });

  it('points only to docs that exist, and says so when no command was found', () => {
    expect(blockOf(baseTree(), 'AGENTS.md', 'agent-rules')).toContain('## Project docs\n\n- `README.md`');
    const bare = blockOf(baseTree({ ...PROFILE, docs: [], commands: [] }), 'AGENTS.md', 'agent-rules');
    expect(bare).not.toContain('Project docs');
    expect(bare).toContain('No build, test or lint commands were detected.');
  });

  it('says no commands were detected for the stacks in effect when the stack leaves out the detected ones', () => {
    const block = blockOf(baseTree(PROFILE, []), 'AGENTS.md', 'agent-rules');
    expect(block).toContain(
      'No build, test or lint commands were detected for the stacks this setup covers.',
    );
  });

  it('ignores the local files and the kit temp files of an interrupted write', () => {
    const lines = blockOf(baseTree(), '.gitignore', 'base').trimEnd().split('\n');
    expect(lines.slice(0, 6)).toEqual([
      'CLAUDE.local.md',
      '.claude/settings.local.json',
      '.claude/agent-memory/',
      '.claude/agent-memory-local/',
      '.claude/worktrees/',
      `${BRAND.stateDir}/local/`,
    ]);
    const repo = tempRepo();
    writeFileSync(path.join(repo, '.gitignore'), `${lines.join('\n')}\n`);
    expect(git(repo, 'check-ignore', '.CLAUDE.md.0123456789ab.tmp', 'docs/.notes.md.a1b2c3d4e5f6.tmp')).toBe(
      '.CLAUDE.md.0123456789ab.tmp\ndocs/.notes.md.a1b2c3d4e5f6.tmp\n',
    );
    expect(() => git(repo, 'check-ignore', '.notes.tmp', 'build.0123456789ab.tmp')).toThrow();
  });

  it('keeps the folder of a second session out of git add', () => {
    const repo = tempRepo();
    writeFiles(repo, {
      '.gitignore': blockOf(baseTree(), '.gitignore', 'base'),
      '.claude/worktrees/search/a.ts': 'x\n',
    });
    git(repo, 'add', '-A');
    expect(git(repo, 'diff', '--cached', '--name-only')).toBe('.gitignore\n');
  });

  it('writes no settings, MCP servers or files the kit keeps private', () => {
    expect([...baseTree().keys()]).toEqual(['.gitignore', 'AGENTS.md', 'CLAUDE.md']);
  });
});

describe('withoutImportedBlocks', () => {
  const tree = baseTree();
  const marker = (edge: string, id: string): string => `<!-- ${BRAND.markerPrefix}:${edge} ${id} -->`;

  function keptBlocks(files: Readonly<Record<string, string>>): string[] {
    const kept = withoutImportedBlocks(tree, (file) => files[file]);
    return (kept.get('CLAUDE.md') ?? []).map((entry) => entry.blockId ?? '');
  }

  it.each([
    ['an import of its own', { 'CLAUDE.md': '# Notes\n\n@AGENTS.md\n' }],
    ['an import with ./', { 'CLAUDE.md': 'Read @./AGENTS.md first.\n' }],
    ['an import in inline markdown', { 'CLAUDE.md': 'Shared rules: **@AGENTS.md** (and @README.md).\n' }],
    ['an import in .claude/CLAUDE.md', { '.claude/CLAUDE.md': 'Rules: @../AGENTS.md\n' }],
    [
      'an import in .claude/CLAUDE.md beside a CLAUDE.md that only shows the import in a fence',
      {
        'CLAUDE.md': '# Project\n\n```md\n@AGENTS.md\n```\n',
        '.claude/CLAUDE.md': '@../AGENTS.md\n',
      },
    ],
    ['an import of a heading in AGENTS.md', { 'CLAUDE.md': 'Read @AGENTS.md#principles first.\n' }],
    ['an import of a heading in .claude/CLAUDE.md', { '.claude/CLAUDE.md': '@../AGENTS.md#top\n' }],
  ])('drops the import block when the project already has %s', (_name, files) => {
    expect(keptBlocks(files)).toEqual(['claude-code']);
  });

  it.each([
    ['no CLAUDE.md', undefined],
    ['no import', '# Notes\n'],
    ['the import only in a code fence', '```md\n@AGENTS.md\n```\n'],
    ['the import only in an HTML comment', '<!-- @AGENTS.md -->\n'],
    ['the import only in a code span', 'Write `@AGENTS.md` to import it.\n'],
    ['the import only in a code span with spaces', 'Write ` @AGENTS.md ` to import it.\n'],
    ['only an address that ends like it', 'Write to ops@AGENTS.md.\n'],
    ['only an import of the AGENTS.md above the project', '@../AGENTS.md\n'],
    ['only a path that ends in a full stop', 'Shared rules: @AGENTS.md.\n'],
    ['only an @ after a bracket', 'The shared rules (@AGENTS.md) apply.\n'],
    ['the import only in indented code', '# Notes\n\nTo import a file, write:\n\n    @AGENTS.md\n'],
    ['the import only in frontmatter', '---\nimports: @AGENTS.md\n---\n'],
    [
      "the import only in the kit's own block",
      `${marker('begin', 'agents-import')}\n@AGENTS.md\n${marker('end', 'agents-import')}\n`,
    ],
    [
      "only an indented import after the kit's own block, which Claude Code reads as code",
      `Intro\n${marker('begin', 'agents-import')}\n@AGENTS.md\n${marker('end', 'agents-import')}\n    @AGENTS.md\n`,
    ],
    [
      "the import only in the kit's own block, first after a byte-order mark",
      `\uFEFF${marker('begin', 'agents-import')}\r\n@AGENTS.md\r\n${marker('end', 'agents-import')}\r\n`,
    ],
    [
      'only an import after lone-CR dashes, which Claude Code reads as a rule and an open fence, not frontmatter',
      '---\r```\r---\r@AGENTS.md\r',
    ],
    [
      "only an import after a kit block that opens an HTML block, which Claude Code reads as the block's HTML",
      `${marker('begin', 'claude-code')}\n<details>\n${marker('end', 'claude-code')}\n@AGENTS.md\n`,
    ],
    [
      "only an import in a comment that the kit block's blank line leaves open, which a masked block would close",
      `<p align="center">\n${marker('begin', 'claude-code')}\n${blockOf(tree, 'CLAUDE.md', 'claude-code')}${marker('end', 'claude-code')}\n<!-- TODO\n\n@AGENTS.md\n`,
    ],
    [
      'only an import in a CLAUDE.md over 4 MiB, which Claude Code skips whole',
      `@AGENTS.md\n${'a'.repeat(4 * MIB)}`,
    ],
  ])('keeps the import block when there is %s', (_name, claude) => {
    expect(keptBlocks(claude === undefined ? {} : { 'CLAUDE.md': claude })).toEqual([
      'agents-import',
      'claude-code',
    ]);
  });

  it('drops the import block when the project imports it below the kit block', () => {
    const claudeCode = `${marker('begin', 'claude-code')}\n${blockOf(tree, 'CLAUDE.md', 'claude-code')}${marker('end', 'claude-code')}\n`;
    expect(keptBlocks({ 'CLAUDE.md': `${claudeCode}\n@AGENTS.md\n` })).toEqual(['claude-code']);
  });

  it("keeps the import block when the kit's new version of another block would hide the project's import", () => {
    const rendered: RenderTree = new Map([
      ['CLAUDE.md', [blockEntry('agents-import', '@AGENTS.md\n'), blockEntry('claude-code', '<details>\n')]],
    ]);
    const claude = `${marker('begin', 'claude-code')}\nPointers\n${marker('end', 'claude-code')}\n@AGENTS.md\n`;
    const kept = withoutImportedBlocks(rendered, (file) => (file === 'CLAUDE.md' ? claude : undefined));
    expect(kept.get('CLAUDE.md')?.map((entry) => entry.blockId)).toEqual(['agents-import', 'claude-code']);
  });

  it.each([
    ['.claude/settings.json', '{ "claudeMdExcludes": ["**/.claude/CLAUDE.md"] }'],
    [
      '.claude/settings.local.json',
      '\uFEFF{\n  // personal\n  "claudeMd\\u0045xcludes": ["**/.claude/CLAUDE.md"],\n}',
    ],
  ])(
    'keeps the import block when %s sets claudeMdExcludes, so .claude/CLAUDE.md may not load',
    (file, text) => {
      expect(keptBlocks({ '.claude/CLAUDE.md': '@../AGENTS.md\n', [file]: text })).toEqual([
        'agents-import',
        'claude-code',
      ]);
    },
  );

  it('keeps the import block when CLAUDE.md imports a chain that may reach .claude/CLAUDE.md at its last hop', () => {
    const files = {
      'CLAUDE.md': '@a.md\n',
      'a.md': '@b.md\n',
      'b.md': '@c.md\n',
      'c.md': '@.claude/CLAUDE.md\n',
      '.claude/CLAUDE.md': '@../AGENTS.md\n',
    };
    expect(keptBlocks(files)).toEqual(['agents-import', 'claude-code']);
  });

  it('keeps the import block when .claude/CLAUDE.md has frontmatter whose paths nest themselves, which Claude Code skips', () => {
    const companion = '---\npaths: &x [*x]\n---\n@../AGENTS.md\n';
    expect(keptBlocks({ 'CLAUDE.md': '# Project\n', '.claude/CLAUDE.md': companion })).toEqual([
      'agents-import',
      'claude-code',
    ]);
  });

  it('keeps the import block when .claude/CLAUDE.md has emphasis deep enough to overflow Claude Code, which skips it', () => {
    const companion = `${'*'.repeat(25_000)}x${'*'.repeat(25_000)}\n\n@../AGENTS.md\n`;
    expect(keptBlocks({ 'CLAUDE.md': '# Project\n', '.claude/CLAUDE.md': companion })).toEqual([
      'agents-import',
      'claude-code',
    ]);
  });

  it('reads a CLAUDE.md with a long run after an @ in linear time', () => {
    const started = processorTime();
    withoutImportedBlocks(tree, (file) => (file === 'CLAUDE.md' ? `@${'.'.repeat(200_000)}x\n` : undefined));
    expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
  });

  it("gives a workspace package that imports the workspace's AGENTS.md an import of its own AGENTS.md", () => {
    const kept = withoutImportedBlocks(tree, (file) =>
      file === 'CLAUDE.md' ? 'Workspace rules: @../../AGENTS.md\n' : undefined,
    );
    const imports = kept.get('CLAUDE.md')?.find((entry) => entry.blockId === 'agents-import');
    expect(imports?.content).toBe('\n@AGENTS.md\n\n');
  });
});

describe('withoutRefusedImports', () => {
  it('leaves out a kit import that may name a file outside the project without asking the refusal', () => {
    const tree: RenderTree = new Map([['CLAUDE.md', [blockEntry('agents-import', '@../AGENTS.md\n')]]]);
    const asked: string[] = [];
    const result = withoutRefusedImports(tree, (target) => {
      asked.push(target);
      return undefined;
    });
    expect(result.tree.size).toBe(0);
    expect(result.refused).toEqual([
      { file: 'CLAUDE.md', target: '../AGENTS.md', reason: 'it may name a file outside the project' },
    ]);
    expect(asked).toEqual([]);
  });
});
