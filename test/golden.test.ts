import { createHash } from 'node:crypto';
import { cpSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readBlob } from '../src/cli/blob-store.js';
import { fixtureCopy, REPO_ROOT, stubEnv, tempDir } from './helpers.js';
import { filesUnder, projectText } from './install-helpers.js';
import { doneCode, existingClaudeSetup, KIT, runInit } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { generatedProblems } from './static-rules.js';

const PRESETS = KIT.presets.map((preset) => preset.name);
const EXAMPLES = ['ts-app', 'py-app', 'mixed', 'existing-claude-setup'] as const;
// Framework projects, taken from detection's fixtures.
const FRAMEWORK_PROJECTS = ['next', 'django'] as const;
const FIXTURES = [...EXAMPLES, ...FRAMEWORK_PROJECTS] as const;
const STATE = TEST_BRAND.stateDir;
const CONTENT_FILES = ['CLAUDE.md', 'AGENTS.md', '.claude/settings.json'];

interface LockShape {
  readonly files?: Readonly<Record<string, { readonly strategy: string }>>;
  readonly blocks?: Readonly<Record<string, unknown>>;
  readonly json?: Readonly<Record<string, unknown>>;
}

function projectOf(fixture: (typeof FIXTURES)[number]): string {
  if (fixture === 'next' || fixture === 'django') {
    const dir = tempDir();
    cpSync(path.join(REPO_ROOT, 'test/fixtures/detect', fixture, 'project'), dir, { recursive: true });
    return dir;
  }
  return fixture === 'existing-claude-setup' ? existingClaudeSetup() : fixtureCopy(fixture).dir;
}

function strategyOf(lock: LockShape, file: string): string {
  if (file.startsWith(`${STATE}/`)) return 'state';
  if (lock.blocks?.[file] !== undefined) return 'blocks';
  if (lock.json?.[file] !== undefined) return 'json';
  return lock.files?.[file]?.strategy ?? 'user';
}

// A blob's gzip bytes can differ between zlib versions; the content it holds, which names it, cannot.
function hashOf(dir: string, file: string): string {
  const bytes = readFileSync(path.join(dir, file));
  if (!file.startsWith(`${STATE}/base/`)) return createHash('sha256').update(bytes).digest('hex');
  readBlob(path.basename(file), bytes, TEST_BRAND);
  return path.basename(file);
}

function contentOf(dir: string, file: string): string {
  const absolute = path.join(dir, file);
  return existsSync(absolute) ? readFileSync(absolute, 'utf8').replaceAll('\r', '<CR>') : '(absent)\n';
}

/** The golden tree of a project: each file's sha256, strategy and path, then the instruction and settings files. */
function goldenText(dir: string): string {
  const lock = JSON.parse(readFileSync(path.join(dir, STATE, 'lock.json'), 'utf8')) as LockShape;
  const files = filesUnder(dir).filter((file) => !file.startsWith(`${STATE}/local/backup/`));
  const tree = files.map((file) => `${hashOf(dir, file)}  ${strategyOf(lock, file).padEnd(11)}  ${file}\n`);
  const contents = CONTENT_FILES.map((file) => `=== ${file}\n${contentOf(dir, file)}`);
  return [...tree, '\n', ...contents].join('');
}

interface Summary {
  readonly plan: readonly { readonly ops: readonly { readonly kind: string }[] }[];
}

// With the skills from the plugin the why skill of existing-claude-setup meets no kit file, so nothing waits.
describe.each(['ts-app', 'existing-claude-setup'] as const)('init --skills plugin on %s', (fixture) => {
  it.each(PRESETS)(
    'with the %s preset writes its golden tree, and nothing on a second run',
    async (preset) => {
      const dir = projectOf(fixture);
      expect((await runInit(dir, ['--yes', '--preset', preset, '--skills', 'plugin'])).code).toBe(0);
      await expect(goldenText(dir)).toMatchFileSnapshot(
        `__snapshots__/golden/${fixture}.${preset}.plugin.txt`,
      );
      expect(generatedProblems(dir, TEST_BRAND, fixture !== 'existing-claude-setup')).toEqual([]);
      const before = projectText(dir);
      expect((await runInit(dir, ['--yes'])).code).toBe(0);
      expect(projectText(dir)).toBe(before);
    },
  );
});

describe('init --offer-plugin', () => {
  it.each(['ts-app', 'existing-claude-setup'] as const)(
    'on %s writes its golden tree, and nothing on a second run',
    async (fixture) => {
      const dir = projectOf(fixture);
      const args = ['--yes', '--preset', 'small', '--skills', 'plugin', '--offer-plugin'];
      expect((await runInit(dir, args)).code).toBe(0);
      await expect(goldenText(dir)).toMatchFileSnapshot(`__snapshots__/golden/${fixture}.small.offer.txt`);
      const before = projectText(dir);
      expect((await runInit(dir, ['--yes'])).code).toBe(0);
      expect(projectText(dir)).toBe(before);
    },
  );
});

describe('init --permissions relaxed', () => {
  it.each(['ts-app', 'mixed'] as const)('on %s writes its golden tree', async (fixture) => {
    stubEnv('CLAUDECODE', '');
    const dir = projectOf(fixture);
    const args = ['--yes', '--preset', 'small', '--permissions', 'relaxed'];
    expect((await runInit(dir, args)).code).toBe(0);
    await expect(goldenText(dir)).toMatchFileSnapshot(`__snapshots__/golden/${fixture}.small.relaxed.txt`);
    expect(generatedProblems(dir, TEST_BRAND, true)).toEqual([]);
  });
});

// No preset has the design-system module, so it gets a golden tree of its own.
describe('init --modules=+design-system on next', () => {
  it('writes its golden tree, and nothing on a second run', async () => {
    const dir = projectOf('next');
    expect((await runInit(dir, ['--yes', '--preset', 'small', '--modules=+design-system'])).code).toBe(0);
    await expect(goldenText(dir)).toMatchFileSnapshot('__snapshots__/golden/next.small.design-system.txt');
    expect(generatedProblems(dir, TEST_BRAND, true)).toEqual([]);
    const before = projectText(dir);
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    expect(projectText(dir)).toBe(before);
  });
});

describe.each(FIXTURES)('init on %s (#29)', (fixture) => {
  it.each(PRESETS)(
    'with the %s preset writes its golden tree and passes the static rules',
    async (preset) => {
      const dir = projectOf(fixture);
      expect((await runInit(dir, ['--yes', '--preset', preset])).code).toBe(doneCode(fixture, preset));
      await expect(goldenText(dir)).toMatchFileSnapshot(`__snapshots__/golden/${fixture}.${preset}.txt`);
      expect(generatedProblems(dir, TEST_BRAND, fixture !== 'existing-claude-setup')).toEqual([]);
    },
  );

  it.each(PRESETS)(
    'with the %s preset plans only skips on a second init and writes nothing',
    async (preset) => {
      const dir = projectOf(fixture);
      await runInit(dir, ['--yes', '--preset', preset]);
      const before = projectText(dir);
      const again = await runInit(dir, ['--json']);
      expect(again.code).toBe(doneCode(fixture, preset));
      const { plan } = JSON.parse(again.stdout) as Summary;
      expect(plan.flatMap((entry) => entry.ops).filter((op) => op.kind !== 'skip')).toEqual([]);
      expect(projectText(dir)).toBe(before);
    },
  );
});
