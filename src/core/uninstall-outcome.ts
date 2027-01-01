import { HELD_REASONS } from './held-scripts.js';
import { type PathState, type PlanOp, UNOWNABLE } from './plan-types.js';

/** Something uninstall leaves in place, a kit file, block or entry, a sidecar or a file in a kit folder, with why. */
export interface Kept {
  readonly path: string;
  /** The block id or owned JSON key; absent for a whole file. */
  readonly entry?: string;
  readonly reason: string;
}

/** What uninstall decides for one path: its operations, what it keeps there, and its new content, null to delete it. */
export interface Uninstalled {
  readonly ops: PlanOp[];
  readonly kept: Kept[];
  content?: string | null;
}

/** Why uninstall removes or keeps something (#41, ADR-0014); its report tells forced and `left` rows apart by these. */
export const UNINSTALL_REASONS = {
  unchanged: 'unchanged since the kit wrote it',
  forced: 'the user changed it; --force removes it',
  gone: 'already gone',
  changed: 'the user changed it',
  changedDoc: 'the user changed it, and a file the kit writes only once stays even with --force',
  neverWritten: 'the kit never wrote it',
  own: "less than half of the kit's text is left in it, so it counts as yours and stays even with --force",
  unknown: 'its base copy is missing or damaged, so the kit cannot tell whether it is yours',
  left: UNOWNABLE,
  registered: HELD_REASONS.registered,
  unread: HELD_REASONS.unread,
  symlink: 'it is a symlink, which the kit never writes through or deletes',
  other: 'it is not a regular text file, which the kit never writes through or deletes',
  comment: 'it holds a comment, which uninstall never removes',
  ambiguous: 'several groups run its bundle and none is as the kit wrote it, so it stays even with --force',
  kitSidecar: 'the kit version it offered, which goes with the kit',
  sidecar: 'edited, or not the version the lock records; review it, then delete it',
  reject: 'kit changes an update could not merge into your edits; delete it once you need none of them',
  added: 'the user added it to a kit folder, so it and the folder stay',
  state: "the kit's own state, which goes even when edited",
  emptied: 'nothing but kit content was in it, so nothing is left of it',
} as const;

/** An empty outcome for one path, which {@link removes}, {@link keeps} and {@link skips} fill. */
export function outcome(): Uninstalled {
  return { ops: [], kept: [] };
}

/** Records that uninstall removes a file, block or entry, and why. */
export function removes(into: Uninstalled, at: Kept): void {
  into.ops.push({ kind: 'delete', ...at });
}

/** Records that uninstall keeps a file, block or entry, which its report lists. */
export function keeps(into: Uninstalled, at: Kept): void {
  into.ops.push({ kind: 'skip', ...at });
  into.kept.push(at);
}

/** Records that uninstall deletes a blocks or JSON file that held nothing but kit content. */
export function emptied(into: Uninstalled, path: string): void {
  removes(into, { path, reason: UNINSTALL_REASONS.emptied });
  into.content = null;
}

/** Records a skip that lists nothing, such as a block that is already gone. */
export function skips(into: Uninstalled, at: Kept): void {
  into.ops.push({ kind: 'skip', ...at });
}

/**
 * Records a block or entry of a file uninstall cannot edit: gone with a missing file, else kept, a symlink or
 * another file the kit never writes through, or left alone where no module could have written it.
 */
export function unreadable(
  into: Uninstalled,
  at: Omit<Kept, 'reason'>,
  state: Exclude<PathState, { kind: 'file' }> | undefined,
  owned: boolean,
): void {
  const { gone, left, symlink, other } = UNINSTALL_REASONS;
  if (state === undefined) skips(into, { ...at, reason: gone });
  else keeps(into, { ...at, reason: owned ? (state.kind === 'symlink' ? symlink : other) : left });
}
