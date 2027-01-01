import type * as z from 'zod/mini';
import { BRAND, type Brand } from './brand.js';
import { type Finding, LockError } from './errors.js';
import { checkSchema } from './issues.js';
import { isRecord, parseJson } from './json.js';
import { LOCKFILE_VERSION, lockSchema } from './lock-schema.js';
import { migrateText } from './migrate/chain.js';
import { LOCK_STEPS } from './migrate/steps.js';
import { compareText, toLf } from './text.js';
import { compareVersions, SEMVER } from './version.js';

/** The kit that wrote a lock: its package name and version. */
export interface KitId {
  readonly name: string;
  readonly version: string;
}

/** The lock entry of an owned or create-only file; `base` is null where the kit never wrote the file. */
export interface FileEntry {
  readonly module: string;
  readonly strategy: 'owned' | 'create-only';
  readonly base: string | null;
  readonly pending?: string;
}

/** The lock entry of one managed block. */
export interface BlockEntry {
  readonly base: string | null;
  readonly pending?: string;
}

/** A kit file, block or JSON entry the user deleted, which the kit never recreates. */
export interface Removal {
  readonly path: string;
  readonly blockId?: string;
  readonly key?: string;
}

/** `<state dir>/lock.json` in memory (ADR-0014): every record is a map by project path. */
export interface Lock {
  /** The format on disk, older than `LOCKFILE_VERSION` while a migration is due; `serializeLock` writes the current one. */
  readonly lockfileVersion: number;
  readonly kit: KitId;
  readonly modules: readonly string[];
  readonly files: ReadonlyMap<string, FileEntry>;
  readonly blocks: ReadonlyMap<string, ReadonlyMap<string, BlockEntry>>;
  readonly json: ReadonlyMap<string, ReadonlyMap<string, string>>;
  readonly removed: readonly Removal[];
}

/** A lock read from disk: one lock, or the readable sides of a lock that a git merge left with conflict markers. */
export type LockRead =
  | { readonly conflicted: false; readonly lock: Lock }
  | { readonly conflicted: true; readonly sides: readonly Lock[] };

type LockJson = z.output<typeof lockSchema>;

const LOCK_SCHEMA = 'schema/lock.schema.json';

/** The project-relative path of the lock. */
export function lockFilePath(brand: Brand = BRAND): string {
  return `${brand.stateDir}/lock.json`;
}

/** A lock with no entries, for a project the kit has never written to. */
export function emptyLock(kit: KitId, modules: readonly string[] = []): Lock {
  const empty = new Map<never, never>();
  return {
    lockfileVersion: LOCKFILE_VERSION,
    kit,
    modules,
    files: empty,
    blocks: empty,
    json: empty,
    removed: [],
  };
}

/** The locks a read one holds: the lock, each readable side of a conflicted one, or none where there is no lock. */
export function lockSides(read: LockRead | undefined): readonly Lock[] {
  if (read === undefined) return [];
  return read.conflicted ? read.sides : [read.lock];
}

/** The lock as read, or the first readable side of a conflicted one; undefined where there is none. */
export function firstLock(read: LockRead | undefined): Lock | undefined {
  return lockSides(read)[0];
}

/** Every path a lock has an entry for, each once. */
export function lockPaths(lock: Lock): string[] {
  return [...new Set([...lock.files.keys(), ...lock.blocks.keys(), ...lock.json.keys()])];
}

/** What one entry of `removed[]` names, as text, to look it up by. */
export function removalKey(removal: {
  readonly path: string;
  readonly blockId?: string | undefined;
  readonly key?: string | undefined;
}): string {
  return JSON.stringify([removal.path, removal.blockId ?? '', removal.key ?? '']);
}

/** Whether a lock says the kit wrote a file, which may be gone since, or that the user deleted something in it. */
export function isRecorded(lock: Lock | undefined, path: string): boolean {
  return lock !== undefined && (lock.files.has(path) || lock.removed.some((gone) => gone.path === path));
}

/**
 * Every hash a lock keeps a base blob for (ADR-0014): each base and pending of an owned file or a block. A
 * create-only file and a JSON entry keep none, so the planner provides and the apply prunes by this one set.
 */
export function blobHashes(lock: Lock): Set<string> {
  const owned = [...lock.files.values()].filter((entry) => entry.strategy === 'owned');
  const blocks = [...lock.blocks.values()].flatMap((entries) => [...entries.values()]);
  const hashes = [...owned, ...blocks].flatMap(({ base, pending }) => [base, pending]);
  return new Set(hashes.filter((hash): hash is string => typeof hash === 'string'));
}

