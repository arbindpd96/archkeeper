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
const file = args[1].endsWith('@latest') ? 'answer.txt' : 'named.txt';
const answer = readFileSync(path.join(__dirname, file), 'utf8');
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

/** What npm answers for a version asked by its number, when that differs from its answer for `latest`. */
interface Surroundings {
  readonly changelog?: string;
  readonly named?: string;
}

function previousRelease(
  answer: string,
  version = '0.2.0',
  more: string[] = [],
  { changelog = '# kit\n', named = answer }: Surroundings = {},
): Fetched {
  const dir = tempDir();
  writeFiles(dir, { 'npm-cli.js': STAND_IN, 'answer.txt': answer, 'named.txt': named });
  writeFiles(dir, { 'CHANGELOG.md': changelog, 'calls.log': '', outputs: '' });
  const destination = path.join(dir, 'previous');
  const env = {
    npm_execpath: path.join(dir, 'npm-cli.js'),
    GITHUB_OUTPUT: path.join(dir, 'outputs'),
    GITHUB_ACTIONS: 'true',
  };
  const args = [version, destination, ...more];
  const result = runScript('scripts/previous-release.mjs', { args, env, cwd: dir });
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

  it('takes latest for an unreleased checkout that still has its version, and no older release', () => {
    const changelog = '# kit\n\n## 0.1.0\n\n## 0.0.9\n';
    const result = previousRelease(lists('0.1.0'), '0.1.0', ['--unreleased'], { changelog });
    expect(result.stderr).toBe('');
    expect(result.outputs).toBe(`skipped=false\ntarball=${result.tarball}\n`);
  });

  it.each([
    ['the placeholder', '0.0.1', '0.1.0'],
    ['newer than the checkout', '0.3.0', '0.2.0'],
  ])('tests nothing from a latest that is %s, unreleased or not', (_name, latest, version) => {
    expect(previousRelease(lists(latest), version, ['--unreleased']).outputs).toBe('skipped=true\n');
  });

  it.each([
    ['the placeholder, which has no init', '0.0.1', '0.1.0', '0.0.1 only holds the name'],
    ['the version being released', '0.2.0', '0.2.0', '0.2.0 is the version being released'],
    ['newer, as after a fix of an older line', '0.2.0', '0.1.1', '0.2.0 is newer than 0.1.1'],
    ['newer than a candidate of it', '0.2.0', '0.2.0-rc.1', '0.2.0 is newer than 0.2.0-rc.1'],
  ])('says so and passes when the changelog has no older release and latest is %s', (...row) => {
    const [, latest, version, reason] = row;
    const changelog = `# kit\n\n## ${version}\n\n## 0.1.0-rc.0\n\n## 0.0.1\n\n## 9.0.0\n\n### 0.0.9\n`;
    const result = previousRelease(lists(latest), version, [], { changelog });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('::notice title=No upgrade tested::');
    expect(result.stdout).toContain(reason);
    expect(result.stdout).toContain('CHANGELOG.md has no older release');
    expect(result.outputs).toBe('skipped=true\n');
    expect(result.calls).toHaveLength(1);
  });

  const CHANGELOG = '# kit\n\n## 0.3.0\n\n## 0.3.0-rc.0\n\n## 0.2.0\n\n## 0.10.0\n\n## 0.1.0\n';

  it.each([
    ['the placeholder, as after a rollback', '0.0.1'],
    ['the version being released', '0.3.0'],
    ['far newer', '99.0.0'],
  ])('takes the last release in the changelog when latest is %s', (_name, latest) => {
    const named = lists('0.2.0');
    const result = previousRelease(lists(latest), '0.3.0', [], { changelog: CHANGELOG, named });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.outputs).toMatch(/^skipped=false\ntarball=.+-0\.2\.0\.tgz\n$/);
    expect(result.stdout).toContain('::notice title=Upgrade tested from the changelog::');
    expect(result.stdout).toContain('Taking 0.2.0.');
    expect(result.calls.map((call) => call[1])).toEqual(
      ['latest', '0.2.0', '0.2.0'].map((version) => `${BRAND.npmName}@${version}`),
    );
  });

  it('orders the releases in the changelog as versions, not as text', () => {
    const named = lists('0.10.0');
    const result = previousRelease(lists('0.0.1'), '0.11.0', [], { changelog: CHANGELOG, named });
    expect(result.stdout).toContain('Taking 0.10.0.');
  });

  it.each([
    ['npm does not have it', 'E404', 'npm view failed'],
    ['npm answers with another version', lists('0.0.1'), 'no version with a sha512'],
    ['npm serves other bytes', lists('0.2.0', OTHER), `but npm lists ${OTHER}`],
  ])('fails when the changelog names the release and %s', (_name, named, problem) => {
    const result = previousRelease(lists('0.0.1'), '0.3.0', [], { changelog: CHANGELOG, named });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(problem);
    expect(result.outputs).toBe('');
  });

  it('fails without a changelog, since then nothing says whether there is an older release', () => {
    const dir = tempDir();
    writeFiles(dir, { 'npm-cli.js': STAND_IN, 'answer.txt': lists('0.0.1') });
    const env = { npm_execpath: path.join(dir, 'npm-cli.js') };
    const args = ['0.3.0', path.join(dir, 'previous')];
    const result = runScript('scripts/previous-release.mjs', { args, env, cwd: dir });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('CHANGELOG.md is missing');
  });

  it.each(['v0.2.0', '[0.2.0] - 2027-01-20', '0.2.0 (broken)', 'Unreleased', ''])(
    'fails, and never skips, at the changelog heading "## %s", which is no version',
    (heading) => {
      const changelog = `# kit\n\n## 0.3.0\n\n## ${heading}\n`;
      const result = previousRelease(lists('0.0.1'), '0.3.0', [], { changelog });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`"## ${heading}" in CHANGELOG.md must be a version`);
      expect(result.outputs).toBe('');
    },
  );

  it('reads a changelog with Windows line ends', () => {
    const changelog = CHANGELOG.replaceAll('\n', '\r\n');
    const result = previousRelease(lists('0.0.1'), '0.3.0', [], { changelog, named: lists('0.2.0') });
    expect(result.stdout).toContain('Taking 0.2.0.');
  });

  it('keeps to the version that was named, whatever the changelog says', () => {
    const result = previousRelease(lists('0.3.0'), '0.3.0', ['--from', '0.3.0'], { changelog: CHANGELOG });
    expect(result.outputs).toBe('skipped=true\n');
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
