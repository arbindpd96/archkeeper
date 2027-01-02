import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { tightenTarball } from '../../scripts/tight-tarball.mjs';
import { BRAND } from '../../src/core/brand.js';
import { withEnv } from '../helpers.js';

const OVERLAY = path.join(import.meta.dirname, 'fixtures/kit-next');
const STUB = pathToFileURL(path.join(import.meta.dirname, 'network-stub.mjs')).href;
const RUN_TIMEOUT_MS = 60_000;

/** How a run ended and how long it took. */
export interface Ran {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly ms: number;
}

/** What the stub logged: a Node.js it was loaded into, a refused network call or a program started. */
export type Logged =
  | { readonly kind: 'start' | 'network'; readonly what: string }
  | { readonly kind: 'program'; readonly what: readonly string[] };

/**
 * How to run a script. With `stdin`, a pipe gives that text and ends.
 * Without it the script gets the null device, which Node.js puts in the place of a closed stdin anyway.
 */
export interface RunOptions {
  readonly cwd: string;
  readonly log: string;
  readonly stdin?: string;
  readonly env?: NodeJS.ProcessEnv;
}

/** A packed kit tarball. */
export interface Packed {
  readonly tarball: string;
  readonly bytes: number;
}

/** A kit installed from its tarball: the package folder, its version and the file its bin runs. */
export interface InstalledKit {
  readonly folder: string;
  readonly version: string;
  readonly bin: string;
}

interface PackageJson {
  version: string;
  bin: Record<string, string>;
}

interface Manifest {
  files: { from?: string; to: string }[];
  hooks: { script: string }[];
  retired?: string[];
}

interface Overlay {
  readonly append: Readonly<Record<string, string>>;
  readonly addFiles: Readonly<Record<string, Manifest['files']>>;
  readonly retireFiles: Readonly<Record<string, readonly string[]>>;
  readonly retireHooks: Readonly<Record<string, readonly string[]>>;
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file: string, value: unknown): void => {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};

/** The program that stands in for Claude Code in `work`, where doctor asks `claude` its version. */
export function claudeStandIn(work: string): string {
  return path.join(work, 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude');
}

// Windows starts no script by itself, so a copy of Node.js, which also prints its version, stands in there.
function makeClaudeStandIn(work: string): void {
  const file = claudeStandIn(work);
  mkdirSync(path.dirname(file), { recursive: true });
  if (process.platform === 'win32') copyFileSync(process.execPath, file);
  else writeFileSync(file, '#!/bin/sh\necho "99.0.0 (Claude Code)"\n', { mode: 0o755 });
}

/**
 * The environment of every run: a home folder of its own under `work`, and no token or setting of the caller's.
 * PATH finds the stand-in `claude` first, and every Node.js loads the network stub, which logs to `log`.
 */
function isolatedEnv(work: string, log: string): NodeJS.ProcessEnv {
  const home = path.join(work, 'home');
  const folders = [path.dirname(claudeStandIn(work)), path.dirname(process.execPath), process.env.PATH ?? ''];
  const inherited = withEnv({ PATH: folders.join(path.delimiter) });
  const kept = Object.entries(inherited).filter(
    ([name]) => !/^(npm|github)_|token|secret|^claude/i.test(name),
  );
  return {
    ...Object.fromEntries(kept),
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, '.config'),
    GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    npm_config_cache: path.join(work, 'npm-cache'),
    npm_config_userconfig: path.join(home, '.npmrc'),
    NODE_OPTIONS: `--import=${STUB}`,
    KIT_E2E_LOG: log,
  };
}

/** The runs of one test session: every process they start is isolated under `work`. */
export class Runner {
  readonly work: string;

  constructor(work: string) {
    this.work = work;
    mkdirSync(path.join(work, 'home'), { recursive: true });
    makeClaudeStandIn(work);
  }

  /** Runs a script with Node.js, without a shell. */
  node(script: string, args: readonly string[], options: RunOptions): Promise<Ran> {
    return this.program(process.execPath, [script, ...args], options);
  }

  /** Starts any program without a shell, for a caller that answers it while it runs. */
  start(
    file: string,
    args: readonly string[],
    { cwd, log, env }: RunOptions,
  ): ChildProcessWithoutNullStreams {
    return spawn(file, args, { cwd, env: { ...isolatedEnv(this.work, log), ...env } });
  }

