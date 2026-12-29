import { appendFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { git, REPO_ROOT } from '../helpers.js';
import { reportOf, uninstallReportOf } from '../update-helpers.js';
import { type InstalledKit, logged, makeKitNext, type Packed, Runner } from './kit.js';
import { checkDoctor, checkHooks, checkOffline, errorsIn, Project } from './project.js';
import {
  applyUserEdits,
  AROUND,
  BLOCK_EDIT,
  blockIn,
  changesBetween,
  DELETED_SKILL,
  EDITED_SKILL,
  OWN_MEMORY,
  readSettings,
  readText,
  SETTINGS,
  SETTINGS_COMMENT,
  snapshot,
  TEMPLATE_MEMORY,
  USER_SETTINGS,
} from './user-edits.js';

const FIXTURES = ['ts-app', 'py-app', 'mixed'];
const PRESETS = ['small', 'medium', 'full'] as const;
type Preset = (typeof PRESETS)[number];

const SMALL_HOOKS = [
  'guard-bash',
  'guard-secrets',
  'memory-stop',
  'pre-compact',
  'proof-stop',
  'session-start',
];
const HOOKS: Readonly<Record<Preset, readonly string[]>> = {
  small: SMALL_HOOKS,
  medium: ['format-on-edit', ...SMALL_HOOKS],
  full: ['format-on-edit', ...SMALL_HOOKS, 'stop-check'],
};
// What the next kit retires: a hook in every preset, and a skill of a module that small leaves out.
const RETIRED_HOOK = 'pre-compact';
const RETIRED_SKILL = '.claude/skills/update-map/SKILL.md';
const NEXT_SKILL = '.claude/skills/kit-next/SKILL.md';
const NEXT_LINE = 'only the next kit has';

const hookFile = (name: string): string => `${BRAND.hookDir}/${name}.mjs`;
const LOCK = `${BRAND.stateDir}/lock.json`;
const isState = (file: string): boolean => file.startsWith(`${BRAND.stateDir}/`);

// What doctor finds at each step, by ID and file: always the size of the memory files (MEM-13), then each edit
// (INS-05) and that update has something to record (INS-04), then the conflict that waits (INS-06).
const EDITED = ['INS-05 AGENTS.md', `INS-05 ${EDITED_SKILL}`];
const FOUND = {
  afterInit: ['MEM-13 AGENTS.md'],
  afterEdits: ['MEM-13 AGENTS.md', ...EDITED, `INS-05 ${DELETED_SKILL}`, `INS-04 ${LOCK}`],
  afterUpdate: ['MEM-13 AGENTS.md', ...EDITED, `INS-06 ${EDITED_SKILL}`],
} as const;

const work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'kit e2e é ')));
const runner = new Runner(work);
let packed: Packed;
let v1: InstalledKit;
let next: InstalledKit;

beforeAll(async () => {
  packed = await runner.pack(REPO_ROOT);
  v1 = await runner.install(packed.tarball, 'kit v1');
  const source = path.join(work, 'kit next source');
  makeKitNext(v1, source);
  next = await runner.install((await runner.pack(source)).tarball, 'kit next');
});

afterAll(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
});

const outsideState = (files: Map<string, string>): Map<string, string> =>
  new Map([...files].filter(([file]) => !isState(file)));

/**
 * What the update merged: into the block the user edited elsewhere, cleanly, and into the skill both added a last line
 * to, as a conflict whose first side is the user's text to the byte.
 */
function checkMerged(before: Map<string, string>, after: Map<string, string>): void {
  const agents = after.get('AGENTS.md') ?? '';
  const heading = Buffer.from(BLOCK_EDIT.to).toString('latin1');
  expect(agents.split('\n')).toEqual(expect.arrayContaining(before.get('AGENTS.md')?.split('\n') ?? []));
  expect(agents).toContain(`\n${heading}\n`);
  const [yours, rest = ''] = (after.get(EDITED_SKILL) ?? '').split('||||||| base\n');
  expect(yours?.replace('<<<<<<< yours\n', '')).toBe(before.get(EDITED_SKILL));
  expect(rest).toMatch(/^=======\n[^<=>|]+\n>{7} \S+@\S+\n$/u);
}

