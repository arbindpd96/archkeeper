#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { BRAND } from '../src/core/brand.ts';
import { compareVersions, SEMVER } from '../src/core/version.ts';
import { exitWith, npm } from './lib.mjs';

const USAGE =
  'Usage: node scripts/previous-release.mjs <version to release> <destination> [--from <version or dist-tag>]';
const REGISTRY = 'https://registry.npmjs.org/';
// It only holds the name on npm: its bin prints a notice and knows no init.
const PLACEHOLDER = '0.0.1';
const INTEGRITY = /^sha512-[A-Za-z0-9+/]{86}==$/;
const NEXT_STEP =
  'No upgrade was tested. Check the network and the npm registry, then re-run the failed jobs.';

/** Reads the command line, exiting with usage when it is malformed. */
function readOptions() {
  try {
    const { values, positionals } = parseArgs({
      options: { from: { type: 'string', default: 'latest' } },
      allowPositionals: true,
    });
    const [version, destination, ...extra] = positionals;
    if (!SEMVER.test(version ?? '')) throw new Error('give the version to release');
    if (!destination || extra.length > 0) throw new Error('give exactly one destination');
    if (!/^\w[\w.-]*$/.test(values.from)) throw new Error('--from takes a version or a dist-tag');
    return { version, destination, from: values.from };
  } catch (error) {
    return exitWith(`previous-release: ${error.message}\n${USAGE}`, 2);
  }
}

/** Returns the version and the integrity the registry lists for `from`, or exits when either is unusable. */
function listed(from) {
  const spec = `${BRAND.npmName}@${from}`;
  const args = ['view', spec, 'version', 'dist.integrity', '--json', '--registry', REGISTRY];
  const answer = npm(args, { nextStep: NEXT_STEP });
  try {
    const { version, 'dist.integrity': integrity } = JSON.parse(answer);
    if (SEMVER.test(version) && INTEGRITY.test(integrity)) return { version, integrity };
  } catch (error) {
    return exitWith(`previous-release: npm view ${spec} printed no JSON: ${error.message}\n${NEXT_STEP}`, 1);
  }
  return exitWith(`previous-release: npm lists no version with a sha512 for ${spec}.\n${NEXT_STEP}`, 1);
}

/** Says why there is no upgrade from `previous` to `version`, or returns undefined when there is one. */
function reasonToSkip(previous, version) {
  if (previous === PLACEHOLDER) return `${previous} only holds the name on npm and has no init`;
  const order = compareVersions(previous, version);
  if (order === 0) return `${previous} is the version being released`;
  if (order > 0) return `${previous} is newer than ${version}, as after a fix of an older line`;
  return undefined;
}

/** Downloads the version and returns its tarball, or exits when its bytes are not the ones the registry lists. */
function download({ version, integrity }, destination) {
  mkdirSync(destination, { recursive: true });
  const spec = `${BRAND.npmName}@${version}`;
  const target = ['--registry', REGISTRY, '--pack-destination', destination];
  npm(['pack', spec, '--ignore-scripts', ...target], { nextStep: NEXT_STEP });
  const tarball = path.resolve(destination, `${BRAND.npmName}-${version}.tgz`);
  const actual = `sha512-${createHash('sha512').update(readFileSync(tarball)).digest('base64')}`;
  if (actual === integrity) return tarball;
  return exitWith(`previous-release: ${spec} is ${actual}, but npm lists ${integrity}.`, 1);
}

/** Hands the facts to the workflow's later steps. */
function writeOutputs(outputs) {
  const lines = Object.entries(outputs).map(([name, value]) => `${name}=${value}\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join(''));
}

const { version, destination, from } = readOptions();
const previous = listed(from);
const reason = reasonToSkip(previous.version, version);
if (reason === undefined) {
  const tarball = download(previous, destination);
  writeOutputs({ skipped: 'false', tarball });
  process.stdout.write(
    `previous-release: ${BRAND.npmName}@${previous.version} (${previous.integrity}) is in ${tarball}.\n`,
  );
} else {
  writeOutputs({ skipped: 'true' });
  const notice = process.env.GITHUB_ACTIONS === 'true' ? '::notice title=No upgrade tested::' : '';
  process.stdout.write(`${notice}previous-release: nothing to upgrade from: ${reason}.\n`);
}
