import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { FetchRelease } from '../benchmarks/harness/published.js';
import { REPO_ROOT, writeFiles } from './helpers.js';

const urlOf = (file: string): string => JSON.stringify(pathToFileURL(path.join(REPO_ROOT, file)).href);

/** The command-line program of this repository, for a stand-in of a published package. */
export const THIS_KIT = [
  `await import(${urlOf('scripts/ts-resolve.mjs')});`,
  `await import(${urlOf('src/cli/bin.ts')});`,
].join('\n');

/** Stands in for the npm registry: packs a release whose program is `cli`, without the network. */
export const releaseWith =
  (cli: string): FetchRelease =>
  (version, folder) => {
    writeFiles(folder, { 'package/dist/cli.mjs': cli });
    execFileSync('tar', ['-czf', `kit-${version}.tgz`, 'package'], { cwd: folder });
  };
