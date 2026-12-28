import { cpSync } from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { git, REPO_ROOT } from '../helpers.js';
import { type InstalledKit, logged, type Ran, type Runner, type RunOptions } from './kit.js';
import { readSettings } from './user-edits.js';

const FAKE_TOKEN = `ghp_${'a'.repeat(36)}`;
// The git commands that read the local repository; any other program, or a git that could fetch, fails the test.
const LOCAL_GIT = ['check-ignore', 'config', 'ls-files', 'rev-parse', 'status'];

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

  kit(kit: InstalledKit, ...args: string[]): Promise<Ran> {
    this.scripts.push(kit.bin);
    return this.runner.node(kit.bin, args, this.options(this.stdin));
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

// A payload for each hook as Claude Code sends it, and what its answer must say, if anything.
const PAYLOADS: Readonly<Record<string, readonly [payload: object, says: string]>> = {
  'format-on-edit': [{ tool_name: 'Edit', tool_input: { file_path: 'docs/notes.txt' } }, ''],
  'guard-bash': [{ tool_name: 'Bash', tool_input: { command: 'git push --force origin main' } }, '"deny"'],
  'guard-secrets': [
    { tool_name: 'Write', tool_input: { file_path: 'src/a.ts', content: `const t = '${FAKE_TOKEN}';\n` } },
    '"deny"',
  ],
  'memory-stop': [{ stop_hook_active: false }, ''],
  'pre-compact': [{ trigger: 'manual' }, ''],
  'session-start': [{ source: 'startup' }, 'additionalContext'],
  'stop-check': [{ stop_hook_active: false }, ''],
};

/**
 * Checks an install where Claude Code would use it: each registered hook passes its self-test and answers a payload.
 * TODO(#42): once the CLI has doctor, run it here too, with no error after init and exactly the expected IDs after
 * the user's edits and the update; {@link checkOffline} and the closed-stdin run then cover it like the others.
 */
export async function checkInstall(project: Project, hooks: readonly string[]): Promise<void> {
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
  return /^git(?:\.exe)?$/i.test(path.basename(program)) && LOCAL_GIT.includes(command ?? '');
}

/** Checks that the stub was loaded into every run, that none reached for the network and that only local git ran. */
export function checkOffline(project: Project): void {
  const entries = logged(project.log);
  const starts = entries.filter((entry) => entry.kind === 'start').map((entry) => entry.what);
  expect(starts).toEqual(project.scripts);
  expect(entries.filter((entry) => entry.kind === 'network')).toEqual([]);
  const programs = entries.flatMap((entry) => (entry.kind === 'program' ? [entry.what] : []));
  expect(programs.filter((program) => !isLocalGit(program))).toEqual([]);
}
