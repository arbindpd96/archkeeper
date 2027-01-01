import { blocksText, importChange, withoutBlocks } from './block-removal.js';
import { blockParts, type BlocksFile, parseBlocks } from './blocks-file.js';
import { BRAND, type Brand } from './brand.js';
import { contentHash } from './hash.js';
import { type Held, heldBundles } from './held-scripts.js';
import { type BlockEntry, emptyLock, type FileEntry, type Lock, lockFilePath } from './lock.js';
import { SETTINGS_FILE } from './manifest-schema.js';
import { isOwnText } from './merge3/own-text.js';
import { assertPlannable, type Plan, stateHash } from './plan.js';
import type { Ownable, Snapshot } from './plan-types.js';
import { foldedPath } from './paths.js';
import { LOCAL_SETTINGS_FILE } from './targets.js';
import { compareText } from './text.js';
import { type Ignored, ignoringBlock } from './uninstall-ignore.js';
import { uninstallJson } from './uninstall-json.js';
import { sidecarOutcomes } from './uninstall-sidecar.js';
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
  /**
   * The project as read: each path the lock lists with its sidecar, `.claude/settings.json` and `.mcp.json` with
   * theirs, and `.claude/settings.local.json`, whose registrations keep the bundles they run.
   */
  readonly snapshot: Snapshot;
  /** Every regular file of the state folder; all go but the backups, `local/.gitignore` and the lock, which goes last. */
  readonly state: readonly string[];
  /** Every regular file of the folders {@link kitFolders} names, so one the user added there is listed. */
  readonly folders: readonly string[];
  /** Each path the kit's `.gitignore` blocks name (`ignoreTargets`) that the project holds, whose block stays. */
  readonly ignored?: Ignored;
  /** The text of each base copy that is there and hashes to its name, which tells a file of the user's own from the kit's. */
  readonly bases?: ReadonlyMap<string, string>;
}

/** What uninstall may remove and how far it goes. */
export interface UninstallContext {
  /** What the kit could own: `catalogOwnable` of every module of the catalog (ADR-0014). */
  readonly ownable: Ownable;
  readonly brand?: Brand;
  /** Also remove the kit files, blocks and entries the user changed, never a doc or a file the kit never wrote. */
  readonly force?: boolean;
  /** The catalog's create-only targets (`catalogCreateOnly`), which stay once changed whatever the lock says. */
  readonly createOnly?: (path: string) => boolean;
}

/** An uninstall plan: deletes and edits, no lock to write, since the apply deletes it last, and what stays, with why. */
export interface UninstallPlan extends Omit<Plan, 'lockText'> {
  readonly lockText: null;
  readonly kept: readonly Kept[];
  /** The paths of the kit whose folders go once empty, deleted now or earlier, such as a kit skill the user deleted. */
  readonly vacated: readonly string[];
}

interface Job {
  readonly input: UninstallInput;
  readonly ownable: Ownable;
  readonly brand: Brand;
  readonly force: boolean;
  readonly createOnly: (path: string) => boolean;
  readonly ignored: Ignored;
}

type Verdict = readonly [act: typeof removes, reason: string];

// The catalog says which files are docs, as the lock is untrusted; a doc the lock records as one stays a doc too.
function isDoc(job: Job, path: string, entry: FileEntry): boolean {
  return entry.strategy === 'create-only' || job.createOnly(path);
}

// The catalog bounds which paths go; the base is the untrusted lock's, so it vouches for content no further.
function fileVerdict(job: Job, path: string, entry: FileEntry, held: Held): Verdict {
  const state = job.input.snapshot.get(path);
  const runs = held(path);
  if (!job.ownable(path)) return [keeps, WHY.left];
  if (state === undefined) return [skips, WHY.gone];
  if (state.kind !== 'file') return [keeps, state.kind === 'symlink' ? WHY.symlink : WHY.other];
  if (runs !== undefined) return [keeps, runs];
  if (entry.base === null) return [keeps, WHY.neverWritten];
  if (contentHash(state.content) === entry.base) return [removes, WHY.unchanged];
  if (isDoc(job, path, entry)) return [keeps, WHY.changedDoc];
  return changedVerdict(job, path, entry.base, state.content);
}

// Force takes no file of the user's own, which only Markdown can be, as in update: every other owned file is a script
// in the kit's own hook folder.
function changedVerdict({ input, force }: Job, path: string, base: string, yours: string): Verdict {
  if (!force) return [keeps, WHY.changed];
  if (input.bases === undefined || !path.endsWith('.md')) return [removes, WHY.forced];
  const text = input.bases.get(base);
  if (text === undefined) return [keeps, WHY.unknown];
  return isOwnText(text, yours) ? [keeps, WHY.own] : [removes, WHY.forced];
}

