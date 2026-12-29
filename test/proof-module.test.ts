import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import budgets from '../budgets.json' with { type: 'json' };
import { readKit } from '../src/cli/kit.js';
import { BRAND } from '../src/core/brand.js';
import type { Answer } from '../src/hooks/runtime/io.js';
import { proofStop } from '../src/hooks/runtime/proof/proof-stop.js';
import { commitFiles, fixtureCopy, git, REPO_ROOT, tempDir, withEnv, writeFiles } from './helpers.js';
import { blockReason } from './hook-helpers.js';
import {
  moduleContent,
  moduleEntries,
  renderedKit,
  runInit,
  runUninstall,
  runUpdate,
} from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { configure, read, SETTINGS } from './update-helpers.js';

const catalog = readKit(REPO_ROOT);
const manifest = catalog.modules.get('proof')?.manifest;
const TREE = renderedKit(['base', 'proof']);
const BUNDLE = `${TEST_BRAND.hookDir}/proof-stop.mjs`;
const HEADING = '## Prove it works';

function proofIn(dir: string): { bundle: boolean; registered: boolean; block: boolean } {
  const holds = (file: string, text: string): boolean =>
    existsSync(path.join(dir, file)) && read(dir, file).includes(text);
  return {
    bundle: existsSync(path.join(dir, BUNDLE)),
    registered: holds(SETTINGS, 'proof-stop.mjs'),
    block: holds('AGENTS.md', HEADING),
  };
}

const ALL = { bundle: true, registered: true, block: true };
const NONE = { bundle: false, registered: false, block: false };

describe('the proof module', () => {
  it('is in every preset and registers one Stop hook with a 10-second timeout', () => {
    expect(manifest?.presets).toEqual(['small', 'medium', 'full']);
    expect(
      manifest?.hooks.map(({ event, matcher, script, timeout }) => [event, matcher, script, timeout]),
    ).toEqual([['Stop', undefined, 'dist/hooks/proof-stop.mjs', 10]]);
  });

  it('writes its bundle, its registration and its AGENTS.md block only', () => {
    expect(moduleEntries(TREE, 'proof')).toEqual([
      [BUNDLE, 'owned', ''],
      [SETTINGS, 'json', ''],
      ['AGENTS.md', 'blocks', 'proof'],
    ]);
  });

  it('asks for the three parts, allows "not run", and names no Claude Code feature another agent lacks', () => {
    const block = moduleContent(TREE, 'proof', 'AGENTS.md');
    expect([...block.matchAll(/^- \*\*(.+):\*\*/gm)].map((match) => match[1])).toEqual([
      'What changed',
      'What I ran',
      'Check it yourself',
    ]);
    expect(block).toContain('"not run" and why');
    expect(block).toContain('Never say that something works unless you ran it in this session.');
    expect(block).not.toMatch(/hook|Claude|\/[a-z]+-[a-z]+/);
  });
});

describe('the proof module through init, update and uninstall', () => {
  it.each(['small', 'medium', 'full'])('comes with the %s preset and goes with uninstall', async (preset) => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--preset', preset])).code).toBe(0);
    expect(proofIn(dir)).toEqual(ALL);
    expect((await runUninstall(dir, ['--yes'])).code).toBe(0);
    expect(proofIn(dir)).toEqual(NONE);
  });

  it('is never written when init leaves it out', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--modules', '-proof'])).code).toBe(0);
    expect(proofIn(dir)).toEqual(NONE);
  });

  it('goes with update once the config leaves it out, and comes back when it does not', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--preset', 'small']);
    configure(dir, { modules: { remove: ['proof'] } });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(proofIn(dir)).toEqual(NONE);
    configure(dir, { modules: { remove: [] } });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(proofIn(dir)).toEqual(ALL);
  });

  it('keeps a block the user reworded, and still removes the hook, when they leave the module out', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--preset', 'small']);
    writeFiles(dir, { 'AGENTS.md': read(dir, 'AGENTS.md').replace(HEADING, '## Show your work') });
    configure(dir, { modules: { remove: ['proof'] } });
    await runUpdate(dir, ['--yes']);
    expect(read(dir, 'AGENTS.md')).toContain('## Show your work');
    expect(proofIn(dir)).toMatchObject({ bundle: false, registered: false });
  });
});

describe('the first stop after init', () => {
  const question = { stop_hook_active: false, last_assistant_message: 'What do you want to change?' };
  const firstStop = (dir: string): Answer =>
    proofStop.answer({ payload: question }, { projectDir: dir, home: tempDir() });

  it.each(['small', 'medium', 'full'])(
    'is silent while the files the %s preset wrote are not committed, and asks once work changed',
    async (preset) => {
      const { dir } = fixtureCopy('ts-app');
      git(dir, 'init', '-q', '-b', 'main');
      commitFiles(dir, {}, { message: 'start' });
      expect((await runInit(dir, ['--yes', '--preset', preset], { brand: BRAND })).code).toBe(0);
      expect(git(dir, 'status', '--short')).toContain('?? .claude/');
      expect(firstStop(dir)).toEqual({ kind: 'done' });
      writeFiles(dir, { 'src/new.ts': 'export {};\n' });
      expect(blockReason(firstStop(dir))).toContain('add the report');
    },
  );
});

interface Settings {
  readonly hooks: { readonly Stop: readonly { hooks: readonly { args: readonly string[] }[] }[] };
}

describe('the installed proof-stop hook, run as Claude Code runs it', () => {
  it('is the real bundle: it asks once, takes a report, and answers inside the hook budget', async () => {
    const { dir } = fixtureCopy('py-app');
    expect((await runInit(dir, ['--yes', '--preset', 'small'], { catalog })).code).toBe(0);
    git(dir, 'init', '-q', '-b', 'main');
    commitFiles(dir, {}, { message: 'init' });
    const settings = JSON.parse(readFileSync(path.join(dir, SETTINGS), 'utf8')) as Settings;
    const args = settings.hooks.Stop.flatMap((group) => group.hooks)
      .find((entry) => entry.args[0]?.endsWith('/proof-stop.mjs'))
      ?.args.map((arg) => arg.replace('${CLAUDE_PROJECT_DIR}', dir));
    const times: number[] = [];
    const stop = (message: string): string => {
      const started = performance.now();
      const run = spawnSync(process.execPath, args ?? [], {
        cwd: dir,
        input: JSON.stringify({ stop_hook_active: false, last_assistant_message: message }),
        encoding: 'utf8',
        env: withEnv({ CLAUDE_PROJECT_DIR: dir }),
      });
      times.push(performance.now() - started);
      expect(run.status).toBe(0);
      return run.stdout;
    };
    writeFiles(dir, { 'src/py_app/new.py': 'x = 1\n' });
    expect(JSON.parse(stop('Done.'))).toEqual({
      decision: 'block',
      reason: expect.stringMatching(new RegExp(`^${BRAND.displayName} proof: `)) as string,
    });
    expect(stop('Done.')).toBe('');
    writeFiles(dir, { 'src/py_app/other.py': 'x = 2\n' });
    expect(stop('What I ran: nothing yet.')).toBe('');
    expect(stop('Done.')).toBe('');
    // The fastest run, since the suite's other workers slow the rest; `npm run latency` gates the p95 in CI. The budget
    // is not for Windows (ADR-0015), where this only finds a hook that hangs.
    const slack = process.platform === 'win32' ? 10 : 1;
    expect(Math.min(...times)).toBeLessThan(budgets.hookLatency.p95Ms * slack);
  });
});