function mapOf<Value, Result>(
  record: Readonly<Record<string, Value>>,
  convert: (value: Value) => Result,
): Map<string, Result> {
  return new Map(Object.entries(record).map(([key, value]) => [key, convert(value)]));
}

function withPending(base: string | null, pending: string | undefined): BlockEntry {
  return pending === undefined ? { base } : { base, pending };
}

// Built from the JSON.parse output once the schema accepts it: JSON.parse keeps a `__proto__` key as data.
function toLock(json: LockJson, lockfileVersion: number): Lock {
  return {
    lockfileVersion,
    kit: json.kit,
    modules: json.modules,
    files: mapOf(json.files, ({ module, strategy, base, pending }) => ({
      module,
      strategy,
      ...withPending(base, pending),
    })),
    blocks: mapOf(json.blocks, (blocks) => mapOf(blocks, ({ base, pending }) => withPending(base, pending))),
    json: mapOf(json.json, (keys) => mapOf(keys, (hash) => hash)),
    removed: json.removed,
  };
}

const RESTORE = 'restore lock.json from git; only the kit writes it, so a hand edit or a bad merge breaks it';

function invalid(file: string, finding: Finding): LockError {
  const hint = finding.hint === '' ? RESTORE : `${RESTORE} (the schema says: ${finding.hint})`;
  return new LockError({ file, location: finding.location, problem: finding.problem, hint });
}

function rawLock(text: string, file: string): Record<string, unknown> {
  const parsed = parseJson(text);
  if (!parsed.ok) throw invalid(file, { ...parsed.finding, hint: '' });
  if (!isRecord(parsed.value)) {
    throw invalid(file, { location: '', problem: 'must be a JSON object', hint: '' });
  }
  return parsed.value;
}

function upgrade(file: string, location: string, problem: string, brand: Brand): LockError {
  const hint = `upgrade ${brand.displayName} (npx ${brand.npmName}@latest) and run it again`;
  return new LockError({ file, location, problem, hint });
}

// A newer lock format, or a lock from a newer kit, must never be rewritten by this one (ADR-0014).
function refuseNewer(raw: Record<string, unknown>, kit: KitId, file: string, brand: Brand): void {
  const { lockfileVersion: version, kit: writer } = raw;
  if (typeof version === 'number' && Number.isInteger(version) && version > LOCKFILE_VERSION) {
    const problem = `${String(version)} is newer than this ${brand.displayName} understands (${String(LOCKFILE_VERSION)})`;
    throw upgrade(file, 'lockfileVersion', problem, brand);
  }
  const written = (writer as { version?: unknown } | undefined)?.version;
  if (typeof written !== 'string' || !SEMVER.test(written)) return;
  if (compareVersions(written, kit.version) <= 0) return;
  const problem = `was written by ${brand.displayName} ${written}, newer than this one (${kit.version})`;
  throw upgrade(file, 'kit.version', problem, brand);
}

// The lock `raw`, parsed from `text`, holds, its format migrated in memory first; or why the schema refuses it.
function checkedLock(raw: Record<string, unknown>, text: string, file: string): Lock | Finding {
  const { lockfileVersion: version } = raw;
  const migrated = migrateText(text, version, { versionKey: 'lockfileVersion', steps: LOCK_STEPS });
  if (!migrated.ok) return { ...migrated.finding, hint: '' };
  const json = migrated.text === text ? raw : rawLock(migrated.text, file);
  const checked = checkSchema(lockSchema, json, LOCK_SCHEMA);
  return checked.ok ? toLock(json as LockJson, version as number) : checked.finding;
}

/** The line that opens a git conflict, before our side, without its line end. */
export const OURS = /^<{7}(?: |$)/;
/** The line before a conflict's common ancestor, which only git's diff3 styles write. */
export const BASE = /^\|{7}(?: |$)/;
/** The line between a conflict's sides; on its own it may as well underline a Markdown heading. */
export const THEIRS = /^={7}$/;
/** The line that ends a git conflict. */
export const END = /^>{7}(?: |$)/;

type Side = 'both' | 'ours' | 'base' | 'theirs';

