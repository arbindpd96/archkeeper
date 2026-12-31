import type * as childProcess from 'node:child_process';
import * as fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod/mini';
import type { InspectReport } from '../src/cli/inspect-report.js';
import { INSPECT_LIMITS, type InspectLimits } from '../src/core/inspect/limits.js';
import { shownPath } from '../src/core/inspect/shown.js';
import { reportSchema } from '../src/core/report-schema.js';
import { isInside } from '../src/hooks/runtime/project.js';
import { tempDir } from './helpers.js';
import {
  buildProject,
  cannotBuild,
  type MadeAtMost,
  recipe,
  type Recipe,
  type RecipeExpectation,
  RECIPES,
} from './inspect-recipes.js';
import { type InspectRan, reportOf, runInspect } from './inspect-run.js';
import { programsStarted, refusingNetwork } from './offline-spies.js';

const { spiedFiles, spiedPrograms } = await vi.hoisted(() => import('./spied-modules.js'));
vi.mock('node:child_process', async (importOriginal) =>
  spiedPrograms(await importOriginal<typeof childProcess>()),
);
vi.mock('node:fs', async (importOriginal) => spiedFiles(await importOriginal<typeof fs>()));

const REAL_LIMITS = { ...INSPECT_LIMITS };

afterEach(() => {
  Object.assign(INSPECT_LIMITS, REAL_LIMITS);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** A smaller project and lower caps, so that a recipe of a huge project reaches the same cap for less. */
const SMALLER: ReadonlyMap<string, readonly [most: MadeAtMost, limits: Partial<InspectLimits>]> = new Map([
  ['huge-file', [{ bytes: 5000 }, { fileBytes: 4000 }]],
  ['many-entries', [{ entries: 300 }, { entries: 200 }]],
  ['many-configs', [{ times: 1000 }, { totalBytes: 32_000 }]],
  ['kit-places', [{ times: 1000 }, { totalBytes: 32_000 }]],
]);
const WRITES =
  /^(?:write|append|mk|rm|unlink|rename|copy|cp|link|symlink|f?truncate|[fl]?ch|[fl]?utimes|create)/;
const WRITE_FLAGS = fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT;
/** How every line of the report starts; nothing else may start one. */
const LINE_STARTS =
  /^(?:$|- at | {2}(?:text: "|(?:Why|Try)(?: \(these \d+\))?: )|(?:Would (?:run|allow|send)|Not recognised by this version|Notes|Not checked) \(\d+\):$|More than the lists above hold:$|\S+ inspect of |Read as Claude Code's |File names and quoted |Sandbox: |Not looked at: |Found )/;

/** Fails on a program, a connection, a write, or a file opened outside the project (ADR-0020, R1 and R3). */
function expectOnlyReadsIn(root: string, network: ReturnType<typeof refusingNetwork>): void {
  expect(programsStarted()).toEqual([]);
  expect(network.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
  const called = Object.entries(fs).filter(([, one]) => vi.isMockFunction(one) && one.mock.calls.length > 0);
  expect(called.map(([name]) => name).filter((name) => WRITES.test(name))).toEqual([]);
  for (const [file, flags] of vi.mocked(fs.openSync).mock.calls) {
    expect(isInside(root, String(file)), String(file)).toBe(true);
    expect(Number(flags) & WRITE_FLAGS).toBe(0);
  }
}

function lineOf(root: string, file: string, at: string | undefined): number | null {
  if (at === undefined) return null;
  const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
  return lines.findIndex((line) => line.includes(at)) + 1;
}

function expectFindings(root: string, report: InspectReport, wanted: RecipeExpectation): void {
  for (const { kind, file, at, line = lineOf(root, file, at), kit, cut } of wanted.findings ?? []) {
    const found = report.findings.filter(
      (one) => one.kind === kind && one.file === shownPath(file) && one.line === line,
    );
    expect(found, `${kind} ${file}:${String(line)}`).not.toEqual([]);
    if (kit !== undefined) expect(found.some((one) => one.kit === kit)).toBe(true);
    if (cut === true) expect(found.some((one) => one.cut > 0)).toBe(true);
  }
  if (wanted.exit === 0) expect(report.findings).toEqual([]);
  const places = report.notChecked.map(({ file }) => file);
  for (const place of wanted.notChecked ?? []) {
    expect(places.some((file) => file === shownPath(place) || file.startsWith(`${place}/`))).toBe(true);
  }
}

function expectText(root: string, { stdout }: InspectRan, wanted: RecipeExpectation): void {
  const lines = stdout.trimEnd().split('\n');
  expect(lines.filter((line) => !LINE_STARTS.test(line))).toEqual([]);
  for (const start of wanted.neverStartsALine ?? []) {
    expect(lines.filter((line) => line.trimStart().startsWith(start))).toEqual([]);
  }
  const closing = lines.find((line) => line.startsWith('Not looked at: '));
  for (const name of wanted.closingNames ?? ['code']) expect(closing).toContain(name);
  expect(lines.at(-1)).toMatch(wanted.exit === 0 ? /^Found nothing / : /^Found \d+ that would run, /);
  expect(stdout.replaceAll(root, '')).not.toMatch(/safe/i);
}

async function expectRun(hostile: Recipe, root: string): Promise<void> {
  const wanted = hostile.expect;
  const home = tempDir();
  const cwd = tempDir();
  vi.clearAllMocks();
  const network = refusingNetwork();
  const text = await runInspect([root], { cwd, home });
  const json = await runInspect([root, '--json'], { cwd, home });
  expectOnlyReadsIn(root, network);
  const opened = vi.mocked(fs.openSync).mock.calls.map(([file]) => String(file));
  for (const file of wanted.neverRead ?? []) expect(opened).not.toContain(path.join(root, file));

  expect([text.code, json.code, text.stderr, json.stderr]).toEqual([wanted.exit, wanted.exit, '', '']);
  expect(json.stdout).toMatch(/^[^\n]+\n$/);
  const report = z.parse(reportSchema, JSON.parse(json.stdout)) as InspectReport;
  expect(report).toMatchObject({ exitCode: wanted.exit, complete: wanted.complete, startedInside: false });
  for (const never of wanted.neverPrinted ?? []) {
    expect(`${text.stdout}${json.stdout}`.replaceAll(root, '')).not.toContain(never);
  }
  expectText(root, text, wanted);
  expectFindings(root, report, wanted);
  if (wanted.listed === undefined) return;
  const { kind, atMost, counted } = wanted.listed;
  expect(report.findings.filter((one) => one.kind === kind).length).toBeLessThanOrEqual(atMost);
  expect(report.counts).toMatchObject({ [kind]: counted });
  expect(report.leftOut.reduce((sum, { count }) => sum + count, 0)).toBe(counted - atMost);
}

describe('inspect on every hostile project (ADR-0020, R1 to R10)', () => {
  for (const name of RECIPES) {
    const hostile = recipe(name);
    const why = cannotBuild(hostile);
    it.skipIf(why !== undefined)(
      `${name}: ${why ?? hostile.about}`,
      async () => {
        const [most, limits] = SMALLER.get(name) ?? [{}, {}];
        const root = buildProject(hostile, most);
        Object.assign(INSPECT_LIMITS, limits);
        await expectRun(hostile, root);
      },
      10_000,
    );
  }

  it('calls the hook of kit-below the kit’s once the script below is gone', async () => {
    const { files = {}, ...hostile } = recipe('kit-below');
    const own = Object.fromEntries(Object.entries(files).filter(([file]) => !file.startsWith('sub/')));
    const { findings } = await reportOf(buildProject({ ...hostile, files: own }));
    expect(findings.map(({ kit }) => kit)).toEqual([true]);
  });
});
