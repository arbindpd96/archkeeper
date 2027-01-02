import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../benchmarks/harness/cli.js';
import { withProject } from '../benchmarks/harness/project.js';
import { type FetchRelease, withPublishedKit } from '../benchmarks/harness/published.js';
import type { RunRecord } from '../benchmarks/harness/types.js';
import { scenario as smoke } from '../benchmarks/scenarios/smoke/scenario.js';
import { releaseWith, THIS_KIT } from './bench-release-helpers.js';

const NOTES_ITS_ARGUMENTS = [
  "import { writeFileSync } from 'node:fs';",
  'const args = process.argv.slice(2);',
  "writeFileSync(args.at(-1) + '/installed.txt', args.slice(0, -1).join(' '));",
].join('\n');

describe('a published version', () => {
  it('sets the project up with its own program, in the arm with the kit only', () => {
    withPublishedKit(
      '1.2.3',
      (kit) => {
        expect(kit.version).toBe('1.2.3');
        const installed = (dir: string): string => path.join(dir, 'installed.txt');
        const how = withProject(smoke, 'with', ({ dir }) => readFileSync(installed(dir), 'utf8'), kit);
        expect(how).toBe('init --yes --preset medium --cwd');
        expect(withProject(smoke, 'without', ({ dir }) => existsSync(installed(dir)), kit)).toBe(false);
      },
      releaseWith(NOTES_ITS_ARGUMENTS),
    );
  });

  it('is removed afterwards', () => {
    const { cli } = withPublishedKit('1.2.3', (kit) => kit, releaseWith(''));
    expect(existsSync(cli)).toBe(false);
  });

  it.each(['latest', '^0.3.2', '', '../0.3.2'])('has to be named exactly, not as "%s"', (version) => {
    const never = (): never => {
      throw new Error('must not be fetched');
    };
    expect(() => withPublishedKit(version, never, never)).toThrow('needs a version such as');
  });

  it('is refused when nothing was fetched', () => {
    expect(() =>
      withPublishedKit(
        '1.2.3',
        (kit) => kit,
        () => undefined,
      ),
    ).toThrow('Version 1.2.3 could not be fetched');
  });

  it('stands with its checksum in every line of its benchmark, and nothing stands there without one', () => {
    let checksum = '';
    const fetchRelease: FetchRelease = (version, folder) => {
      releaseWith(THIS_KIT)(version, folder);
      const tarball = readFileSync(path.join(folder, `kit-${version}.tgz`));
      checksum = `sha512-${createHash('sha512').update(tarball).digest('base64')}`;
    };
    const kitsIn = (args: readonly string[]) => {
      let stdout = '';
      let stderr = '';
      const io = {
        env: {},
        stdout: (text: string) => (stdout += text),
        stderr: (text: string) => (stderr += text),
      };
      expect(main(['--scenario', 'smoke', ...args], { ...io, fetchRelease })).toBe(0);
      const lines = stdout.trimEnd().split('\n');
      const kits = lines.map((line) => {
        const { kit, kitIntegrity } = JSON.parse(line) as RunRecord;
        return [kit, kitIntegrity];
      });
      return { kits, stderr };
    };
    const published = kitsIn(['--kit-version', '1.2.3']);
    expect(published.kits).toEqual([
      ['1.2.3', checksum],
      ['1.2.3', checksum],
    ]);
    expect(published.stderr).toContain(`The kit under test is version 1.2.3, ${checksum}.\n`);
    expect(kitsIn([]).kits).toEqual([
      [null, null],
      [null, null],
    ]);
  });
});
