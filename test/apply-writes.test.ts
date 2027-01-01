import * as fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyWrites } from '../src/cli/apply.js';
import { madeHere } from '../src/cli/backup-prune.js';
import { readBackupBlob, runId } from '../src/cli/backup.js';
import { compressed } from '../src/cli/blob-store.js';
import { ApplyError, PathSafetyError } from '../src/core/errors.js';
import { exactHash } from '../src/core/hash.js';
import { MEMORY_FILE_BYTES } from '../src/core/memory-frontmatter.js';
import { canSymlink, realTemp } from './helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, renameSync: vi.fn(actual.renameSync) };
});

const realRename = vi.mocked(fs.renameSync).getMockImplementation() ?? fs.renameSync;
const POSIX = process.platform !== 'win32';
const STATE = TEST_BRAND.stateDir;
const BACKUPS = `${STATE}/local/backup`;
const MEMORY: Readonly<Record<string, string>> = {
  'AGENTS.md': '# Agents\r\n\r\nBe kind.\r\n',
  'CLAUDE.md': '# Claude\n',
  'CLAUDE.local.md': 'Mine.\n',
  '.claude/rules/api.md': 'Use REST.\n',
  'docs/style.md': 'Short words.\n',
};
// Text no lock could parse as, and a blob no lock references: an apply that read or pruned either would show it.
const KIT_STATE = { [`${STATE}/lock.json`]: 'not a lock\n', [`${STATE}/base/${'a'.repeat(64)}`]: 'a blob\n' };

afterEach(() => {
  vi.mocked(fs.renameSync).mockImplementation(realRename);
});

function read(dir: string, file: string): string {
  return fs.readFileSync(path.join(dir, file), 'utf8');
}

function contents(dir: string, files: readonly string[]): Record<string, string> {
  return Object.fromEntries(files.map((file) => [file, read(dir, file)]));
}

function hashes(files: Readonly<Record<string, string>>): Map<string, string> {
  return new Map(Object.entries(files).map(([file, text]) => [file, exactHash(text)]));
}

function rewritten(files: readonly string[]): Map<string, string> {
  return new Map(files.map((file) => [file, `New ${file}\r\n`]));
}

function runs(dir: string): string[] {
  const folder = path.join(dir, BACKUPS);
  return fs.existsSync(folder) ? fs.readdirSync(folder) : [];
}

describe('applyWrites, an apply without a lock (ADR-0019)', () => {
  it('writes five files in one backup run that holds their old bytes, and leaves the lock and base alone', () => {
    const dir = realTemp({ ...MEMORY, ...KIT_STATE });
    const files = Object.keys(MEMORY);
    const result = applyWrites(dir, rewritten(files), hashes(MEMORY), TEST_BRAND);
    expect(result).toMatchObject({ changed: true, warnings: [] });
    expect(contents(dir, files)).toEqual(Object.fromEntries(rewritten(files)));
    expect(contents(dir, Object.keys(KIT_STATE))).toEqual(KIT_STATE);
    expect(runs(dir).map((run) => `${BACKUPS}/${run}`)).toEqual([result.backup]);
    for (const text of Object.values(MEMORY)) {
      const blob = fs.readFileSync(path.join(dir, result.backup ?? '', exactHash(text)));
      expect(gunzipSync(blob).toString()).toBe(text);
    }
  });

  it('works in a project never set up, where it adds only the ignored local folder', () => {
    const dir = realTemp(MEMORY);
    applyWrites(dir, rewritten(['AGENTS.md']), hashes(MEMORY), TEST_BRAND);
    expect(fs.readdirSync(path.join(dir, STATE))).toEqual(['local']);
    expect(read(dir, `${STATE}/local/.gitignore`)).toBe('*\n');
  });

  it.runIf(POSIX)('keeps the mode of each file', () => {
    const dir = realTemp(MEMORY);
    fs.chmodSync(path.join(dir, 'CLAUDE.local.md'), 0o600);
    applyWrites(dir, rewritten(['CLAUDE.local.md']), hashes(MEMORY), TEST_BRAND);
    expect(fs.statSync(path.join(dir, 'CLAUDE.local.md')).mode & 0o777).toBe(0o600);
  });

  it('puts every file back when a write fails, the lock and base untouched', () => {
    const dir = realTemp({ ...MEMORY, ...KIT_STATE });
    vi.mocked(fs.renameSync).mockImplementation((from, to) => {
      if (path.basename(String(to)) === 'style.md') {
        throw Object.assign(new Error('injected failure'), { code: 'EIO' });
      }
      realRename(from, to);
    });
    const run = (): unknown => applyWrites(dir, rewritten(Object.keys(MEMORY)), hashes(MEMORY), TEST_BRAND);
    expect(run).toThrow(/injected failure/);
    const kept = { ...MEMORY, ...KIT_STATE };
    expect(contents(dir, Object.keys(kept))).toEqual(kept);
  });

  it('does nothing without a write', () => {
    const dir = realTemp(MEMORY);
    expect(applyWrites(dir, new Map(), new Map(), TEST_BRAND)).toEqual({ changed: false, warnings: [] });
    expect(fs.existsSync(path.join(dir, STATE))).toBe(false);
  });

  it('keeps the last 3 backup runs', () => {
    const dir = realTemp(MEMORY);
    let text = MEMORY['CLAUDE.md'] ?? '';
    const made = [1, 2, 3, 4].map((round) => {
      const next = `Round ${String(round)}\n`;
      const expected = new Map([['CLAUDE.md', exactHash(text)]]);
      text = next;
      return applyWrites(dir, new Map([['CLAUDE.md', next]]), expected, TEST_BRAND).backup;
    });
    expect(runs(dir)).toHaveLength(3);
    expect(runs(dir).map((run) => `${BACKUPS}/${run}`)).toContain(made[3]);
  });
});