/** Updates to the next kit: its changes arrive, and nothing the user wrote or deleted is lost. */
async function checkUpdate(project: Project, preset: Preset): Promise<void> {
  const { dir } = project;
  const before = outsideState(snapshot(dir));
  const updated = await project.kit(next, 'update', '--yes', '--json');
  expect(updated, updated.stderr).toMatchObject({ code: 2, stderr: '' });
  const report = reportOf(updated.stdout);
  expect(report.kit).toEqual({ from: v1.version, to: next.version });
  expect(report.exitCode).toBe(2);
  expect(report).toMatchObject({ sidecars: [], conflicts: [EDITED_SKILL] });
  // Every other file has the bytes it had: both memories and the user's own files.
  const after = outsideState(snapshot(dir));
  expect(changesBetween(before, after)).toEqual({
    added: [NEXT_SKILL],
    changed: [hookFile('guard-secrets'), SETTINGS, EDITED_SKILL, 'AGENTS.md', 'CLAUDE.md'],
    removed: [hookFile(RETIRED_HOOK), ...(preset === 'small' ? [] : [RETIRED_SKILL])],
  });
  checkMerged(before, after);
  for (const file of [hookFile('guard-secrets'), NEXT_SKILL, EDITED_SKILL, 'AGENTS.md', 'CLAUDE.md']) {
    expect(readText(dir, file), file).toContain(NEXT_LINE);
  }
  expect(before.has(DELETED_SKILL)).toBe(false);
  const claude = readText(dir, 'CLAUDE.md');
  expect(claude.startsWith(AROUND.above) && claude.endsWith(AROUND.below), claude).toBe(true);
  expect(readText(dir, SETTINGS)).toContain(SETTINGS_COMMENT);
  const settings = readSettings(dir) as { model: string; hooks: { Stop: unknown[] } };
  expect(settings.model).toBe(USER_SETTINGS.model);
  expect(settings.hooks.Stop).toContainEqual(USER_SETTINGS.hooks.Stop[0]);
}

/** A second update finds nothing to do and still says that the conflict waits. */
async function checkSecondUpdate(project: Project): Promise<void> {
  const before = snapshot(project.dir);
  const again = await project.kit(next, 'update', '--yes', '--json');
  expect(again.code, again.stderr).toBe(2);
  const kinds = reportOf(again.stdout).plan.flatMap((row) => row.ops.map((op) => op.kind));
  expect(new Set(kinds)).toEqual(new Set(['skip']));
  expect(changesBetween(before, snapshot(project.dir))).toEqual({ added: [], changed: [], removed: [] });
}

