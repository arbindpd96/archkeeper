import { readdirSync } from 'node:fs';
import type { Brand, SlugNames } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { UsageError } from '../core/errors.js';
import { exactHash } from '../core/hash.js';
import { currentName, legacyNames } from '../core/legacy.js';
import { type Lock, lockFilePath } from '../core/lock.js';
import { pathSafetyProblem } from '../core/path-safety.js';
import type { Plan } from '../core/plan.js';
import type { PlanOp } from '../core/plan-types.js';
import { sidecarPath } from '../core/sidecar.js';
import { compareText } from '../core/text.js';
import { confinedPath, lstatOrUndefined } from './project-files.js';

const SOURCE = 'read for an install under an earlier name';
const STATE_FILES = ['config.json', 'lock.json'];

/** Why update leaves a file of a legacy install where it is, as a row of its plan says (ADR-0012). */
export const LEFT_REASONS = {
  sidecar:
    "a sidecar of the kit's earlier name, edited or with its new name taken, so it stays; review it, then delete it",
  file: "the kit did not write it, so it stays in the folder of the kit's earlier name",
} as const;

/** The state folder update reads (ADR-0012): the current one, else the first legacy one with a lock or a config. */
export interface StateFolder {
  /** The brand with the names of the folder read, its own or a legacy slug's, to read that config, lock and blobs. */
  readonly reading: Brand;
  /** The legacy slug's names while the project's state is under one, which update moves to the current names. */
  readonly legacy: SlugNames | undefined;
  /** The legacy state folders that hold a lock or a config too, which update lists and leaves alone. */
  readonly ignored: readonly string[];
}

/** What update read from the state folder, as a legacy install's plan needs it. */
export interface StateRead {
  readonly folder: StateFolder;
  readonly existing: { readonly text: string };
  /** The sha256 of the lock as read, or null when there was none. */
  readonly hash: string | null;
}

function holdsState(rootReal: string, stateDir: string): boolean {
  return STATE_FILES.some(
    (name) => lstatOrUndefined(confinedPath(rootReal, `${stateDir}/${name}`, SOURCE)) !== undefined,
  );
}

/**
 * Where update reads the kit's state (ADR-0012): the current state folder while it holds a lock or a config, else the
 * first legacy one that does, whose names the brand then takes for reading; any other legacy state folder with a
 * lock or a config is listed, to be left alone.
 */
export function stateFolder(rootReal: string, brand: Brand): StateFolder {
  const held = legacyNames(brand).filter((names) => holdsState(rootReal, names.stateDir));
  const [legacy, ...others] = held;
  if (legacy === undefined || holdsState(rootReal, brand.stateDir)) {
    return { reading: brand, legacy: undefined, ignored: held.map((names) => names.stateDir) };
  }
  return { reading: { ...brand, ...legacy }, legacy, ignored: others.map((names) => names.stateDir) };
}

/** Refuses `--restore` while the kit's state is under a legacy slug, which a plain update moves first (ADR-0012). */
export function refuseLegacyRestore(folder: StateFolder): void {
  if (folder.legacy === undefined) return;
  throw new UsageError({
    file: '--restore',
    location: '',
    problem: `cannot run while the kit's state is in ${folder.legacy.stateDir}, under the kit's earlier name`,
    hint: 'run update first, which moves the install to the current names, then update --restore <path>',
  });
}

// Regular files only, at paths the kit may write; a symlink is never followed or moved.
function filesIn(rootReal: string, folder: string): string[] {
  const absolute = confinedPath(rootReal, folder, SOURCE);
  if (lstatOrUndefined(absolute)?.isDirectory() !== true) return [];
  return readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
    const child = `${folder}/${entry.name}`;
    if (pathSafetyProblem(child) !== undefined) return [];
    if (entry.isDirectory()) return filesIn(rootReal, child);
    return entry.isFile() ? [child] : [];
  });
}

/** Every regular file in a legacy slug's state, hook and rules folders, which the migration moves or leaves. */
export function legacyFolderFiles(rootReal: string, legacy: SlugNames): string[] {
  const folders = [legacy.stateDir, legacy.hookDir, legacy.rulesDir];
  return folders.flatMap((folder) => filesIn(rootReal, folder)).sort(compareText);
}

/**
 * What a legacy install's plan reads besides a plan's own paths: for each file or blocks path of the lock, its legacy
 * sidecar, and its current name with that name's sidecar, so nothing moves onto a file that is in the way.
 */
export function legacyPaths(locks: readonly Lock[], legacy: SlugNames, brand: Brand): string[] {
  return locks
    .flatMap((lock) => [...lock.files.keys(), ...lock.blocks.keys()])
    .flatMap((path) => {
      const current = currentName(path, brand);
      return [`${path}${legacy.sidecarSuffix}`, current, sidecarPath(current, brand)];
    });
}

function leftOp(path: string, brand: Brand): PlanOp {
  const sidecar = legacyNames(brand).some((names) => path.endsWith(names.sidecarSuffix));
  return { kind: 'skip', path, reason: sidecar ? LEFT_REASONS.sidecar : LEFT_REASONS.file };
}

// When update writes the config anew, the legacy one goes, rather than moving onto it.
function writtenConfig(plan: Plan, from: string, to: string): Plan {
  if (!plan.writes.has(to)) return plan;
  const reason = `the kit's version of it is at ${to} now`;
  return {
    ...plan,
    ops: plan.ops.map((op) => (op.kind === 'delete' && op.path === from ? { ...op, reason } : op)),
    moves: plan.moves.filter((move) => move.from !== from),
    writes: new Map(plan.writes).set(from, null),
  };
}

/**
 * The plan with a skip row for each file a legacy install leaves where it is, and, while the state is under a
 * legacy slug, the lock and config expected as read at their legacy paths with nothing yet at the current ones; when
 * update writes the config anew, the legacy one is deleted rather than moved (ADR-0012).
 */
export function withLegacyState(plan: Plan, left: readonly string[], read: StateRead, brand: Brand): Plan {
  const ops = [...plan.ops, ...left.map((path) => leftOp(path, brand))];
  const { legacy, reading } = read.folder;
  if (legacy === undefined) return { ...plan, ops };
  const [from, to] = [configPath(reading), configPath(brand)];
  const expected = new Map(plan.expected)
    .set(lockFilePath(reading), read.hash)
    .set(lockFilePath(brand), null)
    .set(from, exactHash(read.existing.text));
  if (plan.writes.has(to)) expected.set(to, null);
  return writtenConfig({ ...plan, ops, expected }, from, to);
}
