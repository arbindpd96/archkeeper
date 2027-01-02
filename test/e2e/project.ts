import { cpSync } from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { type CommandReport, reportSchema } from '../../src/core/report-schema.js';
import { git, REPO_ROOT } from '../helpers.js';
import { claudeStandIn, type InstalledKit, logged, type Ran, type Runner, type RunOptions } from './kit.js';
import type { Driven, Plan } from './terminal-run.js';
import { changesBetween, readSettings, snapshot } from './user-edits.js';
import { bridge, play } from './windows-terminal.js';

/** The report `doctor --json` prints. */
export type DoctorReport = Extract<CommandReport, { command: 'doctor' }>;

const FAKE_TOKEN = `ghp_${'a'.repeat(36)}`;
// The git commands that read the local repository; a git that could fetch fails the test.
const LOCAL_GIT = [
  'check-ignore',
  'config',
  'diff',
  'log',
  'ls-files',
  'ls-tree',
  'rev-parse',
  'status',
  'version',
];

/** A committed copy of an example under a path with a space and an accent, whose every run is logged. */
export class Project {
  readonly dir: string;
  readonly log: string;
  readonly scripts: string[] = [];
  private readonly runner: Runner;
  private readonly stdin: string | undefined;

  constructor(runner: Runner, name: string, fixture: string, stdin?: string) {
    this.runner = runner;
    this.dir = path.join(runner.work, 'my project é', name, fixture);
    this.log = path.join(runner.work, `${name}-${fixture}.log`);
    this.stdin = stdin;
    cpSync(path.join(REPO_ROOT, 'examples', fixture), this.dir, { recursive: true });
    git(this.dir, 'init', '-q', '-b', 'main');
    git(this.dir, 'add', '-A');
    git(this.dir, 'commit', '-q', '-m', 'Start');
  }

  get work(): string {
    return this.runner.work;
  }

  kit(kit: InstalledKit, ...args: string[]): Promise<Ran> {
    this.scripts.push(kit.bin);
    return this.runner.node(kit.bin, args, this.options(this.stdin));
  }

  /** Runs a Python script that starts the kit by itself, and `env` beside the project's own. */
  python(kit: InstalledKit, script: string, args: readonly string[], env: NodeJS.ProcessEnv): Promise<Ran> {
    this.scripts.push(kit.bin);
    const options = this.options(undefined);
    return this.runner.program('python3', [script, ...args], { ...options, env: { ...options.env, ...env } });
  }

  /** Runs a command line that starts the kit in Windows' own pseudo-console, and `env` beside the project's own. */
  inConsole(kit: InstalledKit, line: string, plan: Plan, env: NodeJS.ProcessEnv): Promise<Driven> {
    this.scripts.push(kit.bin);
    const options = this.options(undefined);
    const [file, args] = bridge(line, plan);
    return play(this.runner.start(file, args, { ...options, env: { ...options.env, ...env } }), plan);
  }

  hook(script: string, args: readonly string[], payload?: object): Promise<Ran> {
    this.scripts.push(script);
    const stdin = payload === undefined ? '' : JSON.stringify(payload);
    return this.runner.node(script, args, this.options(stdin));
  }

  private options(stdin: string | undefined): RunOptions {
    const env = { CLAUDE_PROJECT_DIR: this.dir };
    return { cwd: this.dir, log: this.log, env, ...(stdin === undefined ? {} : { stdin }) };
  }
}

interface Registration {
  readonly event: string;
  readonly script: string;
}

interface Group {
  readonly hooks: readonly { readonly command: string; readonly args?: readonly string[] }[];
}

/** The kit's hooks as settings.json registers them, each script where Claude Code would find it. */
function registrations(dir: string): Registration[] {
  const hooks = readSettings(dir).hooks as Record<string, readonly Group[]>;
  return Object.entries(hooks).flatMap(([event, groups]) =>
    groups
      .flatMap((group) => group.hooks)
      .filter((hook) => hook.command === 'node' && hook.args?.[0]?.includes(BRAND.hookDir))
      .map((hook) => ({
        event,
        script: path.resolve(hook.args?.[0]?.replace('${CLAUDE_PROJECT_DIR}', dir) ?? ''),
      })),
  );
}

const SMALL_HOOKS = [
  'guard-bash',
  'guard-secrets',
  'pre-compact',
  'pre-compact',
  'session-start',
  'turn-checks',
  'turn-checks',
  'turn-checks',
];

/** The hooks each preset installs where a formatter is found, by name, once for each event they are on. */
export const PRESET_HOOKS = {
  small: SMALL_HOOKS,
  medium: ['format-on-edit', ...SMALL_HOOKS],
  full: ['duplicates', 'duplicates', 'format-on-edit', ...SMALL_HOOKS],
} as const satisfies Readonly<Record<string, readonly string[]>>;