/** Uninstalls: the project is the example again, plus what the user wrote and nothing else. */
async function checkUninstall(project: Project, example: Map<string, string>): Promise<void> {
  const { dir } = project;
  const before = snapshot(dir);
  const block = blockIn(readText(dir, 'AGENTS.md'), 'agent-rules') ?? '';
  expect(block).toContain(BLOCK_EDIT.to);
  const removed = await project.kit(next, 'uninstall', '--yes', '--json');
  expect(removed, removed.stderr).toMatchObject({ code: 2, stderr: '' });
  const kept = uninstallReportOf(removed.stdout).kept.map(({ path: file, entry }) => [file, entry]);
  expect(kept).toEqual([
    [EDITED_SKILL, undefined],
    ['AGENTS.md', 'agent-rules'],
    [TEMPLATE_MEMORY, undefined],
  ]);
  const after = snapshot(dir);
  const written = [SETTINGS, EDITED_SKILL, 'AGENTS.md', 'CLAUDE.md', TEMPLATE_MEMORY, OWN_MEMORY];
  expect(changesBetween(example, outsideState(after))).toEqual({ added: written, changed: [], removed: [] });
  expect(
    [...after.keys()].filter((file) => isState(file) && !file.startsWith(`${BRAND.stateDir}/local/`)),
  ).toEqual([]);
  const status = git(dir, 'status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean);
  expect(status).toEqual(written.map((file) => `?? ${file}`));
  for (const file of [EDITED_SKILL, TEMPLATE_MEMORY, OWN_MEMORY]) {
    expect(after.get(file), file).toBe(before.get(file));
  }
  expect(readText(dir, 'CLAUDE.md')).toBe(`${AROUND.above}${AROUND.below.slice(1)}`);
  expect(readText(dir, 'AGENTS.md')).toBe(`${AROUND.above}${block}\n${AROUND.below}`);
  expect(readSettings(dir)).toEqual(USER_SETTINGS);
  expect(readText(dir, SETTINGS)).toContain(SETTINGS_COMMENT);
}

/** init with v1, the user's edits, update to the next kit twice, then uninstall, all without the network. */
async function lifecycle(project: Project, preset: Preset): Promise<void> {
  const example = snapshot(project.dir);
  const ran = await project.kit(v1, 'init', '--yes', '--preset', preset);
  expect(ran, ran.stderr).toMatchObject({ code: 0, stderr: '' });
  await checkHooks(project, HOOKS[preset]);
  expect(errorsIn(await checkDoctor(project, v1, FOUND.afterInit))).toEqual([]);
  applyUserEdits(project.dir);
  await checkDoctor(project, v1, FOUND.afterEdits);
  await checkUpdate(project, preset);
  await checkHooks(
    project,
    HOOKS[preset].filter((hook) => hook !== RETIRED_HOOK),
  );
  await checkDoctor(project, next, FOUND.afterUpdate);
  await checkSecondUpdate(project);
  await checkUninstall(project, example);
  checkOffline(project);
}

/** One line of the job summary: a measurement beside its budget. */
function budgetRow(what: string, value: number, budget: number, unit: string): string {
  const verdict = value <= budget ? 'within' : '**over**';
  return `| ${what} | ${String(value)} ${unit} | ${String(budget)} ${unit} | ${verdict} |`;
}

describe('the packed kit', () => {
  it('fits its tarball budget, and its warm init time goes to the job summary', async () => {
    const budgets = JSON.parse(readFileSync(path.join(REPO_ROOT, 'budgets.json'), 'utf8')) as {
      tarball: { maxBytes: number };
      warmInit: { maxMs: number };
    };
    const times: number[] = [];
    for (const name of ['cold', 'warm 1', 'warm 2', 'warm 3']) {
      const ran = await new Project(runner, name, 'ts-app', '').kit(v1, 'init', '--yes', '--preset', 'full');
      expect(ran.code, ran.stderr).toBe(0);
      times.push(ran.ms);
    }
    const warm = Math.round(Math.max(...times.slice(1)));
    const summary = [
      `### End-to-end test (${process.platform}, Node.js ${process.versions.node})\n`,
      '| Measured | Value | Budget | |',
      '| --- | --- | --- | --- |',
      budgetRow('Tarball', packed.bytes, budgets.tarball.maxBytes, 'bytes'),
      budgetRow('Warm init, slowest of 3', warm, budgets.warmInit.maxMs, 'ms'),
    ].join('\n');
    process.stdout.write(`${summary}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
    expect(packed.bytes).toBeLessThanOrEqual(budgets.tarball.maxBytes);
  });

  it('is watched by a stub that refuses and logs a connection, a lookup, a fetch and a datagram', async () => {
    const probe = path.join(work, 'probe.mjs');
    const attempts = [
      "connect(9, '127.0.0.1')",
      "lookup('localhost', () => {})",
      "fetch('http://localhost')",
    ];
    writeFileSync(
      probe,
      [
        "import { execFileSync } from 'node:child_process';",
        "import { createSocket } from 'node:dgram';",
        "import { lookup } from 'node:dns';",
        "import { connect } from 'node:net';",
        ...[...attempts, "createSocket('udp4').send('x', 9)"].map((call) => `try { ${call}; } catch {}`),
        "execFileSync(process.execPath, ['--version']);",
      ].join('\n'),
    );
    const log = path.join(work, 'probe.log');
    expect((await runner.node(probe, [], { cwd: work, log })).code).toBe(0);
    expect(logged(log)).toEqual([
      { kind: 'start', what: probe },
      { kind: 'network', what: 'net.Socket.connect' },
      { kind: 'network', what: 'dns.lookup' },
      { kind: 'network', what: 'globalThis.fetch' },
      { kind: 'network', what: 'dgram.Socket.send' },
      { kind: 'program', what: [process.execPath, '--version'] },
    ]);
  });
});

describe.concurrent('init, user edits, update to the next kit and uninstall (#43)', () => {
  it.each(PRESETS.flatMap((preset) => FIXTURES.map((fixture) => [fixture, preset] as const)))(
    '%s, %s: loses no user byte, applies the kit changes and leaves only the edits',
    async (fixture, preset) => {
      await lifecycle(new Project(runner, preset, fixture, ''), preset);
    },
  );

  it('with stdin closed: refuses to write without --yes, and does it all with --yes', async () => {
    const project = new Project(runner, 'closed stdin', 'ts-app');
    const before = snapshot(project.dir);
    const refused = await project.kit(v1, 'init');
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('--yes');
    expect(changesBetween(before, snapshot(project.dir))).toEqual({ added: [], changed: [], removed: [] });
    await lifecycle(project, 'medium');
  });
});
