import type { JSONPath } from 'jsonc-parser';
import { blocksText } from './block-removal.js';
import { uneditedSidecar } from './blocks-plan.js';
import { unwritableKitSidecar } from './blocks-unwritable.js';
import { parseBlocks } from './blocks-file.js';
import { type Brand, slugNames, type SlugNames } from './brand.js';
import { contentHash } from './hash.js';
import { editDocument, entryHash, entryValue, findEntry, parseDocument } from './json-entries.js';
import { entryKey } from './json-keys.js';
import type { BlockEntry, Lock, Removal } from './lock.js';
import { SETTINGS_FILE } from './manifest-schema.js';
import type { Move, Ownable, PathState, Snapshot } from './plan-types.js';
import { hookArgument } from './render-json.js';
import { BYTE_ORDER_MARK, isRecord } from './text.js';

/** What a legacy install becomes under the current names, before planning (ADR-0012). */
export interface LegacyMigration {
  /** The lock with every legacy path, hook key and removal the kit could own under its current name. */
  readonly lock: Lock | undefined;
  /** The project as planning sees it once the moves and rewrites are made. */
  readonly snapshot: Snapshot;
  readonly moves: readonly Move[];
  /** The new text of each path whose legacy markers or kit hook script paths the migration rewrote. */
  readonly rewrites: ReadonlyMap<string, string>;
  /** Files left in a legacy folder or beside a kit file, with why. */
  readonly left: readonly LeftFile[];
}

/** A file a legacy install leaves where it is: one the kit did not write, a sidecar the user edited, or a link. */
export interface LeftFile {
  readonly path: string;
  readonly why: 'file' | 'sidecar' | 'link';
}

/** What the migration reads: the lock and snapshot as read, the files of the legacy folders, and what the kit owns. */
export interface LegacyInput {
  readonly lock: Lock | undefined;
  readonly snapshot: Snapshot;
  /** Every file in a legacy state, hook or rules folder, as listed from the project. */
  readonly files: readonly string[];
  readonly ownable: Ownable;
  readonly brand: Brand;
}

const FOLDERS = ['stateDir', 'hookDir', 'rulesDir'] as const;
const OPENERS = ['<!-- ', '# '];

/** The names each legacy slug of the brand gave the kit in a project. */
export function legacyNames(brand: Brand): SlugNames[] {
  return brand.legacySlugs.map(slugNames);
}

/**
 * A project path under the current names: in a legacy state, hook or rules folder it moves to the current folder,
 * and a legacy sidecar suffix becomes the current one; any other path stays as it is.
 */
export function currentName(path: string, brand: Brand): string {
  let name = path;
  for (const legacy of legacyNames(brand)) {
    for (const folder of FOLDERS) {
      if (name.startsWith(`${legacy[folder]}/`)) name = brand[folder] + name.slice(legacy[folder].length);
    }
    if (name.endsWith(legacy.sidecarSuffix)) {
      name = name.slice(0, -legacy.sidecarSuffix.length) + brand.sidecarSuffix;
    }
  }
  return name;
}

function renamedMarker(line: string, brand: Brand): string {
  for (const slug of brand.legacySlugs) {
    const opener = OPENERS.find((start) => line.startsWith(`${start}${slug}:`));
    if (opener !== undefined) {
      return `${opener}${brand.markerPrefix}${line.slice(opener.length + slug.length)}`;
    }
  }
  return line;
}

/** A blocks file's text with each legacy marker under the brand's prefix; every other byte stays as it is. */
export function withCurrentMarkers(path: string, text: string, brand: Brand): string {
  const file = parseBlocks(path, text, brand);
  const parts = file.parts.map((part) =>
    part.kind === 'text'
      ? part
      : { ...part, begin: renamedMarker(part.begin, brand), end: renamedMarker(part.end, brand) },
  );
  return blocksText({ ...file, parts });
}

function mappedKey(key: string, brand: Brand): string {
  const target = entryKey(key);
  if (target.match !== 'hook') return key;
  return `${target.container.join('.')} ${currentName(target.id, brand)}`;
}

function mappedRemoval(removal: Removal, input: LegacyInput): Removal {
  const { path, blockId, key } = removal;
  if (!input.ownable(path, blockId ?? key)) return removal;
  return {
    path: currentName(path, input.brand),
    ...(blockId === undefined ? {} : { blockId }),
    ...(key === undefined ? {} : { key: mappedKey(key, input.brand) }),
  };
}

