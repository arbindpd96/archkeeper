import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { programsFor } from '../src/cli/doctor-programs.js';
import { BRAND } from '../src/core/brand.js';
import {
  calmPrograms,
  GUARD,
  installed,
  LOCK,
  reportOf,
  SETTINGS,
  treeOf,
} from './doctor-install-helpers.js';
import { fakeBin, realTemp, stubEnv, writeFiles } from './helpers.js';
import { type InitRan, runDoctor } from './init-helpers.js';
import { edit } from './update-helpers.js';

const START = `${BRAND.hookDir}/session-start.mjs`;
const LOCAL = '.claude/settings.local.json';
// Long enough for a stand-in that ends by itself on a busy computer, and short for the one that never ends.
const LIMIT_MS = 60_000;
const SHORT_LIMIT_MS = 1_500;

type Row = ReturnType<typeof reportOf>['findings'][number];

/** What a stand-in does once it has noted how it was started; `line` writes one line of the debug file. */
const WAYS = {
  runs: `for (const { hooks } of settings.hooks.SessionStart)
    for (const { command, args } of hooks) {
      const real = args.map((arg) => arg.replace('\${CLAUDE_PROJECT_DIR}', process.cwd()));
      const input = JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd: process.cwd() });
      const { status } = spawnSync(process.execPath, real, { input, env: { ...process.env, CLAUDE_PROJECT_DIR: process.cwd() } });
      line('DEBUG', 'Hooks: SessionStart:startup [' + [command, ...args].join(' ') + '] finished with status ' + status + ' (99ms)');
    }`,
  // As Claude Code 2.1.358 words what it finds of a hook that ends with 2.
  broken: `line('DEBUG', 'Hooks: SessionStart:startup [node \${CLAUDE_PROJECT_DIR}/${START}] finished with status 2 (56ms)');
    line('DEBUG', 'Hook output does not start with {, treating as plain text');
    line('ERROR', JSON.stringify('Hook SessionStart:startup (SessionStart) error: status code 2\\nstderr:\\nthis went wrong'));`,
  // Its words where no node is found.
  'without node': `line('DEBUG', 'Hooks: SessionStart:startup [node \${CLAUDE_PROJECT_DIR}/${START}] failed to start (2ms)');`,
  late: `line('DEBUG', 'Hooks: SessionStart:startup [node \${CLAUDE_PROJECT_DIR}/${START}] timed out after 10000ms');`,
  otherWords: `mkdirSync('${BRAND.stateDir}/local', { recursive: true }); line('DEBUG', 'A hook ended well');`,
  silent: `line('DEBUG', 'Skipping plugin hooks');`,
  // One that does not know the option.
  old: `console.error("error: unknown option '--init-only'"); process.exit(1);`,
  oldWithLog: `line('DEBUG', 'Starting'); process.exit(1);`,
  hangs: `setInterval(() => {}, 1000);`,
} as const;

interface StandIn {
  /** Each start: its options, its folder, where its temporary files go and the files it found. */
  readonly starts: () => {
    args: string[];
    cwd: string;
    temp?: string;
    files: string[];
    settings: unknown;
    personal: unknown;
  }[];
}

let limitMs = LIMIT_MS;

/** The only `claude` on PATH, which starts no real one. */
function standIn(way: keyof typeof WAYS): StandIn {
  limitMs = way === 'hangs' ? SHORT_LIMIT_MS : LIMIT_MS;
  const notes = path.join(realTemp(), 'starts');
  const script = `import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
const args = process.argv.slice(2);
const read = (file) => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const settings = read('${SETTINGS}');
const personal = read('${LOCAL}');
const files = args[0] === '--version' ? [] : readdirSync('.', { recursive: true });
const temp = process.env.CLAUDE_CODE_TMPDIR;
appendFileSync('${notes}', JSON.stringify({ args, cwd: process.cwd(), temp, files, settings, personal }) +'\\n');
const line = (level, text) => appendFileSync(args.at(-1),'2027-01-02T10:17:26.968Z [' + level + '] ' + text + '\\n');
if (args[0] === '--version') console.log('2.1.358 (Claude Code)');
else { ${WAYS[way]} }
`;
  const file = path.join(realTemp({ 'claude.mjs': script }), 'claude.mjs');
  stubEnv('PATH', fakeBin('claude', `#!/bin/sh\nexec '${process.execPath}' '${file}' "$@"\n`));
  const starts: StandIn['starts'] = () =>
    existsSync(notes)
      ? readFileSync(notes, 'utf8')
          .trim()
          .split('\n')
          .map((text) => JSON.parse(text) as ReturnType<StandIn['starts']>[number])
      : [];
  return { starts };
}

