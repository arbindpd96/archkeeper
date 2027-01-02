import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { guardBash } from '../src/hooks/runtime/bash/guard.js';
import { tempDir, writeFiles } from './helpers.js';
import { bashDecision, hookAnswer, PROJECT } from './hook-helpers.js';

// Every line here is judged as text; none is run. The project has README.md, package.json and src/a.ts.
describe('guard-bash: git checkout of a file in another folder', () => {
  it.each([
    'cd src && git checkout a.ts',
    'cd src && npx cross-env A=1 git checkout a.ts',
    'pushd src; git checkout -q a.ts',
    'git -C src checkout a.ts',
    'git -C ./src/../src checkout a.ts',
    'cd src && git -C .. checkout README.md',
    `cd /tmp && git checkout ${PROJECT}/src/a.ts`,
    `cd /tmp && git -C ${PROJECT} checkout src/a.ts`,
    'cd ~/work/project-x/src && git checkout a.ts',
    'npm ci && cd src && git checkout a.ts && ls',
    "bash -c 'cd src && git checkout a.ts'",
    'cd "$D" && git checkout src/a.ts',
    'git -C "$D" checkout src/a.ts',
    'git -C ~/work/project-x/src checkout a.ts',
    'git -C "$HOME/work/project-x" -C src checkout a.ts',
    'git -C "$PWD/src" checkout a.ts',
    'git -C "$CLAUDE_PROJECT_DIR/src" checkout a.ts',
  ])('asks: %s', (command) => {
    expect(bashDecision(command)).toBe('ask');
  });

  it.each([
    'cd src && git checkout main',
    'cd src && git checkout feat/a.ts',
    'cd src && git checkout -b a.ts',
    'cd test && git checkout a.ts',
    'git -C src checkout notes.md',
    'git -C ../other checkout main',
    'git -C ~/work/project-x checkout main',
    'git -C ~/work/project-x/src checkout notes.md',
    'cd src && npx cross-env A=1 git checkout main',
    'cd "$D" && git checkout main',
    'git checkout "$BRANCH"',
  ])('passes: %s', (command) => {
    expect(bashDecision(command)).toBe('allow');
  });

  it('finds the file on disk from the session’s folder and from the one cd reaches', () => {
    const dir = tempDir();
    writeFiles(dir, { 'packages/web/notes.md': 'x' });
    const outcome = (command: string): string =>
      hookAnswer(
        guardBash,
        { tool_name: 'Bash', tool_input: { command }, cwd: path.join(dir, 'packages') },
        { projectDir: dir },
      ).outcome;
    expect(outcome('cd web && git checkout notes.md')).toBe('ask');
    expect(outcome(`cd "${path.join(dir, 'packages', 'web')}" && git checkout notes.md`)).toBe('ask');
    expect(outcome('git -C web checkout notes.md')).toBe('ask');
    expect(outcome('git checkout notes.md')).toBe('allow');
  });

  it.runIf(process.platform === 'win32').each(['C:/', '/c', '/c/', '/cygdrive/c'])(
    'finds a folder at the root of the drive %s',
    (root) => {
      const payload = { tool_name: 'Bash', tool_input: { command: `cd ${root} && git checkout Windows` } };
      expect(hookAnswer(guardBash, payload, { projectDir: tempDir() }).outcome).toBe('ask');
    },
  );
});
