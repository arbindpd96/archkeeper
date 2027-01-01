import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { read, REPO_ROOT, type RunResult, tempDir, withEnv, writeFiles } from './helpers.js';

const LIB = pathToFileURL(path.join(REPO_ROOT, 'scripts/lib.mjs')).href;

function setOutputs(dir: string, values: Record<string, string>): RunResult {
  const code = `import { setOutputs } from ${JSON.stringify(LIB)};\nsetOutputs(${JSON.stringify(values)});`;
  return spawnSync(process.execPath, ['--input-type=module', '--eval', code], {
    encoding: 'utf8',
    env: withEnv({ GITHUB_OUTPUT: path.join(dir, 'outputs') }),
  });
}

describe('setOutputs', () => {
  it('hands on a checksum and a Windows path as they are', () => {
    const dir = tempDir();
    const integrity = `sha512-${'a+/'.repeat(28)}aa==`;
    expect(setOutputs(dir, { integrity, tarball: 'C:\\my folder\\kit.tgz' }).status).toBe(0);
    expect(read(dir, 'outputs')).toBe(`integrity=${integrity}\ntarball=C:\\my folder\\kit.tgz\n`);
  });

  it.each(['1.0.0\nmode=draft', '1.0.0\rmode=draft'])('refuses %j, which could set an output', (version) => {
    const dir = tempDir();
    writeFiles(dir, { outputs: '' });
    const { status, stderr } = setOutputs(dir, { name: 'kit', version });
    expect(status).toBe(1);
    expect(stderr).toContain('a line break in the output version');
    expect(read(dir, 'outputs')).toBe('');
  });
});
