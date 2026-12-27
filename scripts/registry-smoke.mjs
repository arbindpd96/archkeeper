#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { BRAND } from '../src/core/brand.ts';
import { exitWith, npm } from './lib.mjs';

const USAGE = 'Usage: node scripts/registry-smoke.mjs <version> [--package <spec>] [--retry-ms <n>]';
const REGISTRY = 'https://registry.npmjs.org/';
const EXAMPLES = path.resolve(import.meta.dirname, '..', 'examples');
const FIXTURES = ['ts-app', 'py-app', 'mixed'];
// npm lets its edges serve a package's metadata for 5 minutes, so one may not list a new version yet.
const NOT_LISTED = /npm error code (?:ETARGET|E404)\b/;
const ATTEMPTS = 13;
const NEXT_STEP = 'Do not announce this version; see Rollback in docs/releasing.md.';

/** Reads the command line: the released version, the package to run when not that version, and the retry delay. */
function readOptions() {
  try {
    const { values, positionals } = parseArgs({
      options: { package: { type: 'string' }, 'retry-ms': { type: 'string', default: '30000' } },
      allowPositionals: true,
    });
    const [version, ...extra] = positionals;
    if (!version || extra.length > 0) throw new Error('give exactly one version');
    const retryMs = Number(values['retry-ms']);
    if (!Number.isInteger(retryMs) || retryMs < 0) throw new Error('--retry-ms takes a whole number');
    return { version, spec: values.package ?? `${BRAND.npmName}@${version}`, retryMs };
  } catch (error) {
    return exitWith(`registry-smoke: ${error.message}\n${USAGE}`, 2);
  }
}

/** Stops the smoke test, naming the fixture and what is broken. */
const fail = (fixture, problem) => exitWith(`registry-smoke: ${fixture}: ${problem}\n${NEXT_STEP}`, 1);

/** Runs the package's bin in `cwd` as `npx <spec>` does, returning stdout or exiting with its error. */
function runBin(spec, args, { cwd, npmOptions = ['--offline'], tolerate }) {
  const options = ['--yes', '--ignore-scripts', '--registry', REGISTRY, ...npmOptions, '--package', spec];
  return npm(['exec', ...options, '--', BRAND.binName, ...args], { cwd, nextStep: NEXT_STEP, tolerate });
}

/**
 * Downloads the package and returns the version its bin prints, waiting while npm does not list it yet. Later
 * runs are offline: they reuse this download, so no other edge can still answer that the version is missing.
 */
function firstRun(spec, cwd, retryMs) {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const printed = runBin(spec, ['--version'], { cwd, npmOptions: [], tolerate: NOT_LISTED });
    if (printed !== undefined) return printed.trim();
    process.stdout.write(`registry-smoke: npm does not list ${spec} yet (try ${attempt} of ${ATTEMPTS}).\n`);
    if (attempt < ATTEMPTS) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, retryMs);
  }
  return exitWith(`registry-smoke: npm still does not list ${spec} here. Re-run the failed jobs later.`, 1);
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
  const { plan } = JSON.parse(runBin(spec, ['init', '--yes', '--json'], { cwd: project }));
  const changes = plan
    .filter((entry) => entry.ops.some((op) => op.kind !== 'skip'))
    .map((entry) => entry.path);
  if (changes.length > 0) fail(path.basename(project), `a second init would change ${changes.join(', ')}`);
}

const { version, spec, retryMs } = readOptions();
const work = mkdtempSync(path.join(tmpdir(), 'registry-smoke-'));
process.on('exit', () => rmSync(work, { recursive: true, force: true, maxRetries: 5 }));
const printed = firstRun(spec, work, retryMs);
if (printed !== version) fail('--version', `printed ${printed}, not ${version}`);
for (const fixture of FIXTURES) {
  const project = path.join(work, 'my project é', fixture);
  cpSync(path.join(EXAMPLES, fixture), project, { recursive: true });
  runBin(spec, ['init', '--yes'], { cwd: project });
  checkLock(project, version);
  const hooks = checkHooks(project);
  checkSecondInit(project, spec);
  process.stdout.write(
    `registry-smoke: ${spec} init --yes works on ${fixture} (${hooks} hooks self-tested).\n`,
  );
}