async function check(dir: string, ...args: string[]): Promise<InitRan> {
  const { starter } = programsFor(dir, 60_000, limitMs);
  return runDoctor(dir, args, { brand: BRAND, programs: { ...calmPrograms(), starter } });
}

/** The rows of the look, and the exit code. */
async function look(dir: string): Promise<{ rows: Row[]; code: number; stderr: string }> {
  const { stdout, stderr, code } = await check(dir, '--live', '--json');
  return { rows: reportOf(stdout).findings.filter(({ id }) => id === 'INS-23'), code, stderr };
}

const said = (rows: readonly Row[]): string[] =>
  rows.map(({ severity, file, problem }) => `${severity} ${file ?? '-'} ${problem}`);

describe.runIf(process.platform !== 'win32')('check --live', () => {
  it('says that Claude Code called the hook and how long it took, and names those it cannot try', async () => {
    const dir = await installed();
    const claude = standIn('runs');
    const before = treeOf(dir);
    const { rows, code, stderr } = await look(dir);
    const [ran, untried, ...more] = said(rows);
    expect(ran).toBe(`info ${START} Claude Code called this hook as it started, and it ran (99 ms).`);
    expect(untried).toMatch(/^info - not tried: .*guard-bash.*guard-secrets/);
    expect(more).toEqual([]);
    expect(code).toBe(0);
    expect(treeOf(dir)).toEqual(before);
    const [start, ...others] = claude.starts();
    expect(others).toEqual([]);
    expect(stderr.replace(/\s+/g, ' ')).toContain(`in a made-up project, ${start?.cwd ?? '?'}, to see`);
    expect(stderr.replace(/\s+/g, ' ')).toContain('small programs that it starts by itself');
    expect(stderr.replace(/\s+/g, ' ')).toContain(
      'Your own hooks for SessionStart, SessionEnd and Setup run',
    );
  });

  it('gives Claude Code no prompt, and a folder with only its own hooks, which is gone afterwards', async () => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => JSON.stringify({ env: { MADE_UP: '1' }, ...(JSON.parse(text) as object) }));
    const claude = standIn('runs');
    await look(dir);
    const [start] = claude.starts();
    expect(start?.args.slice(0, -1)).toEqual(['--init-only', '--strict-mcp-config', '--debug-file']);
    const files = start?.files.filter((file) => /\.(?:json|mjs|md)$/.test(file)).sort();
    expect(files).toEqual([START, SETTINGS, LOCAL]);
    expect([Object.keys(start?.settings ?? {}), start?.personal]).toEqual([['hooks'], {}]);
    expect(existsSync(path.dirname(start?.cwd ?? dir))).toBe(false);
  });

  it('has Claude Code keep its temporary files in the folder that is deleted, whatever the person set', async () => {
    const dir = await installed();
    const claude = standIn('runs');
    stubEnv('CLAUDE_CODE_TMPDIR', dir);
    await look(dir);
    const [start] = claude.starts();
    expect(start?.temp).toBe(path.dirname(start?.cwd ?? dir));
  });

  it.each([
    ['broken', /it did not run well: finished with status 2 \(56ms\): this went wrong/, /tests this hook by/],
    ['without node', /could not start node, which runs it\.$/, /finds node/],
    ['late', /it did not run well: timed out after 10000ms/, /too slow again/],
    ['silent', /did not call this hook/, /disableAllHooks/],
  ] as const)('gives an error for a hook that is %s, and advice that fits', async (way, words, advice) => {
    const dir = await installed();
    standIn(way);
    const { rows, code } = await look(dir);
    expect(rows[0]).toMatchObject({ severity: 'error', file: START, local: true });
    expect(rows[0]?.problem).toMatch(words);
    expect(rows[0]?.fix).toMatch(advice);
    expect(code).toBe(1);
  });

  it.each([
    ['old', 'ended with exit code 1', 'run claude update'],
    ['oldWithLog', 'ended with exit code 1', 'run claude update'],
    ['hangs', 'did not end in time', 'run claude --init-only in an empty folder'],
  ] as const)('leaves it open, never "not called", where Claude Code is %s', async (way, words, advice) => {
    const dir = await installed();
    standIn(way);
    const { rows, code } = await look(dir);
    expect(said(rows)[0]).toBe(`info - Claude Code ${words} and named no hook.`);
    expect(rows[0]?.fix).toContain(advice);
    expect(code).toBe(0);
  });

  it('believes the folder that the hook made where the debug file has other words', async () => {
    const dir = await installed();
    standIn('otherWords');
    const { rows } = await look(dir);
    expect(said(rows)[0]).toBe(`info ${START} Claude Code called this hook as it started, and it ran.`);
  });

  it.each([LOCAL, SETTINGS])('names %s where it switches the hooks off, and tries it so', async (file) => {
    const dir = await installed();
    writeFiles(dir, { [LOCAL]: '{}' });
    edit(dir, file, (text) => JSON.stringify({ ...(JSON.parse(text) as object), disableAllHooks: true }));
    const claude = standIn('silent');
    const { rows } = await look(dir);
    expect(rows[0]?.fix).toContain(`delete disableAllHooks from ${file}`);
    const [start] = claude.starts();
    expect(file === LOCAL ? start?.personal : start?.settings).toMatchObject({ disableAllHooks: true });
  });

  it('keeps the word of each settings file apart, since only a personal one undoes what the user set', async () => {
    const dir = await installed();
    writeFiles(dir, { [LOCAL]: '{ "disableAllHooks": false }' });
    const claude = standIn('runs');
    await look(dir);
    const [start] = claude.starts();
    expect(start?.personal).toEqual({ disableAllHooks: false });
    expect(start?.settings).not.toHaveProperty('disableAllHooks');
  });

  it('starts nothing where the hook was changed, and says so', async () => {
    const dir = await installed();
    edit(dir, START, (text) => `${text}\n// mine\n`);
    const claude = standIn('runs');
    const { rows } = await look(dir);
    expect(claude.starts()).toEqual([]);
    expect(said(rows).join('\n')).toContain('nothing was started');
    expect(said(rows).join('\n')).toContain(
      `info ${START} not tried, since this hook is not as we wrote it.`,
    );
  });

  it('starts nothing where claude is not on PATH or the setup cannot be read', async () => {
    const dir = await installed();
    stubEnv('PATH', realTemp());
    const { rows } = await look(dir);
    expect(said(rows)[0]).toBe('info - claude is not on PATH.');
    expect(rows[0]?.fix).toContain('in a shell where claude starts, run');
    const claude = standIn('runs');
    edit(dir, LOCK, () => '{');
    expect(said((await look(dir)).rows)[0]).toContain('the setup could not be read');
    expect(claude.starts()).toEqual([]);
  });

  it('is asked for: without the option only the version is', async () => {
    const dir = await installed();
    const claude = standIn('runs');
    await runDoctor(dir, [], { brand: BRAND, programs: programsFor(dir, 60_000) });
    expect(claude.starts().map(({ args }) => args)).toEqual([['--version']]);
  });

  it('needs a project that is set up, and goes with no badge', async () => {
    const claude = standIn('runs');
    const bare = await check(realTemp({ 'CLAUDE.md': 'Hello.\n' }), '--live');
    expect([bare.code, bare.stderr]).toEqual([1, expect.stringContaining('needs a project that is set up')]);
    const badge = await check(await installed(), '--live', '--badge');
    expect([badge.code, badge.stderr]).toEqual([1, expect.stringContaining('cannot be used with --badge')]);
    expect(claude.starts()).toEqual([]);
  });

  it('never leaves out a guard from what it could not try', async () => {
    const dir = await installed();
    standIn('runs');
    const { rows } = await look(dir);
    expect(rows.find(({ file }) => file === null)?.problem).toContain(path.basename(GUARD, '.mjs'));
  });
});
