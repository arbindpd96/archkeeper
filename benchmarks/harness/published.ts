import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { SEMVER } from '../../src/core/version.js';
import { cleanEnv, REPO } from './project.js';
import type { PublishedKit } from './types.js';

// The script looks for a version to upgrade from, so it wants to know the one to upgrade to: any later one will do.
const ANY_LATER = '9999.0.0';

/** Puts the tarball of a published version into a folder. */
export type FetchRelease = (version: string, folder: string) => void;

/** Fetches a version from the npm registry and checks its bytes, as the release's own upgrade test does. */
export const fetchFromNpm: FetchRelease = (version, folder) => {
  const script = path.join(REPO, 'scripts', 'previous-release.mjs');
  // The key or token that pays stays here. A proxy has to be named, or npm finds no way out behind one.
  const proxies = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => /^https?_proxy$/i.test(name)),
  );
  execFileSync(process.execPath, [script, ANY_LATER, folder, '--from', version], {
    cwd: REPO,
    env: { ...proxies, ...cleanEnv(homedir()) },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
};

function unpacked(version: string, folder: string): PublishedKit {
  const tarball = readdirSync(folder).find((file) => file.endsWith(`-${version}.tgz`));
  if (tarball === undefined) {
    throw new Error(`Version ${version} could not be fetched from the npm registry.`);
  }
  // A bare file name, since some versions of tar read the colon of a Windows path as a host.
  execFileSync('tar', ['-xzf', tarball], { cwd: folder, stdio: ['ignore', 'ignore', 'pipe'] });
  const cli = path.join(folder, 'package', 'dist', 'cli.mjs');
  if (!existsSync(cli)) {
    throw new Error(`Version ${version} has no dist/cli.mjs, so there is no kit to test.`);
  }
  const digest = createHash('sha512')
    .update(readFileSync(path.join(folder, tarball)))
    .digest('base64');
  return { version, integrity: `sha512-${digest}`, cli };
}

/** Fetches and unpacks a published version, hands it to `use` and removes it. */
export function withPublishedKit<T>(
  version: string,
  use: (kit: PublishedKit) => T,
  fetch: FetchRelease = fetchFromNpm,
): T {
  if (!SEMVER.test(version)) {
    throw new Error(`--kit-version needs a version such as 0.4.0, not "${version}".`);
  }
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'bench-kit-')));
  try {
    fetch(version, folder);
    return use(unpacked(version, folder));
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  }
}
