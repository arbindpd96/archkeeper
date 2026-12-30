import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../src/core/brand.ts';
import { exitWith, git, isolatedGitEnv, npm } from './lib.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const NETWORK = 'Check the network, then run it again.';
const NO_GIT = 'Check that git is installed.';
/** The published version most people update from. */
const PREVIOUS = '0.2.0';
const SETTINGS = '.claude/settings.json';

// Without it, Claude would first ask which feature is active, and its reminders would mix with what a step must show.
const NO_MEMORY = '--modules=-feature-memory';

/** A design tool's export with two tokens, both new to the kit's empty starter file. */
export const EXPORT = 'design-export.json';
/** The colour of the new token as the table and a style sheet write it. */
export const COLOUR = '#3366ff';
const TOKENS = {
  color: {
    $type: 'color',
    brand: { $value: { colorSpace: 'srgb', components: [0.2, 0.4, 1] } },
  },
  space: { $type: 'dimension', small: { $value: { value: 10, unit: 'px' } } },
};

/** A file with a bug at the age of exactly 18, for the reviewer and the tester to find. */
export const JOIN = 'src/join.ts';
export const JOIN_TEXT = `/** Whether a person of this age may join. */
export function mayJoin(age: number): boolean {
  return age > 18;
}
`;

/** The kit's hooks that each project ends with, by the name of their file. */
const SHARED = ['format-on-edit', 'guard-bash', 'guard-secrets', 'proof-stop'];
export const HOOKS = { design: ['design-values', ...SHARED], teammate: SHARED };

/** Runs a kit's CLI in `project` and returns its exit code and output. */
function run(bin, project, ...args) {
  return spawnSync(process.execPath, [bin, ...args], { cwd: project, encoding: 'utf8' });
}

const binIn = (folder) => path.join(folder, 'node_modules', BRAND.npmName, 'dist', 'cli.mjs');

/** Runs the kit under test, installed in `project` as `npx` finds it there. */
export function kit(project, ...args) {
  return run(binIn(project), project, ...args);
}

/** Runs git in `project` with none of the maintainer's own git setup. */
export function projectGit(project, ...args) {
  return git(args, { cwd: project, env: isolatedGitEnv(), action: `run ${args[0]}`, nextStep: NO_GIT });
}

function configureGit(project) {
  projectGit(project, 'config', 'user.name', 'Demo');
  projectGit(project, 'config', 'user.email', 'demo@example.com');
  projectGit(project, 'config', 'commit.gpgsign', 'false');
  // A commit starts maintenance in the background, whose files come and go in .git while prepareProjects copies it.
  projectGit(project, 'config', 'maintenance.auto', 'false');
  projectGit(project, 'config', 'gc.auto', '0');
}

function commitAll(project, message) {
  projectGit(project, 'add', '-A');
  projectGit(project, 'commit', '-q', '-m', message);
}

function initWith(bin, project, ...flags) {
  const ran = run(bin, project, 'init', '--yes', NO_MEMORY, ...flags);
  if (ran.status !== 0) {
    exitWith(`live-acceptance: init exited ${ran.status}:\n${ran.stdout}${ran.stderr}`, 1);
  }
}

/** Makes the TypeScript example a repository with its tools and, so that `npx` starts it, the kit under test. */
function prepareExample(work, project) {
  cpSync(path.join(ROOT, 'examples', 'ts-app'), project, { recursive: true });
  writeFileSync(path.join(project, '.gitignore'), 'node_modules/\n');
  const quiet = ['--ignore-scripts', '--no-audit', '--no-fund'];
  npm(['install', ...quiet], { cwd: project, nextStep: NETWORK });
  npm(['pack', '--ignore-scripts', '--pack-destination', work], { cwd: ROOT, nextStep: 'Run npm ci first.' });
  const { version } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const tarball = path.join(work, `${BRAND.npmName}-${version}.tgz`);
  npm(['install', '--no-save', ...quiet, tarball], { cwd: project, nextStep: NETWORK });
  projectGit(project, 'init', '-q', '-b', 'main', '--template=');
  configureGit(project);
  commitAll(project, 'Start');
}

