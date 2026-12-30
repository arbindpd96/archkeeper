import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { runScript, tempDir, writeFiles, type RunResult } from './helpers.js';

const BYTES = 'the tarball npm serves';
const SHA512 = `sha512-${createHash('sha512').update(BYTES).digest('base64')}`;
const OTHER = `sha512-${createHash('sha512').update('other bytes').digest('base64')}`;

// Stands in for npm-cli.js, so no test reaches the registry: it logs each call, answers view and "downloads" on pack.
const STAND_IN = `
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
appendFileSync(path.join(__dirname, 'calls.log'), JSON.stringify(args) + '\\n');
const answer = readFileSync(path.join(__dirname, 'answer.txt'), 'utf8');
if (answer.startsWith('E')) {
  console.error('npm error code ' + answer);
  process.exitCode = 1;
} else if (args[0] === 'view') process.stdout.write(answer);
else {
  const name = args[1].replace('@', '-') + '.tgz';
  writeFileSync(path.join(args[args.indexOf('--pack-destination') + 1], name), ${JSON.stringify(BYTES)});
}
`;

interface Fetched extends RunResult {
  readonly calls: string[][];
  readonly outputs: string;
  readonly tarball: string;
}

const lists = (version: string, integrity = SHA512): string =>
  JSON.stringify({ version, 'dist.integrity': integrity });

function previousRelease(answer: string, version = '0.2.0', more: string[] = []): Fetched {
  const dir = tempDir();
  writeFiles(dir, { 'npm-cli.js': STAND_IN, 'answer.txt': answer, 'calls.log': '', outputs: '' });
  const destination = path.join(dir, 'previous');
  const env = {
    npm_execpath: path.join(dir, 'npm-cli.js'),
    GITHUB_OUTPUT: path.join(dir, 'outputs'),
    GITHUB_ACTIONS: 'true',
  };
  const result = runScript('scripts/previous-release.mjs', { args: [version, destination, ...more], env });
  const log = readFileSync(path.join(dir, 'calls.log'), 'utf8').split('\n').filter(Boolean);
  return {
    ...result,
    calls: log.map((line) => JSON.parse(line) as string[]),
    outputs: readFileSync(path.join(dir, 'outputs'), 'utf8'),
    tarball: path.join(destination, `${BRAND.npmName}-0.1.0.tgz`),
  };
}

describe('previous-release', () => {
  it('downloads exactly the version npm tags latest, runs no script and prints its integrity', () => {
    const result = previousRelease(lists('0.1.0'));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.outputs).toBe(`skipped=false\ntarball=${result.tarball}\n`);
    expect(result.stdout).toContain(`${BRAND.npmName}@0.1.0 (${SHA512})`);
    const [view = [], pack = []] = result.calls;
    expect(view.slice(0, 2)).toEqual(['view', `${BRAND.npmName}@latest`]);
    expect(pack.slice(0, 3)).toEqual(['pack', `${BRAND.npmName}@0.1.0`, '--ignore-scripts']);
    for (const call of result.calls) expect(call).toContain('https://registry.npmjs.org/');
  });

  it('takes another version when one is named', () => {
    const result = previousRelease(lists('0.1.0'), '0.3.0', ['--from', '0.1.0']);
    expect(result.status).toBe(0);
    expect(result.calls[0]?.[1]).toBe(`${BRAND.npmName}@0.1.0`);
  });

  it.each([
    ['the placeholder, which has no init', '0.0.1', '0.1.0', '0.0.1 only holds the name'],
    ['the version being released', '0.2.0', '0.2.0', '0.2.0 is the version being released'],
    ['newer, as after a fix of an older line', '0.2.0', '0.1.1', '0.2.0 is newer than 0.1.1'],
    ['newer than a candidate of it', '0.2.0', '0.2.0-rc.1', '0.2.0 is newer than 0.2.0-rc.1'],
  ])('says so and passes when latest is %s', (_name, latest, version, reason) => {
    const result = previousRelease(lists(latest), version);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('::notice title=No upgrade tested::');
    expect(result.stdout).toContain(reason);
    expect(result.outputs).toBe('skipped=true\n');
    expect(result.calls).toHaveLength(1);
  });

  it('upgrades from a candidate to its final release', () => {
    expect(previousRelease(lists('0.1.0-rc.0'), '0.1.0').outputs).toContain('skipped=false');
  });

  it.each([
    ['npm does not know the package', 'E404', 'npm view failed'],
    ['npm cannot be reached', 'E503', 'npm view failed'],
    ['the answer is no JSON', 'oops', 'printed no JSON'],
    ['the answer names no sha512', lists('0.1.0', ''), 'no version with a sha512'],
    ['the version is none', lists('0.1.0\nskipped=true'), 'no version with a sha512'],
    ['the download has other bytes', lists('0.1.0', OTHER), `but npm lists ${OTHER}`],
  ])('fails, and never counts as skipped, when %s', (_name, answer, problem) => {
    const result = previousRelease(answer);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(problem);
    expect(result.outputs).toBe('');
  });

  it.each([[[]], [['0.2.0']], [['next', 'dir']], [['0.2.0', 'dir', '--from', '--json']]])(
    'rejects %j with usage',
    (args) => {
      const result = runScript('scripts/previous-release.mjs', { args });
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('Usage: node scripts/previous-release.mjs');
      expect(existsSync('dir')).toBe(false);
    },
  );
});
