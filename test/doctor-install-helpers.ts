import { cpSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, expect } from 'vitest';
import type { ClaudePlugins } from '../src/cli/compose-install.js';
import type { Session } from '../src/cli/context.js';
import { doctorInstall, type InstallReport } from '../src/cli/doctor-install.js';
import type { Programs } from '../src/cli/doctor-programs.js';
import { doctorView } from '../src/cli/doctor-view.js';
import { trackedFolders } from '../src/cli/git-state.js';
import { terminalOf } from '../src/cli/look/terminal.js';
import { BRAND } from '../src/core/brand.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { kitBlocks } from '../src/core/doctor/kit-fix.js';
import { contentHash } from '../src/core/hash.js';
import { type CommandReport, reportSchema } from '../src/core/report-schema.js';
import { fixtureCopy, git, realTemp, tempDir, writeFiles } from './helpers.js';
import { INFO, KIT, runInit } from './init-helpers.js';
import { edit } from './update-helpers.js';

export const LOCK = `${BRAND.stateDir}/lock.json`;
export const CONFIG = `${BRAND.stateDir}/config.json`;
export const SETTINGS = '.claude/settings.json';
export const GUARD = `${BRAND.hookDir}/guard-bash.mjs`;
export const WHY = '.claude/skills/why/SKILL.md';

/** The parts of a lock that a test changes. */
interface LockText {
  readonly files: Readonly<Record<string, object>>;
}

/** Changes the lock, as a commit could, since it is untrusted. */
export function editLock(dir: string, change: (lock: LockText) => object): void {
  edit(dir, LOCK, (text) => JSON.stringify(change(JSON.parse(text) as LockText)));
}

/** Records text as what the kit last wrote at a path, as a change that moves the lock along with a file does. */
export function vouch(dir: string, file: string, text: string): void {
  writeFiles(dir, { [file]: text });
  const base = contentHash(text);
  editLock(dir, (lock) => ({ ...lock, files: { ...lock.files, [file]: { ...lock.files[file], base } } }));
}

/** Changes the kit's block of AGENTS.md, and moves the lock's hash of it along. */
export function vouchRules(dir: string, change: (text: string) => string): void {
  edit(dir, 'AGENTS.md', change);
  const text = readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  const [block] = kitBlocks('AGENTS.md', text).filter(({ id }) => id === 'agent-rules');
  if (block === undefined) throw new Error('AGENTS.md lacks agent-rules');
  editLock(dir, (lock) => {
    const { blocks } = lock as unknown as { blocks: Record<string, Record<string, object>> };
    const own = blocks['AGENTS.md'];
    const entry = { ...own?.['agent-rules'], base: block.hash };
    return { ...lock, blocks: { ...blocks, 'AGENTS.md': { ...own, 'agent-rules': entry } } };
  });
}

/** Every path in a folder with its time and bytes, but for git's own. */
export function treeOf(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => !name.startsWith('.git/'))
    .map((name) => {
      const stats = lstatSync(path.join(dir, name));
      const text = stats.isFile() ? readFileSync(path.join(dir, name), 'base64') : '';
      return `${name} ${stats.isFile() ? String(stats.mtimeMs) : ''} ${text}`;
    });
}

/** What a test's install checks run with besides the project. */
export interface InstallSetup {
  readonly programs?: Partial<Programs>;
  /** The running kit's version, that of init by default. */
  readonly version?: string;
  readonly catalog?: typeof KIT;
  /** The install of a plugin in Claude Code's record; none by default. */
  readonly plugin?: ClaudePlugins['installed'];
  /** Called with the folders git is asked about. */
  readonly onTracked?: (folders: readonly string[]) => void;
}

/** Programs that all answer as they should, with each script whose self-test was asked for. */
export function calmPrograms(): Programs & { readonly tested: string[] } {
  const tested: string[] = [];
  return {
    tested,
    version: (name) => (name === 'node' ? '24.4.1' : '2.1.283'),
    selfTest: (script) => {
      tested.push(script);
      return 0;
    },
    starter: unused,
  };
}