function nextSide(line: string, side: Side): Side | undefined {
  if (OURS.test(line)) return 'ours';
  if (side === 'ours' && BASE.test(line)) return 'base';
  if (side !== 'both' && THEIRS.test(line)) return 'theirs';
  return END.test(line) ? 'both' : undefined;
}

// Splits a file with git conflict markers into the text of each side; undefined when it has none.
function conflictSides(text: string): [string, string] | undefined {
  const lines = text.split(/(?<=\n)/);
  if (!lines.some((line) => OURS.test(line))) return undefined;
  let side: Side = 'both';
  let ours = '';
  let theirs = '';
  for (const line of lines) {
    const next = nextSide(line.replace(/\r?\n$/, ''), side);
    if (next !== undefined) {
      side = next;
      continue;
    }
    if (side === 'both' || side === 'ours') ours += line;
    if (side === 'both' || side === 'theirs') theirs += line;
  }
  return [ours, theirs];
}

// A side that is not a valid lock on its own is unclear, so the rebuild treats what it held as user edits.
function readableSide(text: string, kit: KitId, file: string, brand: Brand): Lock[] {
  const parsed = parseJson(text);
  if (!parsed.ok || !isRecord(parsed.value)) return [];
  refuseNewer(parsed.value, kit, file, brand);
  const lock = checkedLock(parsed.value, text, file);
  return 'problem' in lock ? [] : [lock];
}

/**
 * Reads the lock (ADR-0014). The lock is committed, so it is untrusted: it must match `schema/lock.schema.json`,
 * whose paths pass the same safety checks as every write, once an older format is migrated in memory. A newer
 * `lockfileVersion`, or a lock written by a newer kit than `kit`, throws LockError asking to upgrade. A lock with
 * git conflict markers comes back as its readable sides, for `rebuildLock`.
 */
export function readLock(text: string, kit: KitId, brand: Brand = BRAND): LockRead {
  const file = lockFilePath(brand);
  const sides = conflictSides(text);
  if (sides === undefined) {
    const raw = rawLock(text, file);
    refuseNewer(raw, kit, file, brand);
    const lock = checkedLock(raw, text, file);
    if ('problem' in lock) throw invalid(file, lock);
    return { conflicted: false, lock };
  }
  return { conflicted: true, sides: sides.flatMap((side) => readableSide(side, kit, file, brand)) };
}

function sortedRecord<Value, Result>(
  map: ReadonlyMap<string, Value>,
  convert: (value: Value) => Result,
): Record<string, Result> {
  const keys = [...map.keys()].sort(compareText);
  return Object.fromEntries(keys.map((key) => [key, convert(map.get(key) as Value)]));
}

function removalOrder(left: Removal, right: Removal): number {
  return (
    compareText(left.path, right.path) ||
    compareText(left.blockId ?? '', right.blockId ?? '') ||
    compareText(left.key ?? '', right.key ?? '')
  );
}

// Sorted keys and no whitespace, so two texts of one lock compare equal however a formatter laid them out.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (!isRecord(value)) return JSON.stringify(value);
  const keys = Object.keys(value).sort(compareText);
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}

/**
 * Whether the lock text on disk holds what `planned`, a serialised lock, holds: the same entries in any layout, so
 * neither an autocrlf checkout nor a formatter run over the lock, such as `prettier --write .`, is a change to write.
 */
export function sameLock(text: string, planned: string): boolean {
  if (toLf(text) === planned) return true;
  const read = parseJson(text);
  const wanted = parseJson(planned);
  return read.ok && wanted.ok && canonical(read.value) === canonical(wanted.value);
}

/**
 * Serialises a lock in the current format with sorted keys and a trailing newline, so the same lock is always the
 * same bytes.
 */
export function serializeLock(lock: Lock): string {
  const json = {
    lockfileVersion: LOCKFILE_VERSION,
    kit: { name: lock.kit.name, version: lock.kit.version },
    modules: lock.modules,
    files: sortedRecord(lock.files, ({ module, strategy, base, pending }) => ({
      module,
      strategy,
      base,
      pending,
    })),
    blocks: sortedRecord(lock.blocks, (blocks) =>
      sortedRecord(blocks, ({ base, pending }) => ({ base, pending })),
    ),
    json: sortedRecord(lock.json, (keys) => sortedRecord(keys, (hash) => hash)),
    removed: [...lock.removed].sort(removalOrder).map(({ path, blockId, key }) => ({ path, blockId, key })),
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}