describe('what applyWrites refuses, with nothing written at all', () => {
  function refused(dir: string, writes: Map<string, string>, expected: Map<string, string>): void {
    expect(() => applyWrites(dir, writes, expected, TEST_BRAND)).toThrow(ApplyError);
    expect(runs(dir)).toEqual([]);
  }

  it('one file that changed since its hash was taken, a line ending included', () => {
    const dir = realTemp(MEMORY);
    const now = { ...MEMORY, 'AGENTS.md': '# Agents\n\nBe kind.\n' };
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), now['AGENTS.md']);
    refused(dir, rewritten(['CLAUDE.md', 'AGENTS.md']), hashes(MEMORY));
    expect(contents(dir, Object.keys(now))).toEqual(now);
  });

  it('a file that has no expected hash', () => {
    const dir = realTemp(MEMORY);
    refused(dir, rewritten(['CLAUDE.md']), new Map());
    const run = (): unknown => applyWrites(dir, rewritten(['CLAUDE.md']), new Map(), TEST_BRAND);
    expect(run).toThrow('came without the hash');
    expect(read(dir, 'CLAUDE.md')).toBe(MEMORY['CLAUDE.md']);
  });

  it('a file that is not there, with or without an expected hash', () => {
    const dir = realTemp(MEMORY);
    refused(dir, rewritten(['new.md']), new Map());
    refused(dir, rewritten(['new.md']), new Map([['new.md', exactHash('')]]));
    expect(fs.existsSync(path.join(dir, 'new.md'))).toBe(false);
  });

  it('a path in .git or outside the project, without a word about the lock', () => {
    const dir = realTemp({ ...MEMORY, '.git/config': 'mine\n' });
    for (const file of ['.git/config', '../x.md']) {
      const run = (): unknown =>
        applyWrites(dir, rewritten([file]), new Map([[file, exactHash('mine\n')]]), TEST_BRAND);
      expect(run).toThrow(PathSafetyError);
      expect(run).not.toThrow(/lock/);
    }
    expect(read(dir, '.git/config')).toBe('mine\n');
  });

  it.runIf(canSymlink()).each([STATE, `${STATE}/local`, BACKUPS])(
    'a project whose %s is a link, which could put a backup where git sees it',
    (folder) => {
      const dir = realTemp({ ...MEMORY, 'public/readme.md': 'x\n' });
      fs.mkdirSync(path.dirname(path.join(dir, folder)), { recursive: true });
      fs.symlinkSync(path.join(dir, 'public'), path.join(dir, folder), 'dir');
      const run = (): unknown => applyWrites(dir, rewritten(['CLAUDE.md']), hashes(MEMORY), TEST_BRAND);
      expect(run).toThrow(PathSafetyError);
      expect(fs.readdirSync(path.join(dir, 'public'))).toEqual(['readme.md']);
      expect(read(dir, 'CLAUDE.md')).toBe(MEMORY['CLAUDE.md']);
    },
  );

  it.runIf(canSymlink())('a link, whose target it leaves alone', () => {
    const dir = realTemp(MEMORY);
    fs.symlinkSync('CLAUDE.md', path.join(dir, 'linked.md'));
    const expected = new Map([['linked.md', exactHash(MEMORY['CLAUDE.md'] ?? '')]]);
    expect(() => applyWrites(dir, rewritten(['linked.md']), expected, TEST_BRAND)).toThrow(PathSafetyError);
    expect(read(dir, 'CLAUDE.md')).toBe(MEMORY['CLAUDE.md']);
    expect(runs(dir)).toEqual([]);
  });
});