function unused(): never {
  throw new Error('doctor must not use this');
}

// Any use of the home folder or of the list of tracked files throws, so no check may need either.
function sessionOf({ version, catalog, onTracked }: InstallSetup): Session {
  return {
    context: {
      output: { stdout: unused, stderr: unused },
      terminal: terminalOf({}),
      readInfo: unused,
      loadKit: unused,
      brand: BRAND,
      cwd: '/',
      home: undefined as unknown as string,
      interactive: false,
      prompter: { select: unused, confirm: unused, text: unused },
      gitState: unused,
      ignoredBy: unused,
      trackedFiles: unused,
      trackedFolders: (root, folders) => {
        onTracked?.(folders);
        return trackedFolders(root, folders);
      },
      programsFor: unused,
      pluginsFor: unused,
      specKitFor: unused,
    },
    info: { ...INFO, version: version ?? INFO.version },
    catalog: catalog ?? KIT,
    flags: () => ({}),
    finish: unused,
  };
}

/** What the install checks give for a project, with stand-ins for the programs they start. */
export function installAt(dir: string, setup: InstallSetup = {}): InstallReport {
  const rootReal = realpathSync.native(dir);
  const programs = { ...calmPrograms(), ...setup.programs };
  const view = doctorView(rootReal, realTemp());
  return doctorInstall(sessionOf(setup), {
    root: dir,
    rootReal,
    view,
    programs,
    installed: setup.plugin ?? (() => undefined),
  });
}

/** `id severity file:line` of each finding of the install checks. */
export function installRows(dir: string, setup: InstallSetup = {}): string[] {
  return installAt(dir, setup).findings.map(rowOf);
}

/** `id severity file:line` of a finding, as the checks give it or as a report holds it. */
export function rowOf({
  id,
  severity,
  file,
  line,
}: Pick<DoctorFinding, 'id' | 'severity' | 'file' | 'line'>): string {
  return `${id} ${severity} ${file ?? '-'}:${String(line ?? '-')}`;
}

type DoctorReport = Extract<CommandReport, { command: 'doctor' }>;

/** The one line `doctor --json` printed, checked against the published schema. */
export function reportOf(stdout: string): DoctorReport {
  expect(stdout.split('\n')).toHaveLength(2);
  const report = reportSchema.parse(JSON.parse(stdout));
  if (report.command !== 'doctor') throw new Error(`expected a doctor report, got ${report.command}`);
  return report;
}

/** `id severity file:line` of each error and warning in a report. */
export function serious({ findings }: DoctorReport): string[] {
  return findings.filter(({ severity }) => severity !== 'info').map(rowOf);
}

/** The one finding of a check; throws when it gave none or several. */
export function onlyFinding(dir: string, id: string, setup: InstallSetup = {}): DoctorFinding {
  const { findings } = installAt(dir, setup);
  const [found, ...more] = findings.filter((one) => one.id === id);
  if (found === undefined || more.length > 0) {
    throw new Error(`expected one ${id}, got: ${findings.map(rowOf).join(', ')}`);
  }
  return found;
}

let made: string | undefined;

afterAll(() => {
  if (made !== undefined) rmSync(made, { recursive: true, force: true });
  made = undefined;
});

async function template(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  await runInit(dir, ['--yes'], { brand: BRAND });
  git(dir, 'init', '-q');
  const kept = mkdtempSync(path.join(tmpdir(), `${BRAND.npmName}-installed-`));
  cpSync(dir, kept, { recursive: true });
  return kept;
}

/** A copy of examples/ts-app after init, in a git repository of its own; init runs once for each test file. */
export async function installed(): Promise<string> {
  made ??= await template();
  const dir = path.join(tempDir(), 'my project é');
  cpSync(made, dir, { recursive: true });
  return dir;
}
