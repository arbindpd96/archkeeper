import { appendFileSync, existsSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { findingReport, reportedFindings } from '../src/cli/doctor-report.js';
import { readKit } from '../src/cli/kit.js';
import { readPackageInfo } from '../src/cli/main.js';
import { BRAND } from '../src/core/brand.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { IMPORT_GRAMMAR_VERSION } from '../src/core/memory-imports.js';
import {
  calmPrograms,
  CONFIG,
  GUARD,
  installAt,
  installed,
  LOCK,
  reportOf,
  serious,
  treeOf,
  WHY,
} from './doctor-install-helpers.js';
import { findingsAt } from './doctor-projects.js';
import {
  canSymlink,
  fixtureCopy,
  git,
  realTemp,
  REPO_ROOT,
  runCliProcess,
  withEnv,
  writeFiles,
} from './helpers.js';
import { doneCode, existingClaudeSetup, type InitRan, runDoctor, runInit } from './init-helpers.js';
import { SECRET_SAMPLES } from './secret-samples.js';
import { edit } from './update-helpers.js';

const CONFLICT = '<<<<<<< HEAD\nOurs.\n=======\nTheirs.\n>>>>>>> branch\n';

function doctor(dir: string, ...args: string[]): Promise<InitRan> {
  return runDoctor(dir, args, { brand: BRAND, programs: calmPrograms() });
}

describe('doctor on a fresh init (#42)', () => {
  it.each(['small', 'medium', 'full'])('gives no error and no warning with preset %s', async (preset) => {
    for (const name of ['ts-app', 'py-app', 'mixed']) {
      const { dir } = fixtureCopy(name);
      await runInit(dir, ['--yes', '--preset', preset], { brand: BRAND });
      const ran = await doctor(dir, '--json', '--strict');
      expect(serious(reportOf(ran.stdout)), name).toEqual([]);
      expect(ran.code, name).toBe(0);
    }
  });

  it.each(['small', 'medium', 'full'])(
    'warns only of the sidecar init left beside a skill the user had, with preset %s',
    async (preset) => {
      const dir = existingClaudeSetup();
      await runInit(dir, ['--yes', '--preset', preset], { brand: BRAND });
      const report = reportOf((await doctor(dir, '--json')).stdout);
      const waits = doneCode('existing-claude-setup', preset) === 2;
      expect(serious(report)).toEqual(waits ? [`INS-06 warn ${WHY}${BRAND.sidecarSuffix}:-`] : []);
    },
  );
});

describe('what doctor prints', () => {
  it('gives each finding its place, why and one fix, the most serious first, then the counts', async () => {
    const dir = await installed();
    appendFileSync(path.join(dir, 'CLAUDE.md'), '\n@docs/gone.md\n');
    writeFiles(dir, { 'CLAUDE.local.md': 'See `docs/none.md`.\n' });
    const { code, stdout, stderr } = await doctor(dir);
    expect([code, stderr]).toEqual([1, '']);
    expect(stdout).toContain(`${BRAND.displayName} doctor in ${dir}\n`);
    expect(stdout).toContain(`Claude Code ${IMPORT_GRAMMAR_VERSION}`);
    expect(stdout).toMatch(/\nErrors:\nCLAUDE\.md:\d+: .+ \(MEM-01\)\nWhy: .+\nTry: .+\n\nWarnings:\n/);
    expect(stdout).toMatch(/\nCLAUDE\.local\.md:1: .+ \(MEM-14\) \(local\)\nWhy: .+\nTry: .+\n\nNotes:\n/);
    expect(stdout).toMatch(
      /\nFound 1 error, 1 warning, 1 note\. Memory files score 80 of 100; fix CLAUDE\.md:\d+ first for 100\. Problems that come from files only you have do not count\.\n$/,
    );
  });

  it('prints one valid report and nothing else with --json', async () => {
    const dir = await installed();
    const { code, stdout, stderr } = await doctor(dir, '--json');
    expect([code, stderr]).toEqual([0, '']);
    expect(reportOf(stdout)).toMatchObject({
      root: dir,
      strict: false,
      kit: { lock: '1.0.0', running: '1.0.0' },
      grammar: IMPORT_GRAMMAR_VERSION,
      exitCode: 0,
    });
  });

  it('asks nothing on a terminal', async () => {
    const setup = { brand: BRAND, programs: calmPrograms(), interactive: true };
    expect((await runDoctor(await installed(), [], setup)).asked).toEqual([]);
  });

  it('hides a file name that looks like a secret', async () => {
    const dir = await installed();
    const [, secret] = SECRET_SAMPLES.find(([kind]) => kind === 'AWS access key') ?? ['', 'none'];
    writeFiles(dir, { [`.claude/rules/${secret}.md`]: CONFLICT });
    const [text, json] = [await doctor(dir), await doctor(dir, '--json')];
    expect(text.stdout).toContain('(MEM-18)');
    expect(text.stdout + json.stdout).not.toContain(secret);
  });

  it.runIf(process.platform !== 'win32')('escapes a hostile file name', async () => {
    const dir = await installed();
    const name = '\u001b[2J\u202egnp\n.md';
    writeFiles(dir, { [`.claude/rules/${name}`]: CONFLICT });
    const [text, json] = [await doctor(dir), await doctor(dir, '--json')];
    const escaped = String.raw`.claude/rules/\u001b[2J\u202egnp\u000a.md`;
    expect(text.stdout).toContain(`\n${escaped}:1: `);
    for (const raw of ['\u001b', '\u202e']) expect(text.stdout).not.toContain(raw);
    const [found] = reportOf(json.stdout).findings;
    expect(found).toMatchObject({ id: 'MEM-18', file: escaped, line: 1 });
  });

  it.runIf(process.platform !== 'win32')('escapes the name of the project folder', async () => {
    const dir = path.join(realTemp(), 'a\u001b[2Jb');
    renameSync(await installed(), dir);
    expect((await doctor(dir)).stdout).toContain(String.raw`a\u001b[2Jb`);
    expect((await doctor(dir)).stdout).not.toContain('\u001b');
  });

  it('gives the size of the memory files one line, and all three once a file is too long', () => {
    const place = { file: 'CLAUDE.md', line: null, local: false };
    const words = { problem: 'about 9 tokens.', why: 'it costs.', fix: 'nothing.' };
    const size: DoctorFinding = { id: 'MEM-13', severity: 'info', ...place, ...words };
    const long: DoctorFinding = { ...size, id: 'MEM-12', severity: 'warn' };
    const report = (...findings: DoctorFinding[]): string[] =>
      findingReport(findings, { paint: (_style, text) => text, fold: (text) => text }, 'Score.');
    const line = 'CLAUDE.md: about 9 tokens. (MEM-13)';
    expect(report(size).slice(0, -1)).toEqual(['Notes:', line, '']);
    expect(report(long, size).slice(-5, -1)).toEqual([line, 'Why: it costs.', 'Try: nothing.', '']);
  });

  it('escapes every line of a finding, whatever a check put in it', () => {
    const words = { problem: 'a\u001bb', why: 'c\nd', fix: 'e\u202ef' };
    const finding = {
      id: 'MEM-00',
      severity: 'info',
      file: null,
      line: null,
      local: false,
      ...words,
    } as const;
    expect(
      findingReport([finding], { paint: (_style, text) => text, fold: (text) => text }, 'Score.'),
    ).toEqual([
      'Notes:',
      String.raw`a\u001bb (MEM-00)`,
      String.raw`Why: c\u000ad`,
      String.raw`Try: e\u202ef`,
      '',
      'Found 0 errors, 0 warnings, 1 note. Score.',
    ]);
  });
});

describe('the number of findings', () => {
  const finding = (severity: DoctorFinding['severity'], id = 'MEM-14'): DoctorFinding => ({
    ...{ id, severity, file: 'a.md', line: 1, local: false },
    ...{ problem: 'p', why: 'w', fix: 'f' },
  });

  it('is capped for each check and severity, with the number of the rest, so no warning hides an error', () => {
    const many = [...Array<null>(40_000)].map(() => finding('warn'));
    const found = reportedFindings([...many, finding('error'), finding('warn', 'MEM-16')]);
    expect(found.map(({ severity }) => severity).slice(0, 2)).toEqual(['error', 'warn']);
    expect(found).toHaveLength(103);
    expect(found.at(-1)).toMatchObject({ id: 'MEM-14', severity: 'warn', file: null });
    expect(found.at(-1)?.problem).toContain('found 39900 more');
    expect(reportedFindings(many.slice(0, 100))).toHaveLength(100);
  });
});

describe('the exit code', () => {
  async function codes(dir: string): Promise<number[]> {
    const plain = await doctor(dir);
    const strict = await doctor(dir, '--strict', '--json');
    expect(reportOf(strict.stdout)).toMatchObject({ strict: true, exitCode: strict.code });
    return [plain.code, strict.code];
  }

  it('is 1 on a warning only with --strict, and on an error always', async () => {
    const dir = await installed();
    expect(await codes(dir)).toEqual([0, 0]);
    rmSync(path.join(dir, WHY));
    expect(await codes(dir)).toEqual([0, 1]);
    writeFiles(dir, { [GUARD]: '// weak\n' });
    expect(await codes(dir)).toEqual([1, 1]);
  });
});

describe('what the checks are given', () => {
  it('is the lock, so that a fix in a kit block the user edited fits it', async () => {
    const dir = await installed();
    edit(dir, 'AGENTS.md', (text) => text.replace('## Principles', '## Principles\n\n@./gone.md'));
    const { lock } = installAt(dir);
    const { findings } = reportOf((await doctor(dir, '--json')).stdout);
    const broken = findings.find(({ id }) => id === 'MEM-01');
    const fixes = [findingsAt(dir, lock), findingsAt(dir)].map((all) =>
      all.find(({ id }) => id === 'MEM-01'),
    );
    expect(broken?.fix).toBe(fixes[0]?.fix);
    expect(broken?.fix).not.toBe(fixes[1]?.fix);
  });

  it('is the home folder, whose memory files are never read', async () => {
    const home = realTemp({ 'CLAUDE.md': '@app/docs/deep.md\n' });
    const dir = path.join(home, 'app');
    renameSync(await installed(), dir);
    renameSync(path.join(dir, '.git'), path.join(home, '.git'));
    writeFiles(dir, { 'docs/deep.md': '@./gone.md\n' });
    const idsWith = async (folder: string): Promise<string[]> => {
      const setup = { brand: BRAND, programs: calmPrograms(), home: folder };
      return reportOf((await runDoctor(dir, ['--json'], setup)).stdout).findings.map(({ id }) => id);
    };
    expect(await idsWith(realTemp())).toContain('MEM-01');
    expect(await idsWith(home)).not.toContain('MEM-01');
  });
});

describe('a claude that is slow to answer', () => {
  it('takes no time from git, so a broken import stays an error', async () => {
    const dir = await installed();
    appendFileSync(path.join(dir, 'CLAUDE.md'), '\n@docs/gone.md\n');
    const now = Date.now.bind(Date);
    let waited = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + waited);
    const calm = calmPrograms();
    const version = (name: 'node' | 'claude'): ReturnType<typeof calm.version> => {
      waited += 5_000;
      return calm.version(name);
    };
    const ran = await runDoctor(dir, ['--json'], { brand: BRAND, programs: { ...calm, version } });
    clock.mockRestore();
    expect(waited).toBe(10_000);
    expect(serious(reportOf(ran.stdout))).toEqual([expect.stringMatching(/^MEM-01 error CLAUDE\.md:/)]);
    expect(ran.code).toBe(1);
  });
});