  /** Runs any program, without a shell. */
  program(file: string, args: readonly string[], options: RunOptions): Promise<Ran> {
    const { cwd, log, stdin, env } = options;
    return new Promise((resolve, reject) => {
      const start = performance.now();
      const child = spawn(file, args, {
        cwd,
        env: { ...isolatedEnv(this.work, log), ...env },
        stdio: [stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        timeout: RUN_TIMEOUT_MS,
      });
      let stdout = '';
      let stderr = '';
      child.stdout?.setEncoding('utf8').on('data', (text: string) => (stdout += text));
      child.stderr?.setEncoding('utf8').on('data', (text: string) => (stderr += text));
      // A hook may answer and exit before it reads its input, which then breaks the pipe.
      child.stdin?.on('error', () => undefined).end(stdin);
      child.on('error', reject);
      child.on('close', (code) => {
        resolve({ code, stdout, stderr, ms: performance.now() - start });
      });
    });
  }

  /** Packs the package in `folder` as a release does. */
  async pack(folder: string): Promise<Packed> {
    // npm 10 runs `prepare` even with `--ignore-scripts` and prints its output before the JSON.
    // So the tarball gets a folder of its own, and npm's output is not read.
    const destination = mkdtempSync(path.join(this.work, 'tarball-'));
    await this.npm(['pack', '--ignore-scripts', '--pack-destination', destination], folder);
    const [name, ...more] = readdirSync(destination);
    if (name === undefined || more.length > 0) {
      throw new Error(`npm pack left no single file in ${destination}`);
    }
    const tarball = path.join(destination, name);
    return { tarball, bytes: tightenTarball(tarball).size };
  }

  /** Installs a tarball into the new folder `name`, offline, from an empty npm cache and without its scripts. */
  async install(tarball: string, name: string): Promise<InstalledKit> {
    const project = path.join(this.work, name);
    mkdirSync(project);
    writeJson(path.join(project, 'package.json'), { name: 'e2e', private: true });
    const options = ['--offline', '--ignore-scripts', '--no-audit', '--no-fund'];
    await this.npm(['install', ...options, tarball], project);
    const folder = path.join(project, 'node_modules', BRAND.npmName);
    const { version, bin } = readJson(path.join(folder, 'package.json')) as PackageJson;
    return { folder, version, bin: path.join(folder, bin[BRAND.binName] ?? '') };
  }

  /** The npm that runs the tests, through Node.js, so that no shell reads a path with a space. */
  private async npm(args: readonly string[], cwd: string): Promise<string> {
    const cli = process.env.npm_execpath;
    if (cli === undefined) throw new Error('Run the end-to-end tests with: npm run e2e');
    const run = await this.node(cli, args, { cwd, log: this.npmLog });
    if (run.code !== 0) throw new Error(`npm ${args.join(' ')} exited ${String(run.code)}:\n${run.stderr}`);
    return run.stdout;
  }

  /** Where npm's own runs log, apart from the kit's. */
  get npmLog(): string {
    return path.join(this.work, 'npm.log');
  }
}

/** What the stub logged to `log`, in order. */
export function logged(log: string): Logged[] {
  if (!existsSync(log)) return [];
  const lines = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  return lines.map((line) => JSON.parse(line) as Logged);
}

function editManifest(folder: string, module: string, change: (manifest: Manifest) => void): void {
  const file = path.join(folder, 'modules', module, 'module.json');
  const manifest = readJson(file) as Manifest;
  change(manifest);
  writeJson(file, manifest);
}

/** Takes every entry `matches` finds out of a manifest list, and fails when there is none. */
function takeAll<T>(list: T[], matches: (entry: T) => boolean, what: string): T[] {
  const taken = list.filter(matches);
  if (taken.length === 0) {
    throw new Error(`fixtures/kit-next retires ${what}, which this kit does not have.`);
  }
  for (const entry of taken) list.splice(list.indexOf(entry), 1);
  return taken;
}

function retire(folder: string, overlay: Overlay): void {
  for (const [module, templates] of Object.entries(overlay.retireFiles)) {
    for (const template of templates) {
      editManifest(folder, module, (manifest) => {
        const taken = takeAll(manifest.files, (file) => file.from === template, template);
        manifest.retired = [...(manifest.retired ?? []), ...taken.map(({ to }) => to)];
      });
      rmSync(path.join(folder, 'modules', module, 'files', template));
    }
  }
  for (const [module, hooks] of Object.entries(overlay.retireHooks)) {
    for (const hook of hooks) {
      const script = `dist/hooks/${hook}.mjs`;
      editManifest(folder, module, (manifest) => {
        takeAll(manifest.hooks, (entry) => entry.script === script, script);
        manifest.retired = [...(manifest.retired ?? []), `{{brand.hookDir}}/${hook}.mjs`];
      });
      rmSync(path.join(folder, script));
    }
  }
}

/** The minor version after `version`, which every version of this kit is older than. */
function nextVersion(version: string): string {
  const [major = '0', minor = '0'] = version.split('.');
  return `${major}.${String(Number(minor) + 1)}.0`;
}

/** Copies the installed package to `folder` as the version after `old`, since a kit refuses a project of a newer one. */
export function makeKitAfter(old: InstalledKit, kit: InstalledKit, folder: string): void {
  cpSync(kit.folder, folder, { recursive: true });
  const manifest = path.join(folder, 'package.json');
  writeJson(manifest, { ...(readJson(manifest) as PackageJson), version: nextVersion(old.version) });
}

/**
 * Makes the next kit version in `folder`: a copy of the installed package with `fixtures/kit-next` laid over it.
 * That changes templates and a hook, adds a file, and retires a skill and a hook.
 */
export function makeKitNext(kit: InstalledKit, folder: string): void {
  cpSync(kit.folder, folder, { recursive: true });
  cpSync(path.join(OVERLAY, 'files'), folder, { recursive: true });
  const overlay = readJson(path.join(OVERLAY, 'overlay.json')) as Overlay;
  for (const [file, text] of Object.entries(overlay.append)) {
    if (!existsSync(path.join(folder, file))) throw new Error(`fixtures/kit-next changes ${file}, now gone.`);
    appendFileSync(path.join(folder, file), text);
  }
  for (const [module, files] of Object.entries(overlay.addFiles)) {
    editManifest(folder, module, (manifest) => manifest.files.push(...files));
  }
  retire(folder, overlay);
  const manifest = path.join(folder, 'package.json');
  writeJson(manifest, { ...(readJson(manifest) as PackageJson), version: nextVersion(kit.version) });
}
