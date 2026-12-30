import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { expect } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { realTemp, REPO_ROOT, runScript } from '../helpers.js';

/** The script that prepares the maintainer's live sitting. */
export const SCRIPT = 'scripts/live-acceptance.mjs';
/** The branch the prepared projects take the plugin from. */
export const BRANCH = 'chore/release-x';

/** What the script printed, and the two projects it made. */
export interface Sitting {
  readonly list: string;
  readonly design: string;
  readonly teammate: string;
}

/** Runs the kit under test as `npx` finds it in the project. */
export function runKit(
  project: string,
  ...args: string[]
): { status: number | null; stdout: string; stderr: string } {
  const bin = path.join(project, 'node_modules', BRAND.npmName, 'dist/cli.mjs');
  return spawnSync(process.execPath, [bin, ...args], { cwd: project, encoding: 'utf8' });
}

/** Runs the script with a stand-in for npm, so nothing is downloaded, and finds the projects in what it printed. */
export function prepareSitting(): Sitting {
  const folder = realTemp();
  const npm = path.join(REPO_ROOT, 'test/e2e/fixtures/npm-cli.cjs');
  const env = { npm_execpath: npm, TMPDIR: folder, TEMP: folder, TMP: folder };
  const result = runScript(SCRIPT, { args: ['--plugin-ref', BRANCH], env, timeoutMs: 120_000 });
  expect(result).toMatchObject({ status: 0, stderr: '' });
  const design = /cd "(.+)" && npx \S+ update/.exec(result.stdout)?.[1] ?? '';
  return { list: result.stdout, design, teammate: path.join(path.dirname(design), 'live teammate') };
}
