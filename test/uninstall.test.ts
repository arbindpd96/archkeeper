import { existsSync, readFileSync } from 'node:fs';
import { BRAND } from '../src/core/brand.js';
import path from 'node:path';
import { parse } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { exactHash } from '../src/core/hash.js';
import { commitFiles, fixtureCopy, git, runCliProcess, withEnv, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { existingClaudeSetup, runInit, runUninstall, USER_SETUP } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { edit, kitWith, read, SETTINGS, uninstallReportOf } from './update-helpers.js';

const WHY = '.claude/skills/why/SKILL.md';
const LENIENT = { allowTrailingComma: true };
const KEPT_HINT = 'Kept what the plan lists above; everything else the kit added is gone.\n';
const FORCE_HINT =
  '  Add --verbose to list every file, or --force to remove what you changed too, after a backup.\n';

// The repository's kit with the base module also writing an MCP server into `.mcp.json`.
const MCP_KIT = kitWith({
  'modules/base/module.json': (text) => {
    const manifest = JSON.parse(text) as { files: object[]; mcpServers?: object[] };
    manifest.files.push({ to: '.mcp.json', strategy: 'json', target: 'project' });
    manifest.mcpServers = [{ name: 'docs', type: 'http', url: 'https://example.com/mcp' }];
    return JSON.stringify(manifest);
  },
});

function exists(dir: string, file: string): boolean {
  return existsSync(path.join(dir, file));
}

async function initialised(fixture = 'ts-app'): Promise<string> {
  const { dir } = fixtureCopy(fixture);
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

function backupOf(dir: string, stdout: string): { paths: Record<string, { type: string; blob?: string }> } {
  const folder = /A backup of what changed is in (\S+)\.\n/u.exec(stdout)?.[1] ?? '';
  return JSON.parse(readFileSync(path.join(dir, folder, 'manifest.json'), 'utf8')) as {
    paths: Record<string, { type: string; blob?: string }>;
  };
}

describe('uninstall gives back the project as it was before init (#41)', () => {
  it.each(
    ['ts-app', 'py-app', 'mixed'].flatMap((fixture) =>
      ['small', 'medium', 'full'].map((preset) => [fixture, preset]),
    ),
  )('leaves git status --porcelain empty on a clean git copy of %s set up at %s', async (fixture, preset) => {
    const { dir } = fixtureCopy(fixture);
    git(dir, 'init', '-q', '-b', 'main');
    commitFiles(dir, {}, { message: 'fixture' });
    expect((await runInit(dir, ['--yes', '--preset', preset])).code).toBe(0);
    expect(git(dir, 'status', '--porcelain', '--untracked-files=all')).not.toBe('');
    expect((await runUninstall(dir, ['--yes'])).code).toBe(0);
    expect(git(dir, 'status', '--porcelain', '--untracked-files=all')).toBe('');
  });

  it("gives back a user's setup: settings deep-equal with its comments, CLAUDE.md and AGENTS.md byte for byte", async () => {
    const dir = existingClaudeSetup();
    expect((await runInit(dir, ['--yes'])).code).toBe(2);
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(2);
    expect([read(dir, 'CLAUDE.md'), read(dir, 'AGENTS.md')]).toEqual([
      USER_SETUP['CLAUDE.md'],
      USER_SETUP['AGENTS.md'],
    ]);
    expect(parse(read(dir, SETTINGS), [], LENIENT)).toEqual(parse(USER_SETUP[SETTINGS], [], LENIENT));
    expect(read(dir, SETTINGS)).toContain('  // Reviewed in PRs.\n');
    expect(read(dir, WHY)).toBe(USER_SETUP[WHY]);
    expect(exists(dir, `${WHY}${TEST_BRAND.sidecarSuffix}`)).toBe(false);
    expect(result.stdout).toContain(`  kept      ${WHY}: the kit never wrote it\n`);
  });

  it('gives back a commented .mcp.json deep-equal once a module wrote a server into it', async () => {
    const { dir } = fixtureCopy('ts-app');
    const mcp =
      '{\n  // Our servers.\n  "mcpServers": {\n    "mine": { "type": "stdio", "command": "mine" }\n  }\n}\n';
    writeFiles(dir, { '.mcp.json': mcp });
    expect((await runInit(dir, ['--yes'], { catalog: MCP_KIT })).code).toBe(0);
    expect(read(dir, '.mcp.json')).toContain('"docs"');
    expect((await runUninstall(dir, ['--yes'], { catalog: MCP_KIT })).code).toBe(0);
    expect(parse(read(dir, '.mcp.json'), [], LENIENT)).toEqual(parse(mcp, [], LENIENT));
    expect(read(dir, '.mcp.json')).toContain('  // Our servers.\n');
  });
});

describe('uninstall keeps what the user changed (#41, ADR-0014)', () => {
  it('keeps and lists a block and an owned file the user changed, and exits 2', async () => {
    const dir = await initialised();
    edit(dir, 'AGENTS.md', (text) => text.replace('Think before coding.', 'Think hard before coding.'));
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(2);
    expect(read(dir, 'AGENTS.md')).toContain('Think hard before coding.');
    expect(read(dir, 'AGENTS.md')).not.toContain(':begin safety');
    expect(read(dir, WHY)).toContain('Ask Ada first.');
    expect(result.stdout).toContain('  kept      AGENTS.md agent-rules: the user changed it\n');
    expect(result.stdout).toContain(`  kept      ${WHY}: the user changed it\n`);
    expect(result.stdout).toContain(FORCE_HINT);
    expect(result.stdout).toContain(KEPT_HINT);
  });

  it.each([
    [true, 'removes it, from a backup'],
    [false, 'keeps it'],
  ])('--force on a terminal lists what the user changed and asks; a yes of %s %s', async (answer) => {
    const dir = await initialised();
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    const changed = read(dir, WHY);
    const result = await runUninstall(dir, ['--force'], { interactive: true, answers: [answer, true] });
    expect(result.asked).toEqual([
      'Also remove the kit file, block or entry you changed?',
      'Apply this plan?',
    ]);
    expect(result.defaults).toEqual([false, true]);
    expect(result.stdout).toContain(`  removes   ${WHY}: the user changed it; --force removes it\n`);
    expect([result.code, exists(dir, WHY)]).toEqual(answer ? [0, false] : [2, true]);
    expect(backupOf(dir, result.stdout).paths[WHY]).toEqual(
      answer ? { type: 'file', blob: exactHash(changed), mode: expect.any(Number) as number } : undefined,
    );
  });

  it('after a no to --force, shows the plan it then applies, without --force, before asking for the yes', async () => {
    const dir = await initialised();
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    const result = await runUninstall(dir, ['--force'], { interactive: true, answers: [false, true] });
    const [forced = '', plain = ''] = result.stdout.split(
      'Keeping what you changed; the plan without --force is:\n',
    );
    expect(forced).toContain(`  removes   ${WHY}: the user changed it; --force removes it\n`);
    expect(plain).toContain(`  kept      ${WHY}: the user changed it\n`);
    expect(plain).not.toContain('--force removes it');
    expect(result.code).toBe(2);
  });

  it('removes what the user changed with --force --yes, but never a doc the user changed', async () => {
    const dir = await initialised();
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    edit(dir, 'docs/decisions.md', (text) => `${text}\n- 2026-11-16: We chose Postgres.\n`);
    const result = await runUninstall(dir, ['--force', '--yes']);
    expect(result.code).toBe(2);
    expect([exists(dir, WHY), exists(dir, 'docs/mistakes.md')]).toEqual([false, false]);
    expect(read(dir, 'docs/decisions.md')).toContain('We chose Postgres.');
    expect(result.stdout).toContain(
      '  kept      docs/decisions.md: the user changed it, and a file the kit writes only once stays even with --force\n',
    );
    expect(result.stdout).not.toContain('or --force to remove');
  });

  it('refuses --force without --yes where it cannot ask, before it reads or writes anything', async () => {
    const dir = await initialised();
    const before = projectText(dir);
    for (const args of [['--force'], ['--force', '--json']]) {
      const result = await runUninstall(dir, args);
      expect([result.code, result.asked]).toEqual([1, []]);
      expect(result.stderr).toContain('pass --yes too, to remove what you changed after a backup');
    }
    expect(projectText(dir)).toBe(before);
  });

  it('never prompts with stdin closed: without --yes it stops before writing', async () => {
    const dir = await initialised();
    const before = projectText(dir);
    const result = await runUninstall(dir);
    expect([result.code, result.asked]).toEqual([1, []]);
    expect(result.stderr).toContain('pass --yes to apply the plan');
    expect(projectText(dir)).toBe(before);
  });

  it('prints one JSON line that the report schema describes, the kept list and backup included', async () => {
    const dir = await initialised();
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    const result = await runUninstall(dir, ['--yes', '--json']);
    expect(result.stdout.trimEnd().split('\n')).toHaveLength(1);
    const report = uninstallReportOf(result.stdout);
    expect(report).toMatchObject({ command: 'uninstall', dryRun: false, force: false, exitCode: 2 });
    expect(report.kept).toEqual([{ path: WHY, reason: 'the user changed it' }]);
    expect(report.applied?.backup).toMatch(
      new RegExp(`^${TEST_BRAND.stateDir.replace('.', '\\.')}/local/backup/`, 'u'),
    );
    expect(report.plan.find((row) => row.path === 'AGENTS.md')?.ops.at(-1)).toMatchObject({ kind: 'delete' });
  });

  it('leaves the tree it keeps as the snapshot holds it, and a second run, with no lock left, changes nothing', async () => {
    const dir = await initialised();
    edit(dir, 'AGENTS.md', (text) => text.replace('Think before coding.', 'Think hard before coding.'));
    expect((await runUninstall(dir, ['--yes'])).code).toBe(2);
    const after = projectText(dir);
    await expect(after).toMatchFileSnapshot('__snapshots__/uninstall-kept.txt');
    const again = await runUninstall(dir, ['--yes']);
    expect(again.code).toBe(1);
    expect(again.stderr).toContain('is missing, so uninstall cannot tell what the kit wrote');
    expect(projectText(dir)).toBe(after);
  });
});

describe('uninstall with stdin closed (#41, #43)', () => {
  it('never waits on a prompt: without --yes it exits 1 at once and writes nothing, with --yes it applies', () => {
    const { dir } = fixtureCopy('ts-app');
    const env = withEnv({ CI: '' });
    expect(runCliProcess(['init', '--cwd', dir, '--yes'], { env, timeoutMs: 20_000 }).status).toBe(0);
    const before = projectText(dir);
    const asked = runCliProcess(['uninstall', '--cwd', dir], { env, timeoutMs: 20_000 });
    expect(asked.status).toBe(1);
    expect(asked.stderr).toContain('--yes');
    expect(projectText(dir)).toBe(before);
    const applied = runCliProcess(['uninstall', '--cwd', dir, '--yes'], { env, timeoutMs: 20_000 });
    expect(applied.stderr).not.toContain('Error:');
    expect(applied.status).toBe(0);
    expect(existsSync(path.join(dir, BRAND.stateDir, 'lock.json'))).toBe(false);
    expect(existsSync(path.join(dir, 'AGENTS.md'))).toBe(false);
  });
});
