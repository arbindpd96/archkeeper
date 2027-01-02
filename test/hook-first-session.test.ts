import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { catchUp } from '../src/hooks/runtime/duplicates/duplicates.js';
import { tempDir, tempRepo, writeFiles } from './helpers.js';
import { contextOf, memoryText } from './hook-helpers.js';

const FIRST = 'First session in this project on this computer';
const WHOLE = {
  'AGENTS.md': '# Rules\n',
  'docs/features/login/MEMORY.md': memoryText(),
  'docs/adr/0001-a.md': '# A\n',
};

function cloned(files: Readonly<Record<string, string>> = WHOLE): string {
  const dir = tempDir();
  writeFiles(dir, files);
  return dir;
}

describe('the first session of someone who got the project with git', () => {
  // The tests themselves run on a build server too, where the hook stays silent.
  beforeEach(() => {
    vi.stubEnv('CI', '');
    vi.stubEnv('CLAUDE_CODE_REMOTE', '');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('has Claude say once where the rules, the notes and the decisions are, before the notes', () => {
    const dir = cloned();
    const context = contextOf(dir);
    expect(context).toContain(
      `\n\n${FIRST}: after your answer, tell the user in one sentence that the rules are in AGENTS.md, ` +
        'the notes in docs/features and the decisions in docs/adr.\n\n## Next step',
    );
    expect(contextOf(dir)).not.toContain(FIRST);
  });

  it('gives way to notes that would not fit whole beside it', () => {
    const next = `${'Go on. '.repeat(90)}END`;
    const context = contextOf(cloned({ ...WHOLE, 'docs/features/login/MEMORY.md': memoryText({ next }) }));
    expect(context).toContain(next);
    expect(context).not.toContain('(truncated)');
    expect(context).not.toContain(FIRST);
  });

  it('names only what is there', () => {
    expect(contextOf(cloned({ 'AGENTS.md': '# Rules\n' }))).toMatch(/that the rules are in AGENTS\.md\.$/);
    expect(contextOf(cloned({ 'docs/adr/0001-a.md': '# A\n' }))).not.toContain(FIRST);
    const templates = { 'docs/features/_template/MEMORY.md': '# T\n', 'docs/adr/0000-template.md': '# T\n' };
    expect(contextOf(cloned({ 'AGENTS.md': '# Rules\n', ...templates }))).toMatch(
      /rules are in AGENTS\.md\.$/,
    );
  });

  it('stays silent where setup or update made the local folder, and after a compaction', () => {
    const dir = cloned();
    mkdirSync(path.join(dir, BRAND.stateDir, 'local'), { recursive: true });
    expect(contextOf(dir)).not.toContain(FIRST);
    expect(contextOf(cloned(), { source: 'compact' })).not.toContain(FIRST);
  });

  it('is greeted also when the hook of the lookup list comes first', () => {
    const local = `${BRAND.stateDir}/local`;
    const config = { [`${BRAND.stateDir}/config.json`]: '{"preset":"full"}' };
    const code = { ...config, 'AGENTS.md': '# Rules\n', 'a.ts': 'export function add() {}\n' };
    const startList = (projectDir: string): unknown => catchUp({ projectDir, home: tempDir() }, 60_000);

    const dir = tempRepo({ ...code, [`${BRAND.hookDir}/session-start.mjs`]: '' });
    expect(startList(dir)).toEqual({ kind: 'done' });
    expect(existsSync(path.join(dir, local))).toBe(false);
    expect(contextOf(dir)).toContain(FIRST);
    startList(dir);
    expect(existsSync(path.join(dir, local, 'code-index.txt'))).toBe(true);

    const withoutGreeting = tempRepo(code);
    startList(withoutGreeting);
    expect(existsSync(path.join(withoutGreeting, local, 'code-index.txt'))).toBe(true);
  });

  it('stays silent in a second worktree, also in a folder of it', () => {
    const dir = cloned({
      ...WHOLE,
      '.git': 'gitdir: ../main/.git/worktrees/b\n',
      'packages/api/AGENTS.md': '# A\n',
    });
    expect(contextOf(path.join(dir, 'packages/api'))).not.toContain(FIRST);
    expect(contextOf(dir)).not.toContain(FIRST);
  });

  it.each(['.git/modules/b', '.git/worktrees/a/modules/b'])(
    'is greeted in a submodule, whose .git is a file too: %s',
    (gitDir) => {
      expect(contextOf(cloned({ ...WHOLE, '.git': `gitdir: ../main/${gitDir}\n` }))).toContain(FIRST);
    },
  );

  it.each(['CI', 'CLAUDE_CODE_REMOTE'])(
    'stays silent where %s says that each run has a new clone',
    (name) => {
      vi.stubEnv(name, 'true');
      expect(contextOf(cloned())).not.toContain(FIRST);
    },
  );
});