// The JSON path of each `args` item of a hook entry that runs `argument`.
function argumentPaths(value: unknown, argument: string): JSONPath[] {
  const handlers: unknown[] = isRecord(value) && Array.isArray(value.hooks) ? value.hooks : [];
  return handlers.flatMap((handler, index) => {
    const args: unknown[] = isRecord(handler) && Array.isArray(handler.args) ? handler.args : [];
    return args.flatMap((arg, at): JSONPath[] => (arg === argument ? [['hooks', index, 'args', at]] : []));
  });
}

interface Settings {
  text: string | undefined;
  readonly keys: Map<string, string>;
}

// A kit hook registration keeps every change the user made to it: only the script it runs moves to the current
// hook folder, and one still as the kit wrote it takes the hash of its new form, so it still reads as unchanged.
function moveRegistration(settings: Settings, key: string, base: string, brand: Brand): void {
  const { text } = settings;
  const next = mappedKey(key, brand);
  const found = text === undefined ? undefined : findEntry(parseDocument(SETTINGS_FILE, text), entryKey(key));
  if (text === undefined || found === undefined) {
    settings.keys.set(next, base);
    return;
  }
  const script = entryKey(key).id;
  let edited = text;
  for (const path of argumentPaths(entryValue(text, found.node), hookArgument(script))) {
    edited = editDocument(edited, [...found.path, ...path], hookArgument(currentName(script, brand)));
  }
  const moved = findEntry(parseDocument(SETTINGS_FILE, edited), entryKey(next));
  settings.text = edited;
  const unchanged = entryHash(found.node) === base && moved !== undefined;
  settings.keys.set(next, unchanged ? entryHash(moved.node) : base);
}

// The settings text with its byte-order mark set apart, since jsonc-parser reads no mark.
function settingsText(state: PathState | undefined): {
  readonly bom: string;
  readonly text: string | undefined;
} {
  const content = state?.kind === 'file' ? state.content : undefined;
  const bom = content?.startsWith(BYTE_ORDER_MARK) === true ? BYTE_ORDER_MARK : '';
  return { bom, text: content?.slice(bom.length) };
}

function migratedJson(input: LegacyInput, lock: Lock, rewrites: Map<string, string>): Lock['json'] {
  const owned = lock.json.get(SETTINGS_FILE);
  if (owned === undefined) return lock.json;
  const { bom, text } = settingsText(input.snapshot.get(SETTINGS_FILE));
  const settings: Settings = { text, keys: new Map() };
  for (const [key, base] of owned) {
    const moves = mappedKey(key, input.brand) !== key && input.ownable(SETTINGS_FILE, key);
    if (moves) moveRegistration(settings, key, base, input.brand);
    else settings.keys.set(key, base);
  }
  if (settings.text !== undefined && settings.text !== text) rewrites.set(SETTINGS_FILE, bom + settings.text);
  return new Map(lock.json).set(SETTINGS_FILE, settings.keys);
}

function renamedMarkers(input: LegacyInput, lock: Lock, rewrites: Map<string, string>): void {
  for (const path of lock.blocks.keys()) {
    const state = input.snapshot.get(path);
    if (state?.kind !== 'file') continue;
    const renamed = withCurrentMarkers(path, state.content, input.brand);
    if (renamed !== state.content) rewrites.set(path, renamed);
  }
}

function mappedLock(input: LegacyInput, lock: Lock, json: Lock['json']): Lock {
  const rename = (path: string, owned: boolean): string => (owned ? currentName(path, input.brand) : path);
  const blockOwned = (path: string, blocks: ReadonlyMap<string, BlockEntry>): boolean =>
    [...blocks.keys()].some((id) => input.ownable(path, id));
  return {
    ...lock,
    files: new Map([...lock.files].map(([path, entry]) => [rename(path, input.ownable(path)), entry])),
    blocks: new Map([...lock.blocks].map(([path, entry]) => [rename(path, blockOwned(path, entry)), entry])),
    json,
    removed: lock.removed.map((removal) => mappedRemoval(removal, input)),
  };
}

interface Moving {
  readonly input: LegacyInput;
  readonly rewrites: Map<string, string>;
  readonly moves: Move[];
  readonly left: LeftFile[];
}

function textOf(state: PathState | undefined): string | undefined {
  return state?.kind === 'file' ? state.content : undefined;
}

// The kit's blocks sidecar holds the file with each pending block's pending content, once both carry the current
// markers, or the blocks alone beside a path the kit never writes through, such as a symlink, so a moved one keeps
// its pending versions; the renamed text, or undefined for one the user edited.
function kitBlocksSidecar(moving: Moving, path: string, sidecar: string): string | undefined {
  const { input, rewrites } = moving;
  const state = input.snapshot.get(path);
  const file = rewrites.get(path) ?? textOf(state);
  const lock = input.lock?.blocks.get(path);
  if (state === undefined || lock === undefined) return undefined;
  const renamed = withCurrentMarkers(path, sidecar, input.brand);
  const job = { path, lock, brand: input.brand };
  const kit =
    file === undefined
      ? unwritableKitSidecar(job, renamed)
      : uneditedSidecar(job, parseBlocks(path, file, input.brand), renamed);
  return kit ? renamed : undefined;
}

