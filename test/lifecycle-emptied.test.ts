import { existsSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { commitFiles, fixtureCopy, git } from './helpers.js';
import { runInit, runUninstall, runUpdate } from './init-helpers.js';
import { configure, read, SETTINGS } from './update-helpers.js';

const LEFT_OUT = { remove: ['format-on-edit', 'feature-memory', 'proof'] };
const REVIEWED = '{\n  // Reviewed in PRs.\n  "permissions": { "allow": ["Bash(npm test)"] }\n}\n';

// A git copy of ts-app, committed with the user's files, set up by init.
async function committedInit(files: Readonly<Record<string, string>> = {}): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  git(dir, 'init', '-q', '-b', 'main');
  commitFiles(dir, files, { message: 'fixture' });
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

describe('an update that takes out the last kit entry of a list, then uninstall (#40, #41)', () => {
  it('drops the emptied hook lists, so uninstall leaves git status empty where the kit created every file', async () => {
    const dir = await committedInit();
    expect(read(dir, SETTINGS)).toContain('"PostToolUse"');
    configure(dir, { modules: LEFT_OUT });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(read(dir, SETTINGS)).not.toContain('"PostToolUse"');
    expect(read(dir, SETTINGS)).not.toContain('[]');
    const removed = await runUninstall(dir, ['--yes']);
    expect(removed.code).toBe(0);
    expect(existsSync(path.join(dir, SETTINGS))).toBe(false);
    expect(git(dir, 'status', '--porcelain', '--untracked-files=all')).toBe('');
  });

  it('gives back a settings file the user had, deep-equal and with its comment', async () => {
    const dir = await committedInit({ [SETTINGS]: REVIEWED });
    configure(dir, { modules: LEFT_OUT });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect((await runUninstall(dir, ['--yes'])).code).toBe(0);
    const after = read(dir, SETTINGS);
    expect(parse(after)).toEqual(parse(REVIEWED));
    expect(after).toContain('// Reviewed in PRs.');
  });

  it('deletes a settings file it created once the config leaves out every module that writes to it', async () => {
    const dir = await committedInit();
    configure(dir, { modules: { remove: [...LEFT_OUT.remove, 'safety'] } });
    const result = await runUpdate(dir, ['--yes', '--verbose']);
    expect(result.code).toBe(0);
    expect(existsSync(path.join(dir, SETTINGS))).toBe(false);
    expect(result.stdout).toContain(SETTINGS);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
  });
});