describe('a project without an install', () => {
  it('is refused while a folder of the kit is there, and init is named', async () => {
    for (const folder of [`${BRAND.stateDir}/base`, BRAND.hookDir]) {
      const dir = realTemp({ 'CLAUDE.md': '@gone.md\n', [`${folder}/a.txt`]: '' });
      const { code, stdout, stderr } = await doctor(dir, '--json');
      expect([code, stdout]).toEqual([1, '']);
      expect(stderr).toContain(`Error: ${CONFIG}: is missing`);
      expect(stderr).toContain(`Try: run npx ${BRAND.npmName} init`);
    }
  });

  it('is refused with the folder above that is set up, within the repository', async () => {
    const dir = await installed();
    writeFiles(dir, { 'packages/app/a.md': 'a\n' });
    const { code, stderr } = await doctor(path.join(dir, 'packages/app'));
    expect(code).toBe(1);
    expect(stderr).toContain(`Try: run doctor in ${path.join('..', '..')}, which is set up`);
    git(path.join(dir, 'packages'), 'init', '-q');
    const nested = await doctor(path.join(dir, 'packages/app'));
    expect([nested.code, nested.stderr]).toEqual([0, '']);
  });

  it('is checked while the config or the lock is there', async () => {
    const dir = await installed();
    renameSync(path.join(dir, LOCK), path.join(dir, 'lock.away'));
    const noLock = reportOf((await doctor(dir, '--json')).stdout);
    expect(noLock.kit.lock).toBeNull();
    expect(serious(noLock)).toContain(`INS-03 warn ${LOCK}:-`);
    renameSync(path.join(dir, CONFIG), path.join(dir, 'config.away'));
    renameSync(path.join(dir, 'lock.away'), path.join(dir, LOCK));
    const noConfig = reportOf((await doctor(dir, '--json')).stdout);
    expect(serious(noConfig)).toContain(`INS-03 error ${CONFIG}:-`);
  });

  it.runIf(canSymlink())('is not what state behind a link is taken for', async () => {
    const dir = await installed();
    const away = path.join(realTemp(), 'state');
    renameSync(path.join(dir, BRAND.stateDir), away);
    symlinkSync(away, path.join(dir, BRAND.stateDir));
    const { code, stdout, stderr } = await doctor(dir, '--json');
    expect([code, stderr]).toEqual([1, '']);
    expect(reportOf(stdout).findings[0]?.id).toBe('INS-03');
  });
});

