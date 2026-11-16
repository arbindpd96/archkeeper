import { blocksText, importChange, withoutBlocks } from './block-removal.js';
import { blockParts, type BlocksFile, parseBlocks } from './blocks-file.js';
import { uneditedSidecar } from './blocks-plan.js';
import { BRAND, type Brand } from './brand.js';
import { contentHash } from './hash.js';
import { entryKey } from './json-keys.js';
import { type BlockEntry, emptyLock, type FileEntry, type Lock, lockFilePath } from './lock.js';
import { SETTINGS_FILE } from './manifest-schema.js';
import { scriptRegistrations } from './ownable.js';
import { assertPlannable, type Plan, stateHash } from './plan.js';
import type { Ownable, Snapshot } from './plan-types.js';
import { sidecarPath } from './sidecar.js';
import { compareText } from './text.js';
import { uninstallJson } from './uninstall-json.js';
import {
  emptied,
  keeps,
  type Kept,
  outcome,
  removes,
  skips,
  type Uninstalled,
  UNINSTALL_REASONS as WHY,
  unreadable,
} from './uninstall-outcome.js';

/** What uninstall plans from: the lock, the project as read, and the files of the state and kit folders. */
export interface UninstallInput {
  readonly lock: Lock;
  /** Each path the lock lists, and its sidecar, as read. */
  readonly snapshot: Snapshot;
  /** Every regular file of the state folder; all go but the backups, `local/.gitignore` and the lock, which goes last. */
  readonly state: readonly string[];
  /** Every regular file of the folders {@link kitFolders} names, so one the user added there is listed. */
  readonly folders: readonly string[];
}

/** What uninstall may remove and how far it goes. */
export interface UninstallContext {
  /** What the kit could own: `catalogOwnable` of every module of the catalog (ADR-0014). */
  readonly ownable: Ownable;
  readonly brand?: Brand;
  /** Also remove the kit files, blocks and entries the user changed, never a doc or a file the kit never wrote. */
  readonly force?: boolean;
}

/** An uninstall plan: deletes and edits, no lock to write, since the apply deletes it last, and what stays, with why. */
export interface UninstallPlan extends Omit<Plan, 'lockText'> {
  readonly lockText: null;
  readonly kept: readonly Kept[];
}

interface Job {
  readonly input: UninstallInput;
  readonly ownable: Ownable;
  readonly brand: Brand;
  readonly force: boolean;
}

type Verdict = readonly [act: typeof removes, reason: string];

function fileVerdict(
  job: Job,
  path: string,
  entry: FileEntry,
  registered: (script: string) => boolean,
): Verdict {
  const state = job.input.snapshot.get(path);
  if (!job.ownable(path)) return [keeps, WHY.left];
  if (state === undefined) return [skips, WHY.gone];
  if (state.kind !== 'file') return [keeps, state.kind === 'symlink' ? WHY.symlink : WHY.other];
  if (registered(path)) return [keeps, WHY.registered];
  if (entry.base === null) return [keeps, WHY.neverWritten];
  if (contentHash(state.content) === entry.base) return [removes, WHY.unchanged];
  if (entry.strategy === 'create-only') return [keeps, WHY.changedDoc];
  return job.force ? [removes, WHY.forced] : [keeps, WHY.changed];
}

function uninstallFile(job: Job, path: string, registered: (script: string) => boolean): Uninstalled {
  const into = outcome();
  const entry = job.input.lock.files.get(path);
  if (entry === undefined) return into;
  const [act, reason] = fileVerdict(job, path, entry, registered);
  act(into, { path, reason });
  if (act === removes) into.content = null;
  return into;
}

function blockVerdict(
  job: Job,
  at: Required<Omit<Kept, 'reason'>>,
  entry: BlockEntry,
  current?: string,
): Verdict {
  if (!job.ownable(at.path, at.entry)) return [keeps, WHY.left];
  if (current === undefined) return [skips, WHY.gone];
  if (entry.base === null) return [keeps, WHY.neverWritten];
  if (current === entry.base) return [removes, WHY.unchanged];
  return job.force ? [removes, WHY.forced] : [keeps, WHY.changed];
}

