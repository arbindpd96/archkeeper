import { readFileSync, writeFileSync } from 'node:fs';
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
        outputOptions: { comments: { legal: true, jsdoc: false } },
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
    const program = readFileSync(path.join(outDir, 'app.mjs'), 'utf8');
    expect(program.split('\n').length).toBeLessThan(1_000);
    expect(program).toContain('CommanderError=class extends Error');
    expect(program).not.toContain('function printError(');
    expect(program).not.toContain('__NO_SIDE_EFFECTS__');
    expect(program).not.toContain('sourceMappingURL');
    const release = readFileSync(path.join(REPO_ROOT, '.github/workflows/release.yml'), 'utf8');
    const named = new Set(release.match(/[\w-]+\.mjs\.map/g));
    expect([...named], 'release.yml names one map, that of the program').toHaveLength(1);
    for (const file of named) {
      const map = JSON.parse(readFileSync(path.join(outDir, file), 'utf8')) as { sources: string[] };
      expect(map.sources.some((source) => source.endsWith('src/cli/main.ts'))).toBe(true);
    }
  });

  it('refuse a package the CLI does not list, such as a YAML parser', async () => {
    const outDir = tempDir();
    const entry = path.join(outDir, 'entry.mjs');
    const parser = path.join(REPO_ROOT, 'node_modules/yaml/dist/index.js');
    writeFileSync(entry, `import { parse } from ${JSON.stringify(parser)};\nconsole.log(parse('a: 1'));\n`);
    expect(cliBuilds).toHaveLength(1);
    for (const config of cliBuilds) {
      const options = { ...config, entry, cwd: REPO_ROOT, outDir, clean: false, config: false } as const;
      await expect(build({ ...options, logLevel: 'silent' })).rejects.toThrow(/yaml[\s\S]*onlyBundle/);
    }
  });
});
