import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { packageRoot } from '../../src/cli/kit.js';
import type { Arm, Project, PublishedKit, Scenario } from './types.js';

/** The repository the benchmark runs from. */
export const REPO = packageRoot(import.meta.url);

const PASSED_ON = new Set(['PATH', 'PATHEXT', 'SYSTEMROOT', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR', 'LANG']);
const GIT_IDENTITY = [
  '-c',
  'user.name=bench',
  '-c',
  'user.email=bench@example.com',
  '-c',
  'commit.gpgsign=false',
  // A commit starts maintenance in the background, which can remove folders while a grader lists the files.
  '-c',
  'maintenance.auto=false',
];

/** An environment with only what programs need to start and `home` as an empty home folder: no key, token or setting. */
export function cleanEnv(home: string, from: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const kept = Object.entries(from).filter(([name]) => PASSED_ON.has(name.toUpperCase()));
  return { ...Object.fromEntries(kept), HOME: home, USERPROFILE: home, GIT_CONFIG_NOSYSTEM: '1' };
}

/** The commit the benchmark runs from. Git gets no key, only the user's home, whose config may mark the folder safe. */
export function headCommit(): string {
  const options = { cwd: REPO, env: cleanEnv(homedir()), encoding: 'utf8' } as const;
  return execFileSync('git', ['rev-parse', 'HEAD'], options).trim();
}

// The CLI runs from its sources, as the tests run it; the hooks it installs are the built bundles in dist/hooks/.
function builtCli(): string[] {
  if (!existsSync(path.join(REPO, 'dist', 'hooks'))) {
    throw new Error('dist/hooks/ is missing. Run npm run build first.');
  }
  const resolver = pathToFileURL(path.join(REPO, 'scripts', 'ts-resolve.mjs')).href;
  return ['--no-warnings', '--import', resolver, path.join(REPO, 'src', 'cli', 'bin.ts')];
}

function installKit(project: Project, preset: string, kit: PublishedKit | undefined): void {
  const cli = kit === undefined ? builtCli() : [kit.cli];
  // The old name of `setup`: every published version knows it, and 0.3.2 and older know no other.
  const setup = ['init', '--yes', '--preset', preset, '--cwd', project.dir];
  execFileSync(process.execPath, [...cli, ...setup], {
    env: project.env,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
}

function commitAll({ dir, env }: Project): void {
  const git = (...args: string[]): void => {
    execFileSync('git', [...GIT_IDENTITY, ...args], { cwd: dir, env, stdio: ['ignore', 'ignore', 'pipe'] });
  };
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'start');
}

/**
 * Copies the scenario's fixture, installs the kit in the arm with it, commits, and removes it all after `use`.
 * The kit is the published one when given, else the one built from this repository.
 */
export function withProject<T>(
  scenario: Scenario,
  arm: Arm,
  use: (project: Project) => T,
  kit?: PublishedKit,
): T {
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'bench-')));
  try {
    const home = path.join(work, 'home');
    const project = { dir: path.join(work, 'project'), env: cleanEnv(home) };
    mkdirSync(home);
    cpSync(path.join(REPO, 'examples', scenario.fixture), project.dir, { recursive: true });
    if (arm === 'with') installKit(project, scenario.preset, kit);
    commitAll(project);
    return use(project);
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}
