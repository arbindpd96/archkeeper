import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RESTART_STEP, startTokens } from '../src/cli/plan-lines.js';
import { BRAND } from '../src/core/brand.js';
import { WRITTEN_CONFIG_VERSION } from '../src/core/config-schema.js';
import { fixtureCopy, git, read, runCliProcess, stubEnv, tempDir, withEnv, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { runInit } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const COMMIT = 'Commit what setup wrote, so your team gets it too, then restart Claude Code.';
const IGNORED =
  'Git ignores .claude/. To share its hooks and skills, take it out of .gitignore, then commit.';

interface JsonResult {
  readonly plan: readonly { path: string; group: string }[];
  readonly exitCode: number;
  readonly preset: string;
  readonly stack: readonly string[];
}

function jsonOf(stdout: string): JsonResult {
  const lines = stdout.trimEnd().split('\n');
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? '') as JsonResult;
}

describe('init, scripted', () => {
  it('sets up a fresh project with --yes and changes nothing on a second run', async () => {
    const { dir } = fixtureCopy('ts-app');
    const first = await runInit(dir, ['--yes']);
    expect(first.code).toBe(0);
    expect(read(dir, 'CLAUDE.md')).toContain('@AGENTS.md');
    expect(read(dir, 'AGENTS.md')).toMatch(/^\| `npm run test` +\| Run the tests +\|$/m);
    expect(JSON.parse(read(dir, CONFIG))).toEqual({
      $schema: 'https://cdn.jsdelivr.net/npm/acmekit@1.0.0/schema/config.schema.json',
      version: WRITTEN_CONFIG_VERSION,
      preset: 'medium',
      options: { 'format-on-edit': { formatters: ['prettier'], linters: ['eslint'] } },
    });
    const before = projectText(dir);
    const second = await runInit(dir, ['--json']);
    expect(second.code).toBe(0);
    expect(jsonOf(second.stdout).plan.every((path) => path.group === 'skip')).toBe(true);
    expect(projectText(dir)).toBe(before);
  });

  it('needs --yes to write when there is no terminal, and names the flags', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      'Try: pass --yes to apply the plan, or --dry-run to see it without writing',
    );
    expect(existsSync(path.join(dir, 'CLAUDE.md'))).toBe(false);
  });

  it.each([
    ['not-a-repo', 'is not a git repository', 'run git init and commit first, or pass --yes'],
    ['dirty', 'has uncommitted changes', 'commit or stash your changes first, or pass --yes'],
  ] as const)('stops on a project that %s without --yes', async (git, problem, fix) => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, [], { git });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(problem);
    expect(result.stderr).toContain(`Try: ${fix}`);
  });

  it('warns and goes on with --yes when git cannot undo the changes', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, ['--yes'], { git: 'dirty' });
    expect(result.code).toBe(0);
    expect(result.stderr).toContain('Warning:');
    expect(result.stderr).toContain('has uncommitted changes');
  });

  it.each([
    ['dirty', COMMIT],
    ['not-a-repo', RESTART_STEP],
    ['ignored', RESTART_STEP],
  ] as const)('says to commit what it wrote only where git sees it: %s', async (git, first) => {
    const result = await runInit(fixtureCopy('ts-app').dir, ['--yes'], { git });
    expect(result.stdout).toContain(`Next steps:\n  1. ${first}\n  2. In Claude Code, run /start`);
  });

  it.each([
    ['nothing', 'README.md', '# App\n', [COMMIT]],
    ['.gitignore', '.gitignore', '.claude/\n', [RESTART_STEP, IGNORED]],
    ['.git/info/exclude', '.git/info/exclude', '.claude/\n', [RESTART_STEP]],
  ])('tells a team what git leaves out of .claude: ignored by %s', async (_by, file, text, steps) => {
    stubEnv('HOME', tempDir());
    const { dir } = fixtureCopy('ts-app');
    git(dir, 'init', '-q');
    writeFiles(dir, { [file]: text });
    const { stdout } = await runInit(dir, ['--yes'], { git: 'real' });
    const [, printed = ''] = stdout.split('Next steps:\n');
    const all = [...steps, 'In Claude Code, run /start <name> to start your first feature.'];
    expect(printed).toBe(all.map((step, index) => `  ${String(index + 1)}. ${step}\n`).join(''));
    expect(Math.max(...printed.split('\n').map((line) => line.length))).toBeLessThanOrEqual(100);
  });

  it('prints a unified diff of every file with --dry-run --verbose and writes nothing', async () => {
    const { dir } = fixtureCopy('py-app');
    const before = projectText(dir);
    const result = await runInit(dir, ['--dry-run', '--verbose']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('--- /dev/null\n+++ b/CLAUDE.md\n@@ -0,0 +1,');
    expect(result.stdout).toMatch(/^\+\| `pytest` +\| Run the tests +\|$/m);
    expect(result.stdout).toContain(`+++ b/${CONFIG}`);
    expect(result.stdout).toContain('Dry run: nothing was written.');
    expect(projectText(dir)).toBe(before);
  });

  it('prints a short plan by default: root files by name, a count per folder and the --verbose hint', async () => {
    const result = await runInit(fixtureCopy('ts-app').dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(
      'Plan:\n  create    .gitattributes, .gitignore, .prettierignore, AGENTS.md, CLAUDE.md\n',
    );
    expect(result.stdout).toMatch(/^ {2}create {4}\d+ files in \.claude\/$/m);
    expect(result.stdout).not.toContain('.claude/settings.json');
    const hint =
      "Your ESLint setup stays as it is. Add --verbose to list every file and see the kit's settings.";
    const records = `the kit's own records in ${TEST_BRAND.stateDir}/`;
    expect(result.stdout).toContain(`  and ${CONFIG} and ${records}\n  ${hint}\n`);
  });

  it('lists every path of the plan on its own line with --verbose, without the hint', async () => {
    const result = await runInit(fixtureCopy('ts-app').dir, ['--yes', '--verbose']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('  create    .claude/settings.json\n');
    expect(result.stdout).toContain('  create    AGENTS.md\n  create    CLAUDE.md\n');
    expect(result.stdout).not.toContain('files in');
    expect(result.stdout).not.toContain('--verbose');
  });

  it('prints one JSON line with --json and asks nothing', async () => {
    const { dir } = fixtureCopy('mixed');
    const result = await runInit(dir, ['--json', '--yes', '--preset', 'small'], { interactive: true });
    expect(result.code).toBe(0);
    expect(result.asked).toEqual([]);
    const json = jsonOf(result.stdout);
    expect(json).toMatchObject({ preset: 'small', stack: ['ts', 'python'], exitCode: 0 });
    expect(json.plan.map((entry) => [entry.path, entry.group])).toContainEqual(['CLAUDE.md', 'create']);
  });

  it.each([['--dry-run'], ['--yes']])(
    'starts the --json report of %s with its format version',
    async (flag) => {
      const { stdout } = await runInit(fixtureCopy('ts-app').dir, ['--json', flag]);
      expect(Object.entries(jsonOf(stdout))[0]).toEqual(['reportVersion', 2]);
    },
  );

  it('names --json as what keeps it from asking for a yes on a terminal', async () => {
    const { dir } = fixtureCopy('mixed');
    const result = await runInit(dir, ['--json'], { interactive: true });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('--json runs without questions');
  });

  it('keeps --stack and --modules in the config', async () => {
    const { dir } = fixtureCopy('mixed');
    const result = await runInit(dir, ['--yes', '--stack', 'python', '--modules', '-knowledge,+stop-check']);
    expect(result.code).toBe(0);
    expect(JSON.parse(read(dir, CONFIG))).toMatchObject({
      stack: ['python'],
      modules: { add: ['stop-check'], remove: ['knowledge'] },
    });
    expect(read(dir, 'AGENTS.md')).not.toContain('npm run');
    expect(result.stdout).toContain(
      'Modules: base, architecture-map, doctor-fix, format-on-edit, permissions, python-rules, resolve, safety, feature-memory, proof, stop-check',
    );
  });

  it.each([
    [['--stack', 'rust'], '--stack: "rust" is not a stack'],
    [['--parts', '+nope'], '--parts: "nope" is not a module'],
    [['--parts', '+turn'], '--parts: turn is no part of its own'],
    [['--parts', '-turn'], '--parts: turn is no part of its own'],
    [['--preset', 'huge'], '--preset: "huge" is not a preset'],
    [['--cwd', 'missing'], 'is not a folder'],
  ])('refuses %j before it asks or writes anything', async (args, message) => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, ['--yes', ...args]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(message);
    expect(existsSync(path.join(dir, TEST_BRAND.stateDir))).toBe(false);
  });

  it.each(['small', 'medium', 'full'])(
    'suggests /start with the %s preset, whose feature-memory module writes that skill',
    async (preset) => {
      const result = await runInit(fixtureCopy('ts-app').dir, ['--yes', '--preset', preset]);
      expect(result.stdout).toContain('run /start <name>');
    },
  );

  it('suggests no /start when the feature-memory module is left out', async () => {
    const result = await runInit(fixtureCopy('ts-app').dir, ['--yes', '--modules', '-feature-memory']);
    expect(result.stdout).toContain('Restart Claude Code');
    expect(result.stdout).not.toContain('/start');
  });

  it('re-runs from the config like update, keeping a preset chosen earlier', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--preset', 'small']);
    const again = await runInit(dir, ['--json']);
    expect(jsonOf(again.stdout).preset).toBe('small');
  });
});

