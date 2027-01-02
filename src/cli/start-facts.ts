import { realpathSync } from 'node:fs';
import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { detectStack } from '../core/detect.js';
import { parseJson } from '../core/json.js';
import { type Lock, lockFilePath } from '../core/lock.js';
import { pendingSidecars } from '../core/plan-summary.js';
import { LANGUAGE_NAMES, recordOf } from '../core/stack-profile.js';
import { compareVersions, SEMVER } from '../core/version.js';
import type { Session } from './context.js';
import type { GitState } from './git-state.js';
import { previousLock } from './install.js';
import { readExistingConfig } from './project-config.js';
import { confinedPath, lstatOrUndefined, readConfined } from './project-files.js';
import { isFolder, projectRoot, sharedRootProblem } from './project-root.js';
import { projectView } from './project-view.js';
import { stateFolder } from './update-legacy.js';

/** A project that is not set up yet. */
export interface NewProject {
  readonly kind: 'new';
  /** Its languages and package managers, by name. */
  readonly stack: readonly string[];
  readonly tools: readonly string[];
  readonly git: GitState;
}

/** A project that is set up, as its config and its lock say. */
export interface KnownProject {
  readonly kind: 'known';
  readonly folder: string;
  readonly size: string;
  /** What its lock says; undefined without a lock that can be read. */
  readonly written: WrittenSetup | undefined;
}

/** What the last setup or update left. */
export interface WrittenSetup {
  readonly version: string;
  readonly on: readonly string[];
  readonly off: readonly string[];
  /** How many files wait beside one of the person's own for a decision. */
  readonly waiting: number;
}

/** A project that a newer version set up, which this one must leave alone. */
export interface NewerProject {
  readonly kind: 'newer';
  readonly folder: string;
  readonly version: string;
}

/** A folder above every project, such as the home folder, and why it is none itself. */
export interface SharedFolder {
  readonly kind: 'shared';
  readonly problem: string;
}

/** What the start screen knows about the folder it opens in. */
export type StartFacts = NewProject | KnownProject | NewerProject | SharedFolder;

const SOURCE = 'read for the start screen';

/** Reads what the start screen shows: config, lock and manifests, and git's state; it checks and writes nothing. */
export function startFacts({ context, info, catalog, flags }: Session): StartFacts {
  const { brand, home } = context;
  const { cwd } = flags();
  const asked = path.resolve(context.cwd, cwd ?? '.');
  const problem = isFolder(asked) ? sharedRootProblem(realpathSync.native(asked), home) : undefined;
  if (problem !== undefined) return { kind: 'shared', problem };
  const [root, rootReal] = projectRoot(context, cwd, brand.binName);
  const { reading } = stateFolder(rootReal, brand);
  const writer = writerOf(rootReal, reading);
  const folder = path.basename(root);
  if (writer !== undefined && compareVersions(writer, info.version) > 0) {
    return { kind: 'newer', folder, version: writer };
  }
  const existing = readExistingConfig(rootReal, reading);
  if (existing === undefined) return newProject(rootReal, context.gitState(root));
  const lock = previousLock(rootReal, { name: brand.npmName, version: info.version }, reading);
  const written = lock === undefined ? undefined : writtenSetup(lock, [...catalog.modules.keys()]);
  const waiting = lock === undefined ? 0 : waitingFiles(rootReal, lock, reading);
  return {
    kind: 'known',
    folder,
    size: existing.config.preset,
    written: written === undefined ? undefined : { ...written, waiting },
  };
}

function writtenSetup({ kit, modules }: Lock, all: readonly string[]): Omit<WrittenSetup, 'waiting'> {
  const isOn = (id: string): boolean => modules.includes(id);
  return { version: kit.version, on: all.filter(isOn), off: all.filter((id) => !isOn(id)) };
}

// Read on its own, since a lock or config of a newer version may have a format that this one refuses.
function writerOf(rootReal: string, brand: Brand): string | undefined {
  const state = readConfined(rootReal, lockFilePath(brand), SOURCE);
  const parsed = state?.kind === 'file' ? parseJson(state.content) : undefined;
  const version = parsed?.ok === true ? recordOf(recordOf(parsed.value)?.kit)?.version : undefined;
  return typeof version === 'string' && SEMVER.test(version) ? version : undefined;
}

function newProject(rootReal: string, git: GitState): NewProject {
  const { languages, packageManager, pythonManager, tools } = detectStack(projectView(rootReal));
  const managers = languages.length === 0 ? [] : [packageManager, pythonManager];
  return {
    kind: 'new',
    stack: [
      ...languages.map((language) => LANGUAGE_NAMES[language]),
      ...managers.filter((name) => name !== null),
    ],
    tools: [...new Set(Object.values(tools).flat())],
    git,
  };
}

function waitingFiles(rootReal: string, lock: Lock, brand: Brand): number {
  return pendingSidecars({ ops: [], lock }, brand).filter(
    (file) => lstatOrUndefined(confinedPath(rootReal, file, SOURCE)) !== undefined,
  ).length;
}
