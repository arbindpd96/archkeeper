import type * as childProcess from 'node:child_process';
import * as fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inspectView } from '../src/cli/inspect-view.js';
import { INSPECT_LIMITS, type InspectLimits } from '../src/core/inspect/limits.js';
import type { InspectView } from '../src/core/inspect/view.js';
import { isInside } from '../src/hooks/runtime/project.js';
import { buildProject, cannotBuild, type MadeAtMost, recipe, type Recipe } from './inspect-recipes.js';
import { programsStarted, refusingNetwork } from './offline-spies.js';

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof childProcess>();
  const spied = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'] as const;
  return { ...actual, ...Object.fromEntries(spied.map((name) => [name, vi.fn(actual[name])])) };
});

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  const spied = Object.entries(actual)
    .filter(([name, member]) => typeof member === 'function' && /^[a-z]/.test(name) && name !== 'default')
    .map(([name, member]) => [name, vi.fn(member as () => unknown)]);
  const realpathSync = Object.assign(vi.fn(actual.realpathSync), {
    native: vi.fn(actual.realpathSync.native),
  });
  return { ...actual, ...(Object.fromEntries(spied) as object), realpathSync };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const READS = new Set(['lstatSync', 'readlinkSync', 'opendirSync', 'openSync', 'fstatSync', 'readFileSync']);
const WRITE_FLAGS = fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT;

interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
}

function fileCalls(): Call[] {
  const { native } = fs.realpathSync;
  const spies = [...Object.entries(fs), ['realpathSync.native', native] as const];
  return spies.flatMap(([name, member]) =>
    vi.isMockFunction(member) ? member.mock.calls.map((args: unknown[]) => ({ name, args })) : [],
  );
}

/** Fails on a file call that writes, or that names a path outside the project. */
function expectReadsInside(root: string): void {
  const calls = fileCalls();
  expect(calls.length).toBeGreaterThan(1);
  for (const { name, args } of calls) {
    expect([...READS, 'closeSync', 'realpathSync.native']).toContain(name);
    if (name === 'openSync') expect(Number(args[1]) & WRITE_FLAGS).toBe(0);
    if (typeof args[0] === 'string') expect(isInside(root, args[0]), `${name} ${args[0]}`).toBe(true);
  }
}

// Stands in for the checks of slices C and D: it asks for every configuration file Claude Code knows.
function readAll(view: InspectView): Map<string, string> {
  const texts = new Map<string, string>();
  const read = (file: string): void => {
    const found = view.read(file);
    if (found.kind === 'text') texts.set(file, found.text);
  };
  for (const folder of view.folders) {
    const at = folder === '' ? '' : `${folder}/`;
    for (const name of ['.claude/settings.json', '.claude/settings.local.json', '.mcp.json']) read(at + name);
    for (const name of ['skills', 'agents', 'commands']) {
      const below = view.below(`${at}.claude/${name}`);
      below.files.filter((file) => file.endsWith('.md')).forEach(read);
    }
  }
  return texts;
}

interface Row {
  readonly name: string;
  readonly most?: MadeAtMost;
  readonly limits?: Partial<InspectLimits>;
}

// Each recipe reaches its cap with a small project, by lowering that cap alone.
const ROWS: readonly Row[] = [
  { name: 'planted-programs' },
  { name: 'link-out' },
  { name: 'link-inside' },
  { name: 'pipe' },
  { name: 'dangling-link' },
  { name: 'not-text' },
  { name: 'nested-config' },
  { name: 'folded-names' },
  { name: 'folded-git' },
  { name: 'deep-tree' },
  { name: 'huge-file', most: { bytes: 5000 }, limits: { fileBytes: 4000 } },
  { name: 'many-entries', most: { entries: 300 }, limits: { entries: 200 } },
  { name: 'many-configs', most: { times: 1000 }, limits: { totalBytes: 32_000 } },
];

function openedFiles(): string[] {
  return vi.mocked(fs.openSync).mock.calls.map(([file]) => String(file));
}

function expectTexts(texts: Map<string, string>, { expect: wanted }: Recipe): void {
  for (const { file, at = '' } of wanted.findings ?? []) expect(texts.get(file)).toContain(at);
  const all = [...texts.values()].join('\n');
  for (const text of wanted.neverPrinted ?? []) expect(all).not.toContain(text);
}

function expectPlaces(view: InspectView, { expect: wanted }: Recipe): void {
  const places = view.notChecked().map(({ file }) => file);
  expect(places.length === 0).toBe(wanted.complete);
  for (const place of wanted.notChecked ?? []) {
    expect(places.some((file) => file === place || file.startsWith(`${place}/`))).toBe(true);
  }
}

describe('inspectView on the hostile projects (ADR-0020, R1 to R6)', () => {
  for (const { name, most, limits } of ROWS) {
    const hostile = recipe(name);
    const why = cannotBuild(hostile);
    it.skipIf(why !== undefined)(`${name}: ${why ?? hostile.about}`, () => {
      const root = buildProject(hostile, most);
      vi.clearAllMocks();
      const network = refusingNetwork();
      const view = inspectView(root, { ...INSPECT_LIMITS, ...limits });
      const texts = readAll(view);
      expectReadsInside(root);
      expect(programsStarted()).toEqual([]);
      expect(network.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
      const opened = openedFiles();
      const never = [...(hostile.expect.neverRead ?? []), ...(hostile.expect.notChecked ?? [])];
      if (name !== 'not-text') {
        for (const file of never) expect(opened).not.toContain(path.join(root, file));
      }
      expectTexts(texts, hostile);
      expectPlaces(view, hostile);
    });
  }

  it('sees a write and a path outside, so the checks above are not vacuous', () => {
    const root = buildProject({ rule: '', attack: '', about: '', expect: { exit: 0, complete: true } });
    vi.clearAllMocks();
    fs.lstatSync(root);
    fs.lstatSync(root);
    expectReadsInside(root);
    fs.lstatSync(path.dirname(root));
    expect(() => {
      expectReadsInside(root);
    }).toThrow(/lstatSync/);
    vi.clearAllMocks();
    fs.lstatSync(root);
    fs.writeFileSync(path.join(root, 'a'), '');
    expect(() => {
      expectReadsInside(root);
    }).toThrow(/writeFileSync/);
  });
});