/** A payload for each hook as Claude Code sends it, and what its answer must say, if anything. */
export const PAYLOADS: Readonly<Record<string, readonly [payload: object, says: string]>> = {
  duplicates: [
    {
      tool_name: 'Write',
      tool_input: { file_path: 'src/greet.ts', content: 'export function greet() {}\n' },
    },
    '',
  ],
  'format-on-edit': [{ tool_name: 'Edit', tool_input: { file_path: 'docs/notes.txt' } }, ''],
  'guard-bash': [{ tool_name: 'Bash', tool_input: { command: 'git push --force origin main' } }, '"deny"'],
  'guard-secrets': [
    { tool_name: 'Write', tool_input: { file_path: 'src/a.ts', content: `const t = '${FAKE_TOKEN}';\n` } },
    '"deny"',
  ],
  'pre-compact': [{ trigger: 'manual' }, ''],
  'session-start': [{ source: 'startup' }, 'additionalContext'],
  'turn-checks': [{ hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'Done.' }, ''],
};

function startsOf(project: Project): string[] {
  return logged(project.log).flatMap((entry) => (entry.kind === 'start' ? [entry.what] : []));
}

// All of doctor's self-tests share 10 seconds, which a busy machine can use up before the last one ends.
// So doctor gets a second try then. A hook that really hangs fails that one too.
async function finishedDoctor(project: Project, kit: InstalledKit): Promise<Ran> {
  const before = startsOf(project).length;
  let ran = await project.kit(kit, 'doctor', '--json');
  if (/did not finish its self-test|could not test the hooks that need it/.test(ran.stdout)) {
    // The first try may not have started every self-test, so only those it did start are expected in the log.
    const [, ...selfTests] = startsOf(project).slice(before);
    project.scripts.push(...selfTests);
    ran = await project.kit(kit, 'doctor', '--json');
  }
  project.scripts.push(...new Set(registrations(project.dir).map(({ script }) => script)));
  return ran;
}

/**
 * Runs an installed kit's doctor, which must write nothing and find exactly `expected`, each as its ID and file.
 * The unit tests cover severities and wording.
 */
export async function checkDoctor(
  project: Project,
  kit: InstalledKit,
  expected: readonly string[],
): Promise<DoctorReport> {
  const before = snapshot(project.dir);
  const ran = await finishedDoctor(project, kit);
  expect(ran.stderr).toBe('');
  const report = reportSchema.parse(JSON.parse(ran.stdout));
  if (report.command !== 'doctor') throw new Error(`expected a doctor report, got ${report.command}`);
  const found = report.findings.map(({ id, file }) => (file === null ? id : `${id} ${file}`));
  expect(found.toSorted(), ran.stdout).toEqual(expected.toSorted());
  expect([ran.code, report.exitCode]).toEqual(errorsIn(report).length > 0 ? [1, 1] : [0, 0]);
  expect(changesBetween(before, snapshot(project.dir))).toEqual({ added: [], changed: [], removed: [] });
  return report;
}

/** The IDs of the errors doctor found. */
export function errorsIn(report: DoctorReport): string[] {
  return report.findings.filter(({ severity }) => severity === 'error').map(({ id }) => id);
}

/** Checks an install where Claude Code would use it: each registered hook passes its self-test and answers a payload. */
export async function checkHooks(project: Project, hooks: readonly string[]): Promise<void> {
  const registered = registrations(project.dir);
  const names = registered.map(({ script }) => path.basename(script, '.mjs'));
  expect(names.toSorted()).toEqual([...hooks]);
  for (const [index, { event, script }] of registered.entries()) {
    const name = names[index] ?? '';
    const tested = await project.hook(script, ['--self-test']);
    expect(tested, `${name} --self-test`).toMatchObject({ code: 0, stderr: '' });
    const [payload, says] = PAYLOADS[name] ?? [{}, ''];
    const answered = await project.hook(script, [], { hook_event_name: event, ...payload });
    expect(answered.code, `${name}: ${answered.stderr}`).toBe(0);
    expect(answered.stdout, name).toContain(says);
  }
}

function isLocalGit([program = '', ...args]: readonly string[]): boolean {
  const command = args.find((arg, index) => !arg.startsWith('-') && args[index - 1] !== '-c');
  const isLocal = command === undefined ? args.at(-1) === '--version' : LOCAL_GIT.includes(command);
  return /^git(?:\.exe)?$/i.test(path.basename(program)) && isLocal;
}

/**
 * Checks that no run reached for the network, and that none started a program it should not.
 * The stub must have been loaded into every run, or an empty log would prove nothing.
 */
export function checkOffline(project: Project): void {
  const entries = logged(project.log);
  expect(startsOf(project).toSorted()).toEqual(project.scripts.toSorted());
  expect(entries.filter((entry) => entry.kind === 'network')).toEqual([]);
  const allowed = (program: readonly string[]): boolean => {
    const [file, script = '', ...rest] = program;
    const isSelfTest =
      file === process.execPath && project.scripts.includes(script) && rest.join(' ') === '--self-test';
    const asksVersion = file === claudeStandIn(project.work) && script === '--version' && rest.length === 0;
    return isLocalGit(program) || isSelfTest || asksVersion;
  };
  const programs = entries.flatMap((entry) => (entry.kind === 'program' ? [entry.what] : []));
  expect(programs.filter((program) => !allowed(program))).toEqual([]);
}
