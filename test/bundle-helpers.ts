import path from 'node:path';
import { build, type Rolldown } from 'tsdown';
import { REPO_ROOT, tempDir } from './helpers.js';

/** Bundles one source file with a plugin, and returns the path of the bundle. */
export async function bundled(entry: string, plugin: Rolldown.Plugin): Promise<string> {
  const outDir = tempDir();
  await build({
    ...{ entry: { out: entry }, outDir, cwd: REPO_ROOT, config: false, logLevel: 'silent' },
    ...{ format: 'esm', platform: 'node', dts: false, plugins: [plugin], deps: { onlyBundle: false } },
  });
  return path.join(outDir, 'out.mjs');
}
