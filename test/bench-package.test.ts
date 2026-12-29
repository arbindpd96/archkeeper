import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, stubEnv, tempDir } from './helpers.js';

interface ScriptHelpers {
  readonly npm: (args: readonly string[], options: { cwd: string; nextStep: string }) => string;
}

const isBenchmark = (file: string): boolean => file.startsWith('benchmarks/');

describe('benchmarks/', () => {
  it('exists, and npm packs nothing from it (ADR-0018)', async () => {
    const helpers = pathToFileURL(path.join(REPO_ROOT, 'scripts/lib.mjs')).href;
    const { npm } = (await import(helpers)) as ScriptHelpers;
    expect(existsSync(path.join(REPO_ROOT, 'benchmarks'))).toBe(true);
    stubEnv('npm_config_cache', tempDir());
    stubEnv('npm_config_offline', 'true');
    stubEnv('npm_config_update_notifier', 'false');
    const args = ['pack', '--dry-run', '--json', '--ignore-scripts'];
    const output = npm(args, { cwd: REPO_ROOT, nextStep: 'Run it as npm test.' });
    const [pack] = JSON.parse(output.slice(output.search(/\[\s*\{/))) as [{ files: { path: string }[] }];
    const files = pack.files.map((file) => file.path);
    expect(files).toContain('package.json');
    expect(files.filter(isBenchmark)).toEqual([]);
  });

  it('is not in the committed list of published files either', () => {
    const listed = readFileSync(path.join(REPO_ROOT, 'scripts/package-files.txt'), 'utf8').split('\n');
    expect(listed.filter(isBenchmark)).toEqual([]);
  });
});
