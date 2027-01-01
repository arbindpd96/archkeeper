import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { fakeBin, REPO_ROOT, tempDir, withEnv, writeFiles, type RunResult } from './helpers.js';

const TARBALL = 'kit-1.0.0.tgz';
const FILES = ['package/dist/cli.mjs', 'package/package.json'];

const readWorkflow = (name: string): string =>
  readFileSync(path.join(REPO_ROOT, '.github/workflows', name), 'utf8');

/** The script of the one step whose name starts with `name`, as GitHub hands it to bash. */
function stepScript(workflow: string, name: string): string {
  const steps = readWorkflow(workflow)
    .split(/^ {6}- /m)
    .filter((step) => step.startsWith(`name: ${name}`));
  expect(steps).toHaveLength(1);
  const script = /^ {8}run: \|\n((?: {10}.*\n|\n)+)/m.exec(steps[0] ?? '')?.[1] ?? '';
  return script.replace(/^ {10}/gm, '');
}

function runStep(script: string, options: { cwd: string; env: NodeJS.ProcessEnv }): RunResult {
  const file = path.join(tempDir(), 'step.sh');
  writeFileSync(file, script);
  const env = withEnv({ GITHUB_REF_NAME: 'v1.0.0', ...options.env });
  const run = spawnSync('bash', ['-e', file], { cwd: options.cwd, env, encoding: 'utf8' });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

const integrity = (file: string): string =>
  `sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}`;

/** One package packed three times: as built, compressed at another level, and with its files in another order. */
function packs(): { built: string; recompressed: string; reordered: string } {
  const source = tempDir();
  writeFiles(source, { 'package/dist/cli.mjs': 'export {};\n'.repeat(500), 'package/package.json': '{}\n' });
  const tar = (files: string[]): Buffer => execFileSync('tar', ['-cf', '-', ...files], { cwd: source });
  const save = (name: string, bytes: Buffer): string => {
    const file = path.join(source, name);
    writeFileSync(file, bytes);
    return file;
  };
  const built = tar(FILES);
  return {
    built: save('built.tgz', gzipSync(built, { level: 9 })),
    recompressed: save('recompressed.tgz', gzipSync(built, { level: 1 })),
    reordered: save('reordered.tgz', gzipSync(tar(FILES.toReversed()), { level: 9 })),
  };
}

// The steps run on ubuntu, with its bash, openssl and tar.
describe.skipIf(process.platform === 'win32')('the clean build in the release', () => {
  const compare = (built: string, rebuilt: string): RunResult => {
    const temp = tempDir();
    writeFiles(temp, { 'release/.keep': '', 'rebuilt/.keep': '' });
    copyFileSync(built, path.join(temp, 'release', TARBALL));
    copyFileSync(rebuilt, path.join(temp, 'rebuilt', TARBALL));
    const env = { RUNNER_TEMP: temp, TARBALL, INTEGRITY: integrity(built) };
    return runStep(stepScript('release.yml', 'Compare the tarballs byte for byte'), { cwd: REPO_ROOT, env });
  };

  it('passes a tarball that is the same byte for byte', () => {
    const { built } = packs();
    expect(compare(built, built)).toMatchObject({ status: 0, stdout: '' });
  });

  it.each(['recompressed', 'reordered'] as const)(
    'fails a %s tarball, though its files are the same',
    (kind) => {
      const made = packs();
      const result = compare(made.built, made[kind]);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('2 files are the same in both');
      expect(result.stdout).toContain('::error title=The release is not its own build::');
    },
  );
});

describe.skipIf(process.platform === 'win32')('the check of what npm serves', () => {
  const check = (built: string, served: string, alreadyPublished: boolean): RunResult => {
    const cwd = tempDir();
    writeFiles(cwd, { 'built/.keep': '' });
    copyFileSync(built, path.join(cwd, 'built', TARBALL));
    const npm = fakeBin('npm', '#!/bin/sh\ncp "$SERVED" "registry/$TARBALL"\n');
    const env = {
      PATH: [npm, process.env.PATH ?? ''].join(path.delimiter),
      ...{ SERVED: served, SPEC: 'kit@1.0.0', TARBALL, INTEGRITY: integrity(built) },
      ALREADY_PUBLISHED: String(alreadyPublished),
    };
    return runStep(stepScript('release.yml', 'Require npm to serve the tarball'), { cwd, env });
  };

  it.each([
    ['the same tarball after a stage', 'built', false, 0],
    ['the same tarball after a laptop publish', 'built', true, 0],
    ['one compressed otherwise after a laptop publish', 'recompressed', true, 0],
    ['one compressed otherwise after a stage', 'recompressed', false, 1],
    ['another tar of the same files after a stage', 'reordered', false, 1],
    ['another tar of the same files after a laptop publish', 'reordered', true, 1],
  ] as const)('given %s', (_name, kind, alreadyPublished, status) => {
    const made = packs();
    const result = check(made.built, made[kind], alreadyPublished);
    expect(result.status).toBe(status);
    expect(result.stdout.includes('::error title=npm serves another package::')).toBe(status === 1);
  });
});

describe('the release dry run', () => {
  it('compares the tarballs with the lines the release uses', () => {
    const lines = (workflow: string, step: string): string[] => {
      const script = stepScript(workflow, step).split('\n');
      const start = script.findIndex((line) => line.startsWith('if ! cmp '));
      return script.slice(start, start + 2);
    };
    const release = lines('release.yml', 'Compare the tarballs byte for byte');
    expect(release[0]).toBe('if ! cmp "$RUNNER_TEMP/release/$TARBALL" "$RUNNER_TEMP/rebuilt/$TARBALL"; then');
    expect(lines('ci.yml', 'Pack a clean build of the same commit')).toEqual(release);
  });
});

describe.skipIf(process.platform === 'win32')('a folder in place of the tarball', () => {
  const FOLDER = { TARBALL, TARBALL_NAME: TARBALL, INTEGRITY: 'sha512-' };

  it('fails the comparison with the clean build', () => {
    const temp = tempDir();
    writeFiles(temp, { [`release/${TARBALL}/package.json`]: '{}\n', 'rebuilt/.keep': '' });
    const script = stepScript('release.yml', 'Compare the tarballs byte for byte');
    expect(runStep(script, { cwd: REPO_ROOT, env: { ...FOLDER, RUNNER_TEMP: temp } }).status).toBe(1);
  });

  it('never reaches npm in the stage job', () => {
    const temp = tempDir();
    writeFiles(temp, { [`release/${TARBALL}/package.json`]: '{}\n' });
    const npm = fakeBin('npm', '#!/bin/sh\ntouch reached\n');
    const env = { ...FOLDER, DIST_TAG: 'next', PATH: [npm, process.env.PATH ?? ''].join(path.delimiter) };
    const result = runStep(stepScript('release.yml', 'Stage the tarball'), { cwd: temp, env });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('::error title=No tarball::');
    expect(existsSync(path.join(temp, 'reached'))).toBe(false);
  });

  it('fails the check of what npm serves', () => {
    const temp = tempDir();
    writeFiles(temp, { [`built/${TARBALL}/package.json`]: '{}\n' });
    const npm = fakeBin('npm', '#!/bin/sh\nexit 0\n');
    const env = { ...FOLDER, SPEC: 'kit@1.0.0', PATH: [npm, process.env.PATH ?? ''].join(path.delimiter) };
    const script = stepScript('release.yml', 'Require npm to serve the tarball');
    for (const already of ['true', 'false']) {
      expect(runStep(script, { cwd: temp, env: { ...env, ALREADY_PUBLISHED: already } }).status).toBe(1);
    }
  });
});

describe.skipIf(process.platform === 'win32')('the update from the previous release', () => {
  const update = (changes: NodeJS.ProcessEnv, files: Record<string, string> = {}): RunResult => {
    const temp = tempDir();
    writeFiles(temp, { 'previous.tgz': 'old', [`release/${TARBALL}`]: 'new', ...files });
    const npm = fakeBin('npm', '#!/bin/sh\necho "npm $*"\necho "$KIT_E2E_FROM $KIT_E2E_TO"\n');
    const env = {
      PATH: [npm, process.env.PATH ?? ''].join(path.delimiter),
      ...{ RUNNER_TEMP: temp, KIT_E2E_FROM: path.join(temp, 'previous.tgz'), TARBALL },
      INTEGRITY: integrity(path.join(temp, 'release', TARBALL)),
      ...changes,
    };
    return runStep(stepScript('release.yml', 'Update to the release tarball'), { cwd: temp, env });
  };

  it('runs the upgrade test with the two tarballs', () => {
    const { status, stdout } = update({});
    expect(status).toBe(0);
    expect(stdout).toContain('npm run e2e -- test/e2e/upgrade.e2e.ts\n');
    expect(stdout).toMatch(/\/previous\.tgz \S+\/release\/kit-1\.0\.0\.tgz\n$/);
  });

  it.each([
    ['there is no old version', { KIT_E2E_FROM: '' }, 'No tarball'],
    ['the release tarball is missing', { TARBALL: 'gone.tgz', INTEGRITY: 'sha512-' }, 'No tarball'],
    ['the release tarball changed on the way', { INTEGRITY: 'sha512-other' }, 'Tarball changed'],
    ['the name leaves its folder', { TARBALL: '../previous.tgz' }, 'Unexpected release outputs'],
  ])('fails before any test when %s', (_name, changes, title) => {
    const { status, stdout } = update(changes);
    expect(status).toBe(1);
    expect(stdout).toContain(`::error title=${title}::`);
    expect(stdout).not.toContain('npm run');
  });
});

describe('the update test on every platform', () => {
  it.skipIf(process.platform === 'win32')(
    'starts from the version on npm, also when main still has it',
    () => {
      const cwd = tempDir();
      writeFiles(cwd, { 'package.json': '{ "version": "1.0.0" }\n' });
      const real = JSON.stringify(process.execPath);
      const node = fakeBin(
        'node',
        `#!/bin/sh\nif [ "$1" = -p ]; then exec ${real} "$@"; fi\necho "node $*"\n`,
      );
      const PATH = [node, process.env.PATH ?? ''].join(path.delimiter);
      const env = { PATH, RUNNER_TEMP: 'temp', FROM: 'latest' };
      const { stdout } = runStep(stepScript('platforms.yml', 'Fetch the version people have'), { cwd, env });
      expect(stdout).toBe(
        'node scripts/previous-release.mjs 1.0.0 temp/previous --unreleased --from latest\n',
      );
    },
  );

  it('takes the version the calling workflow names, and latest without one', () => {
    const platforms = readWorkflow('platforms.yml');
    expect(platforms).toMatch(/\n {6}update-from:\n {8}description: .+\n {8}default: latest\n/);
    expect(platforms).toContain('\n          FROM: ${{ inputs.update-from }}\n');
  });

  it('has its old tarball checked in the step before it', () => {
    const e2e = readWorkflow('platforms.yml').split('\n  e2e:\n')[1] ?? '';
    const steps = e2e.split(/^ {6}- /m);
    const test = steps.findIndex((step) => step.includes('run: npm run e2e\n'));
    const from = 'KIT_E2E_FROM: ${{ steps.previous.outputs.tarball }}\n';
    expect(steps[test]).toContain(from);
    expect(steps[test - 1]).toContain(from);
    expect(steps[test - 1]).toMatch(/^name: Require the tarball of the previous release\n {8}shell: bash\n/);
  });

  it.skipIf(process.platform === 'win32')('fails when that tarball is missing', () => {
    const cwd = tempDir();
    writeFiles(cwd, { 'old kit.tgz': 'old' });
    const check = (tarball: string): RunResult =>
      runStep(stepScript('platforms.yml', 'Require the tarball'), { cwd, env: { KIT_E2E_FROM: tarball } });
    expect(check(path.join(cwd, 'old kit.tgz')).status).toBe(0);
    for (const missing of ['', path.join(cwd, 'gone.tgz')]) {
      const { status, stdout } = check(missing);
      expect(status).toBe(1);
      expect(stdout).toContain('::error title=No tarball::');
    }
  });
});

describe('the source map', () => {
  it('is attached only if its sha256 is the one the clean build recorded', () => {
    const release = readWorkflow('release.yml');
    expect(release).toContain('source-map-sha256: ${{ steps.source-map.outputs.sha256 }}\n');
    expect(release).toContain('MAP_SHA256: ${{ needs.rebuild.outputs.source-map-sha256 }}\n');
    const script = stepScript('release.yml', 'Create the GitHub Release');
    expect(script.indexOf('!= "$MAP_SHA256"')).toBeGreaterThan(-1);
    expect(script.indexOf('gh release create')).toBeGreaterThan(script.indexOf('!= "$MAP_SHA256"'));
  });

  it.skipIf(process.platform === 'win32')('stops the release when it changed on the way', () => {
    const temp = tempDir();
    writeFiles(temp, { 'source-map/app.mjs.map': '{}\n' });
    const gh = fakeBin('gh', '#!/bin/sh\necho "gh $*"\n');
    const attach = (sha256: string): RunResult =>
      runStep(stepScript('release.yml', 'Create the GitHub Release'), {
        cwd: temp,
        env: {
          PATH: [gh, process.env.PATH ?? ''].join(path.delimiter),
          ...{ RUNNER_TEMP: temp, GITHUB_REPOSITORY: 'o/r', PRERELEASE: 'true', MAP_SHA256: sha256 },
        },
      });
    const right = attach(createHash('sha256').update('{}\n').digest('hex'));
    expect(right.stdout).toContain('gh release create v1.0.0');
    const wrong = attach('');
    expect(wrong.status).toBe(1);
    expect(wrong.stdout).not.toContain('gh release create');
  });
});
