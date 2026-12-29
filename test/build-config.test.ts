import { readFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'tsdown';
import { describe, expect, it } from 'vitest';
import builds, { hookBuilds } from '../tsdown.config.mjs';
import { REPO_ROOT, tempDir } from './helpers.js';

const cliBuilds = [builds].flat().filter((build) => !hookBuilds.includes(build));

describe('the builds', () => {
  it('drop JSDoc and keep comments marked as legal in every bundle', () => {
    const all = [builds].flat();
    expect(all.length).toBeGreaterThan(1);
    for (const build of all) {
      expect(build).toMatchObject({
        outputOptions: { comments: { legal: true, annotation: true, jsdoc: false } },
      });
    }
  });

  it('leave every hook bundle unminified, since users commit and review those files', () => {
    expect(hookBuilds.length).toBeGreaterThan(0);
    for (const build of hookBuilds) expect(build).not.toHaveProperty('minify');
  });

  it('minify the CLI and keep the class names that error names come from', async () => {
    const outDir = tempDir();
    expect(cliBuilds).toHaveLength(1);
    for (const config of cliBuilds) {
      await build({ ...config, cwd: REPO_ROOT, outDir, config: false, logLevel: 'silent' });
    }
    const program = readFileSync(path.join(outDir, 'main.mjs'), 'utf8');
    expect(program.split('\n').length).toBeLessThan(1_000);
    expect(program).toContain('CommanderError=class extends Error');
    expect(program).not.toContain('function printError(');
  });
});