function uninstallFile(job: Job, path: string, held: Held): Uninstalled {
  const into = outcome();
  const entry = job.input.lock.files.get(path);
  if (entry === undefined) return into;
  const [act, reason] = fileVerdict(job, path, entry, held);
  act(into, { path, reason });
  if (act === removes) into.content = null;
  return into;
}

// A `.gitignore` block that ignores a file the project holds stays, even with force, so that file never shows up.
function blockVerdict(
  job: Job,
  at: Required<Omit<Kept, 'reason'>>,
  entry: BlockEntry,
  body?: string,
): Verdict {
  if (!job.ownable(at.path, at.entry)) return [keeps, WHY.left];
  if (body === undefined) return [skips, WHY.gone];
  if (entry.base === null) return [keeps, WHY.neverWritten];
  const unchanged = contentHash(body) === entry.base;
  if (!unchanged && !job.force) return [keeps, WHY.changed];
  const ignoring = ignoringBlock(at.path, body, job.ignored);
  if (ignoring !== undefined) return [keeps, ignoring];
  return [removes, unchanged ? WHY.unchanged : WHY.forced];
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
  const parts = blockParts(file);
  const verdicts = [...entries].map(
    ([id, entry]) => [id, blockVerdict(job, { path, entry: id }, entry, parts.get(id)?.body)] as const,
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

// The hook scripts the settings uninstall leaves still run, so their bundles stay; settings the kit cannot read, such
// as a symlink, may register any kit bundle, so every one stays.
function registeredAfter(job: Job, settings: Uninstalled | undefined): Held {
  const { snapshot } = job.input;
  return heldBundles(
    settings?.content,
    snapshot.get(SETTINGS_FILE),
    snapshot.get(LOCAL_SETTINGS_FILE),
    job.brand,
  );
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
  const held = registeredAfter(job, outcomes.get(SETTINGS_FILE));
  for (const path of paths.filter((p) => !outcomes.has(p))) {
    outcomes.set(path, lock.files.has(path) ? uninstallFile(job, path, held) : uninstallBlocks(job, path));
  }
  const sidecars = sidecarOutcomes({ lock, snapshot, ownable: job.ownable, brand: job.brand }, paths);
  for (const [sidecar, into] of sidecars) if (!outcomes.has(sidecar)) outcomes.set(sidecar, into);
  return outcomes;
}

// Every file of the state folder goes, even when edited, but the backups and the ignore file that keeps them out
// of git, in any case, as macOS and Windows open them; the lock goes last, through the apply (ADR-0014).
function stateOutcomes(job: Job): [string, Uninstalled][] {
  const { stateDir } = job.brand;
  const stays = new Set([lockFilePath(job.brand), `${stateDir}/local/.gitignore`].map(foldedPath));
  const backups = foldedPath(`${stateDir}/local/backup/`);
  const goes = (path: string): boolean =>
    path.startsWith(`${stateDir}/`) && !stays.has(foldedPath(path)) && !foldedPath(path).startsWith(backups);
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
 * as the hook folder and a kit skill's folder, where a file the user added is kept and listed. A path the catalog
 * writes as a create-only doc never names one, whatever strategy the untrusted lock records for it.
 */
export function kitFolders(
  lock: Lock,
  ownable: Ownable,
  createOnly: (path: string) => boolean = () => false,
): string[] {
  const folders = [...lock.files]
    .filter(([, entry]) => entry.strategy === 'owned' && entry.base !== null)
    .filter(([path]) => ownable(path) && !createOnly(path))
    .map(([path]) => path.slice(0, Math.max(0, path.lastIndexOf('/'))))
    .filter((folder) => folder !== '');
  return [...new Set(folders)].sort(compareText);
}

// Each path of the lock, and of its removals, that a module could own: its folders go once empty, so a crafted lock
// names no folder of the user's.
function vacatedPaths(job: Job): string[] {
  const { files, blocks, json, removed } = job.input.lock;
  const owns = (path: string, entries: Iterable<string>): boolean =>
    [...entries].some((entry) => job.ownable(path, entry));
  return [
    ...new Set([
      ...[...files.keys()].filter((path) => job.ownable(path)),
      ...[...blocks].filter(([path, ids]) => owns(path, ids.keys())).map(([path]) => path),
      ...[...json].filter(([path, keys]) => owns(path, keys.keys())).map(([path]) => path),
      ...removed
        .filter(({ path, blockId, key }) => job.ownable(path, blockId ?? key))
        .map(({ path }) => path),
    ]),
  ].sort(compareText);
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
    createOnly: context.createOnly ?? (() => false),
    ignored: input.ignored ?? new Map(),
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
    vacated: vacatedPaths(job),
  };
}
