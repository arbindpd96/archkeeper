import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import budgets from '../budgets.json' with { type: 'json' };
import { readKit } from '../src/cli/kit.js';
import { BRAND } from '../src/core/brand.js';
import type { Answer } from '../src/hooks/runtime/io.js';
import { noteRuns } from '../src/hooks/runtime/proof/ledger.js';
import { proofAnswer } from '../src/hooks/runtime/proof/proof-stop.js';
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
import { timeLimit } from './time-limit.js';
import { configure, LOCK, read, SETTINGS } from './update-helpers.js';

const catalog = readKit(REPO_ROOT);
const manifest = catalog.modules.get('proof')?.manifest;
const TREE = renderedKit(['base', 'proof']);
const HEADING = '## Prove it works';

// The hook asks for proof while the lock names the module.
function proofIn(dir: string): { locked: boolean; block: boolean } {
  const textOf = (file: string): string => (existsSync(path.join(dir, file)) ? read(dir, file) : '');
  const { modules } = JSON.parse(textOf(LOCK) || '{"modules":[]}') as { modules: string[] };
  return { locked: modules.includes('proof'), block: textOf('AGENTS.md').includes(HEADING) };
}

const ALL = { locked: true, block: true };
const NONE = { locked: false, block: false };

describe('the proof module', () => {
  it('is in every preset and leaves its hook to the module turn', () => {
    expect(manifest?.presets).toEqual(['small', 'medium', 'full']);
    expect(manifest?.requires).toEqual(['base', 'turn']);
    expect(manifest?.hooks).toEqual([]);
  });

  it('writes its AGENTS.md block only', () => {
    expect(moduleEntries(TREE, 'proof')).toEqual([['AGENTS.md', 'blocks', 'proof']]);
  });

  it('takes the check commands of the project as one list, empty at first', () => {
    const options = Object.entries(manifest?.options ?? {});
    expect(options.map(([name, spec]) => [name, spec.type, spec.default])).toEqual([
      ['checks', 'string-list', []],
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
    expect(block).toContain('end your message, and any pull request, with:');
    expect(block).toContain('Never say that something works unless you ran it this session.');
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

  it('keeps a block the user reworded, and still turns the hook off, when they leave the module out', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--preset', 'small']);
    writeFiles(dir, { 'AGENTS.md': read(dir, 'AGENTS.md').replace(HEADING, '## Show your work') });
    configure(dir, { modules: { remove: ['proof'] } });
    await runUpdate(dir, ['--yes']);
    expect(read(dir, 'AGENTS.md')).toContain('## Show your work');
    expect(proofIn(dir).locked).toBe(false);
  });
});

describe('the first stop after init', () => {
  const question = { stop_hook_active: false, last_assistant_message: 'What do you want to change?' };
  const firstStop = (dir: string): Answer =>
    proofAnswer({ payload: question }, { projectDir: dir, home: tempDir() });

  it.each(['small', 'medium', 'full'])(
    'is silent while the files the %s preset wrote are not committed, and asks once work changed',
    async (preset) => {
      const { dir } = fixtureCopy('ts-app');
      git(dir, 'init', '-q', '-b', 'main');
      commitFiles(dir, {}, { message: 'start' });
      expect((await runInit(dir, ['--yes', '--preset', preset], { brand: BRAND })).code).toBe(0);
      expect(git(dir, 'status', '--short')).toContain('?? .claude/');
      noteRuns(dir, []);
      expect(firstStop(dir)).toEqual({ kind: 'done' });
      writeFiles(dir, { 'src/new.ts': 'export {};\n' });
      expect(blockReason(firstStop(dir))).toContain('code changed and no test');
    },
  );
});

interface Settings {
  readonly hooks: { readonly Stop: readonly { hooks: readonly { args: readonly string[] }[] }[] };
}

describe('the installed hook, run as Claude Code runs it at the end of a turn', () => {
  it('is the real bundle: it asks once, takes a report, and answers inside the hook budget', async () => {
    const { dir } = fixtureCopy('py-app');
    // The real bundle reads the real brand's lock.
    const setup = { catalog, brand: BRAND };
    expect((await runInit(dir, ['--yes', '--preset', 'small'], setup)).code).toBe(0);
    git(dir, 'init', '-q', '-b', 'main');
    commitFiles(dir, {}, { message: 'init' });
    const settings = JSON.parse(readFileSync(path.join(dir, SETTINGS), 'utf8')) as Settings;
    const args = settings.hooks.Stop.flatMap((group) => group.hooks)
      .find((entry) => entry.args[0]?.endsWith('/turn-checks.mjs'))
      ?.args.map((arg) => arg.replace('${CLAUDE_PROJECT_DIR}', dir));
    const times: number[] = [];
    const stop = (message: string): string => {
      const started = performance.now();
      const run = spawnSync(process.execPath, args ?? [], {
        cwd: dir,
        input: JSON.stringify({
          hook_event_name: 'Stop',
          stop_hook_active: false,
          last_assistant_message: message,
        }),
        encoding: 'utf8',
        env: withEnv({ CLAUDE_PROJECT_DIR: dir }),
      });
      times.push(performance.now() - started);
      expect(run.status).toBe(0);
      return run.stdout;
    };
    noteRuns(dir, []);
    writeFiles(dir, { 'src/py_app/new.py': 'x = 1\n' });
    expect(JSON.parse(stop('Done.'))).toEqual({
      decision: 'block',
      reason: expect.stringMatching(new RegExp(`^${BRAND.displayName} proof: `)) as string,
    });
    expect(stop('Done.')).toBe('');
    writeFiles(dir, { 'src/py_app/other.py': 'x = 2\n' });
    expect(stop('What I ran: not run, there are no tests.')).toBe('');
    // The fastest run, since the suite's other workers slow the rest; `npm run latency` gates the p95 in CI.
    expect(Math.min(...times)).toBeLessThan(timeLimit(budgets.hookLatency.p95Ms));
  });
});