describe('init, interactive', () => {
  it('asks for the size with its tokens, then what is open, shows the plan, asks, writes and says what is next', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, [], { interactive: true, answers: ['full', false, true] });
    expect([result.code, result.stderr]).toEqual([0, '']);
    const order = [
      'setup in ts-app',
      'Read by Claude at every start. Long notes add more.',
      '[? How much would you like?',
      '[? Run npm run test each time Claude wants to stop?',
      'your own lines stay as they are',
      '[? Write these files?]',
      'ts-app is ready.',
      'Start Claude Code, or start it again if it is open',
      '/start',
      'Extras for later are in',
    ];
    const positions = order.map((text) => result.transcript.indexOf(text));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((left, right) => left - right)).toEqual(positions);
    const tokens = (size: string): string => startTokens(size) ?? 'no count';
    expect(result.asked[0]).toContain(`small   the basics: notes, guards, memory - ${tokens('small')}`);
    expect(result.asked[0]).toContain(
      `full    all that, and test and double-code checks - ${tokens('full')}`,
    );
    expect(JSON.parse(read(dir, CONFIG))).toMatchObject({ preset: 'full' });
  });

  it('asks before it shows the plan of a project git cannot undo, and stops on a no', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFileSync(path.join(dir, 'CLAUDE.md'), '# Mine\n');
    const before = projectText(dir);
    const answers = ['medium', false];
    const result = await runInit(dir, [], { interactive: true, git: 'not-a-repo', answers });
    expect(result.code).toBe(1);
    expect([result.asked.slice(1), result.defaults.slice(1)]).toEqual([['Go on anyway?'], [false]]);
    expect(result.stdout).toContain(
      '   This folder does not use git, so git could not undo the setup.\n   Acme Kit keeps a backup of each file it changes.\n',
    );
    expect(result.stdout).not.toContain('your own lines stay as they are');
    expect(result.stdout).toContain('Stopped. Nothing was written.');
    expect(projectText(dir)).toBe(before);
  });

  it.each([
    ['declines the plan', ['medium', false]],
    ['cancels the preset question', [undefined]],
  ])('writes nothing when the user %s', async (_name, answers) => {
    const { dir } = fixtureCopy('ts-app');
    const before = projectText(dir);
    const result = await runInit(dir, [], { interactive: true, answers });
    expect(result.code).toBe(1);
    expect(projectText(dir)).toBe(before);
  });

  it('refuses the plan it showed when a file changes before the yes', async () => {
    const { dir } = fixtureCopy('ts-app');
    const whileAsking = (question: string): void => {
      if (question === 'Write these files?') {
        writeFileSync(path.join(dir, 'CLAUDE.md'), '# Written meanwhile\n');
      }
    };
    const result = await runInit(dir, [], {
      interactive: true,
      answers: ['medium', true],
      whileAsking,
    });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('CLAUDE.md');
    expect(read(dir, 'CLAUDE.md')).toBe('# Written meanwhile\n');
    expect(existsSync(path.join(dir, 'AGENTS.md'))).toBe(false);
  });
});

describe('init with a closed stdin', () => {
  it('never waits on a prompt: without --yes it exits 1 at once with the flags to pass', () => {
    const dir = tempDir();
    writeFiles(dir, { 'package.json': '{"scripts":{"test":"vitest"}}\n' });
    const result = runCliProcess(['init', '--cwd', dir], { env: withEnv({ CI: '' }) });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--yes');
    expect(existsSync(path.join(dir, BRAND.stateDir))).toBe(false);
  });

  it('applies the plan with --yes', () => {
    const dir = tempDir();
    const result = runCliProcess(['init', '--cwd', dir, '--yes']);
    expect(result.stderr).not.toContain('Error:');
    expect(result.status).toBe(0);
    expect(existsSync(path.join(dir, 'CLAUDE.md'))).toBe(true);
  });
});