// A file left with only white space goes, as does one the user emptied of the kit's blocks, since it held nothing
// else, but only where a module could write a block: the lock is untrusted, so it names no user file to delete.
function strippedText(job: Job, path: string, into: Uninstalled, text: string): void {
  const blocks = job.input.lock.blocks.get(path)?.keys() ?? [];
  if (text.trim() === '' && [...blocks].some((id) => job.ownable(path, id))) emptied(into, path);
  else if (into.ops.some((op) => op.kind === 'delete')) into.content = text;
}

// The blocks go with the blank line the kit put beside each, unless taking them out would change what the user's
// own text imports, when they all stay (#41's M3 security comment).
function blocksOutcome(job: Job, path: string, file: BlocksFile): Uninstalled {
  const into = outcome();
  const entries = job.input.lock.blocks.get(path) ?? new Map<string, BlockEntry>();
  const current = new Map([...blockParts(file)].map(([id, part]) => [id, contentHash(part.body)]));
  const verdicts = [...entries].map(
    ([id, entry]) => [id, blockVerdict(job, { path, entry: id }, entry, current.get(id))] as const,
  );
  const strips = new Set(verdicts.filter(([, [act]]) => act === removes).map(([id]) => id));
  const change = importChange(path, file, strips);
  for (const [id, [act, reason]] of verdicts) {
    const guarded = change !== undefined && act === removes;
    (guarded ? keeps : act)(into, { path, entry: id, reason: guarded ? change : reason });
  }
  if (change === undefined) strippedText(job, path, into, blocksText(withoutBlocks(file, strips)));
  return into;
}

function uninstallBlocks(job: Job, path: string): Uninstalled {
  const state = job.input.snapshot.get(path);
  if (state?.kind === 'file') return blocksOutcome(job, path, parseBlocks(path, state.content, job.brand));
  const into = outcome();
  for (const id of job.input.lock.blocks.get(path)?.keys() ?? []) {
    unreadable(into, { path, entry: id }, state, job.ownable(path, id));
  }
  return into;
}

// The kit's own sidecar, holding the version the lock records as pending, of a path the kit could own.
function kitSidecar(job: Job, path: string, text: string): boolean {
  const { lock, snapshot } = job.input;
  const file = lock.files.get(path);
  if (file !== undefined) {
    return job.ownable(path) && file.pending !== undefined && contentHash(text) === file.pending;
  }
  const blocks = lock.blocks.get(path);
  const current = snapshot.get(path);
  if (blocks === undefined || current?.kind !== 'file') return false;
  const pending = [...blocks].filter(([, entry]) => entry.pending !== undefined);
  if (!pending.every(([id]) => job.ownable(path, id))) return false;
  const parsed = parseBlocks(path, current.content, job.brand);
  return uneditedSidecar({ path, lock: blocks, brand: job.brand }, parsed, text);
}

function uninstallSidecar(job: Job, path: string, sidecar: string): Uninstalled {
  const into = outcome();
  const state = job.input.snapshot.get(sidecar);
  if (state?.kind === 'file' && kitSidecar(job, path, state.content)) {
    removes(into, { path: sidecar, reason: WHY.kitSidecar });
    into.content = null;
  } else {
    keeps(into, { path: sidecar, reason: WHY.sidecar });
  }
  return into;
}

// The hook scripts the settings uninstall leaves still run, so their bundles stay; settings the kit cannot read
// keep every registration the lock owns there.
function registeredAfter(job: Job, settings: Uninstalled | undefined): (script: string) => boolean {
  const state = job.input.snapshot.get(SETTINGS_FILE);
  const content = settings?.content;
  if (content !== undefined) return scriptRegistrations(content ?? undefined);
  if (state === undefined || state.kind === 'file') return scriptRegistrations(state?.content);
  const keys = [...(job.input.lock.json.get(SETTINGS_FILE)?.keys() ?? [])].map(entryKey);
  const scripts = new Set(keys.filter((key) => key.match === 'hook').map((key) => key.id));
  return (script) => scripts.has(script);
}

function lockPaths(lock: Lock): string[] {
  return [...new Set([...lock.files.keys(), ...lock.blocks.keys(), ...lock.json.keys()])].sort(compareText);
}

