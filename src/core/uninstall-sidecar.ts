import { parseBlocks } from './blocks-file.js';
import { uneditedSidecar, unwritableKitSidecar } from './blocks-sidecar.js';
import type { Brand } from './brand.js';
import { contentHash } from './hash.js';
import type { Lock } from './lock.js';
import { MCP_FILE, SETTINGS_FILE } from './manifest-schema.js';
import { isKitReject, rejectPath } from './merge3/reject-text.js';
import { snapshotPaths } from './plan.js';
import type { Ownable, Snapshot } from './plan-types.js';
import { sidecarPath } from './sidecar.js';
import { keeps, outcome, removes, type Uninstalled, UNINSTALL_REASONS as WHY } from './uninstall-outcome.js';

/** What judging a sidecar reads: the lock, the project as read, what the catalog could own, and the brand. */
export interface SidecarJob {
  readonly lock: Lock;
  readonly snapshot: Snapshot;
  readonly ownable: Ownable;
  readonly brand: Brand;
}

// init writes a sidecar beside a symlinked settings or MCP file, though the lock then records no entry there.
const JSON_FILES = [SETTINGS_FILE, MCP_FILE];

// A blocks sidecar is the kit's while it holds the pending version of each pending block.
// Beside a symlink or another path the kit never writes through, it holds the blocks alone.
function kitBlocksSidecar(job: SidecarJob, path: string, text: string): boolean {
  const blocks = job.lock.blocks.get(path);
  const current = job.snapshot.get(path);
  if (blocks === undefined || current === undefined) return false;
  const pending = [...blocks].filter(([, entry]) => entry.pending !== undefined);
  if (pending.length === 0 || !pending.every(([id]) => job.ownable(path, id))) return false;
  const judged = { path, lock: blocks, brand: job.brand };
  if (current.kind !== 'file') return unwritableKitSidecar(judged, text);
  return uneditedSidecar(judged, parseBlocks(path, current.content, job.brand), text);
}

// The pending hash comes from the untrusted lock, so the catalog must also say that the kit could own the path.
function kitSidecar(job: SidecarJob, path: string, text: string): boolean {
  const file = job.lock.files.get(path);
  if (file === undefined) return kitBlocksSidecar(job, path, text);
  return job.ownable(path) && file.pending !== undefined && contentHash(text) === file.pending;
}

function uninstallSidecar(job: SidecarJob, path: string, sidecar: string): Uninstalled {
  const into = outcome();
  const state = job.snapshot.get(sidecar);
  if (state?.kind === 'file' && kitSidecar(job, path, state.content)) {
    removes(into, { path: sidecar, reason: WHY.kitSidecar });
    into.content = null;
  } else {
    keeps(into, { path: sidecar, reason: WHY.sidecar });
  }
  return into;
}

// No lock vouches for a .rej file's content, so one the kit wrote stays, listed.
function keptReject(job: SidecarJob, path: string): [string, Uninstalled][] {
  const reject = rejectPath(path);
  const state = job.snapshot.get(reject);
  if (state?.kind !== 'file' || !isKitReject(path, state.content)) return [];
  const into = outcome();
  keeps(into, { path: reject, reason: WHY.reject });
  return [[reject, into]];
}

/**
 * Uninstall's verdict on each sidecar beside `paths` and beside the settings and MCP files (ADR-0014).
 * Only one that holds the pending kit version goes.
 * The lock records none for JSON files and `.rej` files, so those always stay.
 */
export function sidecarOutcomes(job: SidecarJob, paths: readonly string[]): [string, Uninstalled][] {
  return [...new Set([...paths, ...JSON_FILES])].flatMap((path): [string, Uninstalled][] => {
    const sidecar = sidecarPath(path, job.brand);
    const rejects = keptReject(job, path);
    return job.snapshot.has(sidecar)
      ? [[sidecar, uninstallSidecar(job, path, sidecar)], ...rejects]
      : rejects;
  });
}

/** What uninstall reads: each path the locks list and its sidecar, and the settings and MCP files with theirs. */
export function uninstallSnapshotPaths(locks: readonly Lock[], brand: Brand): string[] {
  const listed = snapshotPaths(new Map(), locks, brand);
  return [...new Set([...listed, ...JSON_FILES.flatMap((path) => [path, sidecarPath(path, brand)])])];
}
