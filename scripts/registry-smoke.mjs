#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { BRAND } from '../src/core/brand.ts';
import { exitWith, npm } from './lib.mjs';

const USAGE = 'Usage: node scripts/registry-smoke.mjs <version> [--package <spec>]';
const REGISTRY = 'https://registry.npmjs.org/';
const EXAMPLES = path.resolve(import.meta.dirname, '..', 'examples');
const FIXTURES = ['ts-app', 'py-app', 'mixed'];
const NEXT_STEP = 'Do not announce this version; see Rollback in docs/releasing.md.';

/** Reads the command line: the released version, and the package to run when it is not that version on npm. */
function readOptions() {
  try {
    const { values, positionals } = parseArgs({
      options: { package: { type: 'string' } },
      allowPositionals: true,
    });
    const [version, ...extra] = positionals;
    if (!version || extra.length > 0) throw new Error('give exactly one version');
    return { version, spec: values.package ?? `${BRAND.npmName}@${version}` };
  } catch (error) {
    return exitWith(`registry-smoke: ${error.message}\n${USAGE}`, 2);
  }
}

/** Stops the smoke test, naming the fixture and what is broken. */
const fail = (fixture, problem) => exitWith(`registry-smoke: ${fixture}: ${problem}\n${NEXT_STEP}`, 1);

/** Runs the package's bin in `cwd` as `npx <spec>` does, returning stdout or exiting with its error. */
function runBin(spec, args, cwd) {
  const options = ['--yes', '--ignore-scripts', '--registry', REGISTRY, '--package', spec];
  return npm(['exec', ...options, '--', BRAND.binName, ...args], { cwd, nextStep: NEXT_STEP });
}

/** Reads a JSON file init should have written, or exits naming it. */
function readJson(project, file) {
  try {
    return JSON.parse(readFileSync(path.join(project, file), 'utf8'));
  } catch (error) {
    return fail(path.basename(project), `init left no readable ${file}: ${error.message}`);
  }
}

/** Checks that the lock names the released version and that every file it lists is in the project. */
function checkLock(project, version) {
  const fixture = path.basename(project);
  const lock = readJson(project, `${BRAND.stateDir}/lock.json`);
  if (lock.kit?.version !== version) {
    fail(fixture, `the lock names version ${lock.kit?.version}, not ${version}`);
  }
  const files = [lock.files, lock.blocks, lock.json].flatMap((entries) => Object.keys(entries ?? {}));
  const missing = files.filter((file) => !existsSync(path.join(project, file)));
  if (files.length === 0) fail(fixture, 'the lock lists no files');
  if (missing.length > 0) fail(fixture, `init did not write ${missing.join(', ')}`);
}

/** Runs the self-test of every hook that settings.json registers, from the path Claude Code would run. */
function checkHooks(project) {
  const fixture = path.basename(project);
  const groups = Object.values(readJson(project, '.claude/settings.json').hooks ?? {}).flat();
  const scripts = groups.flatMap((group) => group.hooks.map((hook) => hook.args?.[0] ?? hook.command));
  if (scripts.length === 0) fail(fixture, 'settings.json registers no hook');
  for (const script of scripts) {
    const file = script.replace('${CLAUDE_PROJECT_DIR}', project);
    const run = spawnSync(process.execPath, [file, '--self-test'], {
      cwd: project,
      encoding: 'utf8',
      timeout: 30_000,
    });
    if (run.status !== 0) {
      fail(fixture, `${script} --self-test exited ${run.status}:\n${run.stdout}${run.stderr}`);
    }
  }
  return scripts.length;
}

/** Checks that a second init finds everything in place and plans no change. */
function checkSecondInit(project, spec) {
  const { plan } = JSON.parse(runBin(spec, ['init', '--yes', '--json'], project));
  const changes = plan
    .filter((entry) => entry.ops.some((op) => op.kind !== 'skip'))
    .map((entry) => entry.path);
  if (changes.length > 0) fail(path.basename(project), `a second init would change ${changes.join(', ')}`);
}

const { version, spec } = readOptions();
const work = mkdtempSync(path.join(tmpdir(), 'registry-smoke-'));
process.on('exit', () => rmSync(work, { recursive: true, force: true, maxRetries: 5 }));
const printed = runBin(spec, ['--version'], work).trim();
if (printed !== version) fail('--version', `printed ${printed}, not ${version}`);
for (const fixture of FIXTURES) {
  const project = path.join(work, 'my project é', fixture);
  cpSync(path.join(EXAMPLES, fixture), project, { recursive: true });
  runBin(spec, ['init', '--yes'], project);
  checkLock(project, version);
  const hooks = checkHooks(project);
  checkSecondInit(project, spec);
  process.stdout.write(
    `registry-smoke: ${spec} init --yes works on ${fixture} (${hooks} hooks self-tested).\n`,
  );
}