// JSON files first, so a bundle that a registration the run keeps still runs stays.
function planned(job: Job): Map<string, Uninstalled> {
  const { lock, snapshot } = job.input;
  const paths = lockPaths(lock);
  for (const path of paths) assertPlannable(path, false, job.brand);
  const outcomes = new Map<string, Uninstalled>();
  for (const path of paths.filter((p) => !lock.files.has(p) && !lock.blocks.has(p))) {
    const state = snapshot.get(path);
    const owned = lock.json.get(path) ?? new Map<string, string>();
    outcomes.set(path, uninstallJson({ path, state, lock: owned, ownable: job.ownable, force: job.force }));
  }
  const registered = registeredAfter(job, outcomes.get(SETTINGS_FILE));
  for (const path of paths.filter((p) => !outcomes.has(p))) {
    outcomes.set(
      path,
      lock.files.has(path) ? uninstallFile(job, path, registered) : uninstallBlocks(job, path),
    );
  }
  for (const path of paths) {
    const sidecar = sidecarPath(path, job.brand);
    if (snapshot.has(sidecar) && !outcomes.has(sidecar)) {
      outcomes.set(sidecar, uninstallSidecar(job, path, sidecar));
    }
  }
  return outcomes;
}

// Every file of the state folder goes, even when edited, but the backups and the ignore file that keeps them out
// of git; the lock goes last, through the apply (ADR-0014).
function stateOutcomes(job: Job): [string, Uninstalled][] {
  const { stateDir } = job.brand;
  const stays = new Set([lockFilePath(job.brand), `${stateDir}/local/.gitignore`]);
  const goes = (path: string): boolean =>
    path.startsWith(`${stateDir}/`) && !stays.has(path) && !path.startsWith(`${stateDir}/local/backup/`);
  return job.input.state.filter(goes).map((path) => {
    const into = outcome();
    removes(into, { path, reason: WHY.state });
    into.content = null;
    return [path, into];
  });
}

function addedOutcome(path: string): Uninstalled {
  const into = outcome();
  keeps(into, { path, reason: WHY.added });
  return into;
}

/**
 * The kit's own folders (ADR-0014): the folder of each owned file the lock lists, the kit wrote and could own, such
 * as the hook folder and a kit skill's folder, where a file the user added is kept and listed.
 */
export function kitFolders(lock: Lock, ownable: Ownable): string[] {
  const folders = [...lock.files]
    .filter(([path, entry]) => entry.strategy === 'owned' && entry.base !== null && ownable(path))
    .map(([path]) => path.slice(0, Math.max(0, path.lastIndexOf('/'))))
    .filter((folder) => folder !== '');
  return [...new Set(folders)].sort(compareText);
}

/**
 * Plans `uninstall` (#41, ADR-0014) without any IO. Of what the lock lists and the catalog could own, it removes the
 * owned and create-only files, blocks and JSON entries still as the kit wrote them, containers and files that held
 * only kit content, sidecars that hold the pending kit version and the state folder but its backups; `force` adds
 * what the user changed but a doc. It keeps, and lists with why, everything else: what the user changed, files the
 * kit never wrote, bundles a kept registration runs, edited sidecars, files the user added to a kit folder and lock
 * entries no manifest could own. The lock and every path it names pass the path-safety checks.
 */
export function planUninstall(input: UninstallInput, context: UninstallContext): UninstallPlan {
  const job: Job = {
    input,
    ownable: context.ownable,
    brand: context.brand ?? BRAND,
    force: context.force === true,
  };
  const outcomes = planned(job);
  for (const [path, into] of stateOutcomes(job)) outcomes.set(path, into);
  for (const path of input.folders) if (!outcomes.has(path)) outcomes.set(path, addedOutcome(path));
  const sorted = [...outcomes].sort(([left], [right]) => compareText(left, right));
  const writes = new Map(
    sorted.flatMap(([path, { content }]) => (content === undefined ? [] : [[path, content] as const])),
  );
  const read = [...writes.keys()].filter((path) => input.snapshot.has(path));
  return {
    ops: sorted.flatMap(([, into]) => into.ops),
    writes,
    moves: [],
    lock: emptyLock(input.lock.kit),
    lockText: null,
    blobs: new Map(),
    expected: new Map(read.map((path) => [path, stateHash(input.snapshot.get(path))])),
    kept: sorted.flatMap(([, into]) => into.kept),
  };
}
