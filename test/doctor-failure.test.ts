import { chmodSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { failure } from '../src/cli/doctor-failure.js';
import { BRAND } from '../src/core/brand.js';
import { contentHash } from '../src/core/hash.js';
import { reportSchema } from '../src/core/report-schema.js';
import { canSymlink, realTemp, writeFiles } from './helpers.js';
import {
  calmPrograms,
  editLock,
  installed,
  installRows,
  LOCK,
  onlyFinding,
  SETTINGS,
  WHY,
} from './doctor-install-helpers.js';
import { runDoctor, runUpdate } from './init-helpers.js';
import { timeLimit } from './time-limit.js';
import { edit } from './update-helpers.js';

const BASE = `${BRAND.stateDir}/base`;
// chmod takes no read permission away on Windows, nor from root.
const CAN_CLOSE = process.platform !== 'win32' && process.getuid?.() !== 0;

/** The errors and warnings of `doctor --json` while no one may read a path of the project. */
async function whileClosed(dir: string, file: string): Promise<string[]> {
  const closed = path.join(dir, file);
  chmodSync(closed, 0);
  try {
    const ran = await runDoctor(dir, ['--json'], { brand: BRAND, programs: calmPrograms() });
    expect([ran.code, ran.stderr]).toEqual([1, '']);
    const report = reportSchema.parse(JSON.parse(ran.stdout));
    if (report.command !== 'doctor') throw new Error('expected a doctor report');
    return report.findings.map(({ id, file: at }) => `${id} ${at ?? '-'}`);
  } finally {
    chmodSync(closed, 0o755);
  }
}

describe.runIf(CAN_CLOSE)('a path no one may read (#42)', () => {
  it.each(['.claude', BASE, BRAND.stateDir])('is a finding when it is the folder %s', async (folder) => {
    const dir = await installed();
    edit(dir, 'CLAUDE.md', (text) => `${text}\n@docs/gone.md\n`);
    const found = await whileClosed(dir, folder);
    expect(found.some((row) => row.startsWith('INS-03 '))).toBe(true);
    expect(found).toContain('MEM-01 CLAUDE.md');
  });

  it('is a finding when it is one base copy', async () => {
    const dir = await installed();
    const [first = ''] = readdirSync(path.join(dir, BASE));
    expect(await whileClosed(dir, `${BASE}/${first}`)).toContain(`INS-03 ${BASE}/${first}`);
  });

  it('is a finding when it is a sidecar that waits', async () => {
    const dir = await installed();
    const text = '---\nname: why\ndescription: Next.\n---\n\nNext.\n';
    editLock(dir, (lock) => {
      const entry = { ...lock.files[WHY], pending: contentHash(text) };
      return { ...lock, files: { ...lock.files, [WHY]: entry } };
    });
    edit(dir, WHY, (own) => `${own}\nMine.\n`);
    const sidecar = `${WHY}${BRAND.sidecarSuffix}`;
    writeFiles(dir, { [sidecar]: text });
    chmodSync(path.join(dir, sidecar), 0);
    const rows = installRows(dir);
    chmodSync(path.join(dir, sidecar), 0o644);
    expect(rows).toEqual([`INS-03 error ${sidecar}:-`]);
  });
});

describe('INS-03 for an error (#42)', () => {
  it('says of broken JSON only what to do, since doctor never writes', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => `{ nope${text.slice(1)}`);
    const { fix } = onlyFinding(dir, 'INS-03');
    expect(fix).toBe('fix the JSON at that spot and run again.');
  });

  it.each(['\n', '\r\n'])(
    'names the git conflict that repeats a kit block, with line ends %j',
    async (end) => {
      const dir = await installed();
      edit(dir, 'AGENTS.md', (text) =>
        `<<<<<<< HEAD\n${text}=======\n${text}>>>>>>> other\n`.replaceAll('\n', end),
      );
      const found = onlyFinding(dir, 'INS-03');
      expect(found.problem).toContain('repeats block');
      expect(found.fix).toMatch(/^resolve the git conflict that starts on line 1, /);
      expect(found.fix).not.toContain('marker');
    },
  );

  it('names the marker line where a kit block is repeated outside a conflict', async () => {
    const dir = await installed();
    edit(dir, 'AGENTS.md', (text) => `<<<<<<< HEAD\na\n=======\nb\n>>>>>>> other\n${text}${text}`);
    expect(onlyFinding(dir, 'INS-03').fix).toMatch(/^fix or remove that marker line/);
  });

  it('refuses to plan with a settings file far larger than any real one', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => text + ' '.repeat(1_048_577));
    const start = performance.now();
    const found = onlyFinding(dir, 'INS-03');
    expect(performance.now() - start).toBeLessThan(timeLimit(1_500));
    expect(found).toMatchObject({ severity: 'error', file: SETTINGS });
    expect(found.problem).toContain('over 1 MiB');
  });

  it('names the lock for a system error about no path of the project, and throws a defect', () => {
    const root = realTemp();
    const error = Object.assign(new Error('EMFILE'), { code: 'EMFILE', syscall: 'open', path: '/etc/x' });
    expect(failure(error, root, LOCK)).toMatchObject({ file: LOCK, severity: 'error' });
    expect(failure(error, root, LOCK).problem).toContain('EMFILE');
    expect(() => failure(new TypeError('x is undefined'), root, LOCK)).toThrow(TypeError);
  });

  it.runIf(canSymlink())(
    'gives the plain path, and speaks of reading, for one that leaves the project',
    async () => {
      const dir = await installed();
      symlinkSync(realTemp(), path.join(dir, 'out'));
      editLock(dir, (lock) => ({
        ...lock,
        files: { ...lock.files, 'out/x.md': { module: 'base', strategy: 'owned', base: contentHash('x') } },
      }));
      const found = onlyFinding(dir, 'INS-03');
      expect(found).toMatchObject({ file: 'out/x.md', severity: 'error' });
      expect(found.problem).toMatch(/^this path resolves through a symlink/);
      expect(JSON.stringify(found)).not.toMatch(/write or delete|for the plan|wrote nothing/);
    },
  );

  it('cuts a version that the lock gives', async () => {
    const dir = await installed();
    editLock(dir, (lock) => ({
      ...lock,
      kit: { name: BRAND.npmName, version: `0.1.0-${'a'.repeat(5_000)}` },
    }));
    const { stdout } = await runDoctor(dir, ['--json'], { brand: BRAND, programs: calmPrograms() });
    expect(stdout).toContain('"INS-04"');
    expect(stdout).not.toContain('a'.repeat(300));
  });
});

describe('INS-07: the fix', () => {
  it('brings back a corrupt or missing copy that git does not have', async () => {
    const dir = await installed();
    const [first = '', second = ''] = readdirSync(path.join(dir, BASE));
    writeFiles(dir, { [`${BASE}/${first}`]: 'not gzip' });
    expect(onlyFinding(dir, 'INS-07').fix).toMatch(/^restore it from git, or delete it and run npx /);
    for (const name of [first, second]) rmSync(path.join(dir, BASE, name));
    expect(onlyFinding(dir, 'INS-07').fix).toMatch(/^restore it from git, or run npx /);
    expect((await runUpdate(dir, ['--yes'], { brand: BRAND })).code).toBe(0);
    expect(installRows(dir)).toEqual([]);
    expect(readdirSync(path.join(dir, BASE))).toEqual(expect.arrayContaining([first, second]));
  });
});