// A legacy sidecar the kit wrote moves to the current suffix, its markers renamed; one the user edited stays.
function moveSidecars(moving: Moving, path: string, kitText: (text: string) => string | undefined): void {
  const { input } = moving;
  const to = `${currentName(path, input.brand)}${input.brand.sidecarSuffix}`;
  for (const legacy of legacyNames(input.brand)) {
    const from = `${path}${legacy.sidecarSuffix}`;
    const text = textOf(input.snapshot.get(from));
    if (text === undefined) continue;
    const kit = input.snapshot.has(to) ? undefined : kitText(text);
    if (kit === undefined) {
      moving.left.push({ path: from, why: 'sidecar' });
      continue;
    }
    moving.moves.push({ from, to });
    if (kit !== text) moving.rewrites.set(to, kit);
  }
}

// Only a regular file moves: the apply refuses to move anything else, so a link stays where it is, listed.
function moveLockFiles(moving: Moving, lock: Lock): void {
  const { input } = moving;
  for (const [path, entry] of lock.files) {
    if (!input.ownable(path)) continue;
    const to = currentName(path, input.brand);
    const kind = input.snapshot.get(path)?.kind;
    if (to !== path && kind === 'file') moving.moves.push({ from: path, to });
    else if (to !== path && kind !== undefined) moving.left.push({ path, why: 'link' });
    moveSidecars(moving, path, (text) => (contentHash(text) === entry.pending ? text : undefined));
  }
  for (const path of lock.blocks.keys()) {
    moveSidecars(moving, path, (text) => kitBlocksSidecar(moving, path, text));
  }
}

// The kit's state folder moves whole; in a legacy hook or rules folder only what the lock lists moves.
function moveFolders(moving: Moving): void {
  const { input } = moving;
  const taken = new Set([...moving.moves.map((move) => move.from), ...moving.left.map((left) => left.path)]);
  for (const legacy of legacyNames(input.brand)) {
    const kits = [legacy.hookDir, legacy.rulesDir].map((folder) => `${folder}/`);
    for (const file of input.files.filter((path) => !taken.has(path))) {
      if (file.startsWith(`${legacy.stateDir}/`)) {
        moving.moves.push({ from: file, to: currentName(file, input.brand) });
      } else if (kits.some((folder) => file.startsWith(folder))) {
        moving.left.push({ path: file, why: 'file' });
      }
    }
  }
}

function movedSnapshot(
  snapshot: Snapshot,
  moves: readonly Move[],
  rewrites: ReadonlyMap<string, string>,
): Snapshot {
  const next = new Map(snapshot);
  for (const { from, to } of moves) {
    const state = snapshot.get(from);
    next.delete(from);
    if (state !== undefined) next.set(to, state);
  }
  for (const [path, content] of rewrites) next.set(path, { kind: 'file', content });
  return next;
}

/**
 * Moves a legacy install to the current names before planning (ADR-0012, #40): the lock's paths, hook keys and
 * removals that the kit could own take their current names, legacy markers take the current prefix, and each kit
 * hook registration runs its script from the current hook folder, the user's other changes to it kept. The legacy
 * state folder moves whole, and each file the lock lists in a legacy hook or rules folder moves with its unedited
 * sidecar, byte for byte; files the kit did not write, and sidecars the user edited, stay and are listed.
 */
export function migrateLegacy(input: LegacyInput): LegacyMigration {
  const { lock, brand } = input;
  if (brand.legacySlugs.length === 0) {
    return { lock, snapshot: input.snapshot, moves: [], rewrites: new Map(), left: [] };
  }
  const rewrites = new Map<string, string>();
  if (lock !== undefined) renamedMarkers(input, lock, rewrites);
  const mapped =
    lock === undefined ? undefined : mappedLock(input, lock, migratedJson(input, lock, rewrites));
  const moving: Moving = { input, rewrites, moves: [], left: [] };
  if (lock !== undefined) moveLockFiles(moving, lock);
  moveFolders(moving);
  const snapshot = movedSnapshot(input.snapshot, moving.moves, rewrites);
  const left = [...new Map(moving.left.map((file) => [file.path, file])).values()];
  return { lock: mapped, snapshot, moves: moving.moves, rewrites, left };
}