/** Exits unless update would change something and meet no conflict. */
function checkUpdate(project) {
  const waiting = kit(project, 'update', '--check').status;
  const ran = kit(project, 'update', '--dry-run', '--json');
  const conflicts = ran.stdout === '' ? ['no answer'] : JSON.parse(ran.stdout).conflicts;
  if (waiting === 1 && conflicts.length === 0) return;
  exitWith(
    `live-acceptance: update should have changes and no conflict; update --check exited ${waiting}, ` +
      `conflicts: ${conflicts.join(', ') || 'none'}.\n${ran.stderr}`,
    1,
  );
}

/** Sets the project up with the published PREVIOUS and adds the export of a design tool. */
function prepareOld(work, project) {
  const old = path.join(work, 'previous');
  mkdirSync(old);
  const spec = `${BRAND.npmName}@${PREVIOUS}`;
  npm(['install', '--prefix', old, '--ignore-scripts', '--no-audit', '--no-fund', spec], {
    cwd: old,
    nextStep: `Check the network and that ${spec} is on npm, then run it again.`,
  });
  initWith(binIn(old), project);
  writeFileSync(path.join(project, EXPORT), `${JSON.stringify(TOKENS, null, 2)}\n`);
  commitAll(project, `Set up with ${PREVIOUS}`);
  checkUpdate(project);
}

/** Points the offer in the project's settings at `branch`, since main has the plugin only after the release. */
function offerFrom(project, branch) {
  const file = path.join(project, SETTINGS);
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  const source = settings.extraKnownMarketplaces?.[BRAND.pluginName]?.source;
  if (source?.repo === undefined) {
    exitWith(`live-acceptance: init --offer-plugin left no marketplace in ${SETTINGS}.`, 1);
  }
  source.ref = branch;
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  return source.repo;
}

/** Sets the project up with the skills from the plugin, offered to the team, and clones it as a teammate does. */
function prepareTeam(project, teammate, branch) {
  initWith(binIn(project), project, '--skills', 'plugin', '--offer-plugin');
  const repository = offerFrom(project, branch);
  writeFileSync(path.join(project, JOIN), JOIN_TEXT);
  commitAll(project, 'Set up for the team');
  projectGit(path.dirname(project), 'clone', '-q', '--template=', project, teammate);
  configureGit(teammate);
  const tools = 'node_modules';
  cpSync(path.join(project, tools), path.join(teammate, tools), { recursive: true, verbatimSymlinks: true });
  return repository;
}

/** The hooks of the kit that the project's settings register, by the name of their file. */
export function registeredHooks(project) {
  const settings = readFileSync(path.join(project, SETTINGS), 'utf8');
  return [...settings.matchAll(/([\w-]+)\.mjs"/g)].map(([, name]) => name).sort();
}

/** The tests in the project that name `mayJoin` and are not committed. */
export function newTests(project) {
  return projectGit(project, 'ls-files', '-z', '--others', '--modified', '--exclude-standard')
    .split('\0')
    .filter((file) => /test|spec/i.test(file) && existsSync(path.join(project, file)))
    .filter((file) => readFileSync(path.join(project, file), 'utf8').includes('mayJoin'));
}

/**
 * Makes the projects in `work` and checks what needs no person: one set up with PREVIOUS that waits for its update,
 * and a teammate's clone of one whose settings offer the plugin from `branch`.
 */
export function prepareProjects(work, branch) {
  const design = path.join(work, 'live design');
  const team = path.join(work, 'live team');
  const teammate = path.join(work, 'live teammate');
  prepareExample(work, design);
  cpSync(design, team, { recursive: true, verbatimSymlinks: true });
  prepareOld(work, design);
  const repository = prepareTeam(team, teammate, branch);
  for (const project of [design, teammate]) {
    const report = kit(project, 'doctor');
    if (report.status === 0) continue;
    exitWith(`live-acceptance: doctor finds errors in a fresh project:\n${report.stdout}`, 1);
  }
  return { design, teammate, source: `${repository}@${branch}` };
}