describe('the bin, with the real hooks and stdin closed', () => {
  // PATH holds one empty folder, so neither `claude` nor git can start, while the hooks run with this Node.js.
  it('ends, and leaves the project as it was, its state folder included', async () => {
    const { dir, env } = fixtureCopy('ts-app');
    const catalog = readKit(REPO_ROOT);
    const { version } = readPackageInfo();
    await runInit(dir, ['--yes'], { brand: BRAND, catalog, version });
    const local = path.join(dir, BRAND.stateDir, 'local');
    rmSync(local, { recursive: true, force: true });
    const before = treeOf(dir);
    const { HOME: home = '' } = env;
    const quiet = withEnv({ HOME: home, USERPROFILE: home, PATH: realTemp() });
    const ran = runCliProcess(['doctor', '--json', '--cwd', dir], { env: quiet });
    expect([ran.status, ran.stderr]).toEqual([1, '']);
    expect(serious(reportOf(ran.stdout))).toEqual(['INS-01 error -:-']);
    expect(treeOf(dir)).toEqual(before);
    expect(existsSync(local)).toBe(false);
    edit(dir, GUARD, (text) => `${text}\n// changed\n`);
    const changed = runCliProcess(['doctor', '--json', '--cwd', dir], { env: quiet });
    expect(serious(reportOf(changed.stdout))).toEqual(['INS-01 error -:-', `INS-08 error ${GUARD}:-`]);
  });
});