describe('readBackupBlob', () => {
  const RUN = `${BACKUPS}/20261229T120000000Z-00000000`;

  function backupWith(name: string, bytes: Buffer): string {
    const dir = realTemp();
    fs.mkdirSync(path.join(dir, RUN), { recursive: true });
    fs.writeFileSync(path.join(dir, RUN, name), bytes);
    return dir;
  }

  it('returns the exact bytes an apply backed up, CRLF included', () => {
    const dir = realTemp(MEMORY);
    const { backup } = applyWrites(dir, rewritten(['AGENTS.md']), hashes(MEMORY), TEST_BRAND);
    const old = MEMORY['AGENTS.md'] ?? '';
    expect(readBackupBlob(dir, backup ?? '', exactHash(old)).toString()).toBe(old);
  });

  it('reads 4 MiB and refuses one byte more', () => {
    const most = Buffer.alloc(MEMORY_FILE_BYTES, 'a');
    const over = Buffer.alloc(MEMORY_FILE_BYTES + 1, 'a');
    const fits = backupWith(exactHash(most), compressed(most));
    expect(readBackupBlob(fits, RUN, exactHash(most)).equals(most)).toBe(true);
    const large = backupWith(exactHash(over), compressed(over));
    expect(() => readBackupBlob(large, RUN, exactHash(over))).toThrow('it holds more than 4 MiB');
  });

  it('refuses a blob that does not hash to its name, is not gzip or is missing', () => {
    const name = exactHash('old\n');
    expect(() => readBackupBlob(backupWith(name, compressed('other\n')), RUN, name)).toThrow(/hash to its/);
    expect(() => readBackupBlob(backupWith(name, Buffer.from('old\n')), RUN, name)).toThrow('not valid gzip');
    expect(() => readBackupBlob(backupWith('x', Buffer.from('')), RUN, name)).toThrow('it is gone');
  });

  it('refuses a file too large to be a blob, though it holds little', () => {
    const name = exactHash('old\n');
    const padding = Buffer.alloc(MEMORY_FILE_BYTES + 100_000, compressed(''));
    const whole = padding.subarray(0, padding.length - (padding.length % compressed('').length));
    const dir = backupWith(name, Buffer.concat([whole, compressed('old\n')]));
    expect(() => readBackupBlob(dir, RUN, name)).toThrow(/not a regular file of at most/);
  });

  it('refuses a name that leaves the backup folder', () => {
    const dir = backupWith('x', Buffer.from(''));
    expect(() => readBackupBlob(dir, RUN, '../../../../x')).toThrow(PathSafetyError);
  });
});

describe('madeHere, for a file named by its run ID', () => {
  function stamped(mode: number, ageMs = 0): { file: string; id: string } {
    const id = runId();
    const file = path.join(realTemp({ [`${id}.json`]: '{}\n' }), `${id}.json`);
    fs.chmodSync(file, mode);
    const written = new Date(Date.now() + ageMs);
    fs.utimesSync(file, written, written);
    return { file, id };
  }

  it('takes a private file written when its ID says', () => {
    const { file, id } = stamped(0o600);
    expect(madeHere(file, id)).toBe(true);
  });

  it('refuses one written at another time, one whose name is no run ID and one that is not there', () => {
    const { file, id } = stamped(0o600, 120_000);
    expect(madeHere(file, id)).toBe(false);
    expect(madeHere(stamped(0o600).file, 'draft')).toBe(false);
    expect(madeHere(`${file}.gone`, id)).toBe(false);
  });

  it('refuses a folder, whatever its mode and time', () => {
    const id = runId();
    const folder = path.join(realTemp(), id);
    fs.mkdirSync(folder);
    fs.chmodSync(folder, 0o600);
    expect(madeHere(folder, id)).toBe(false);
  });

  it.runIf(POSIX)('refuses one that others may read, as git checks files out', () => {
    const { file, id } = stamped(0o644);
    expect(madeHere(file, id)).toBe(false);
  });
});
