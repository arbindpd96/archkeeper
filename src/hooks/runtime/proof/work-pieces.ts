import { bySession, questionsIn, type Said } from '../change-set.js';
import type { Run } from './ledger.js';
import { changedLines } from './weaker.js';
import { newest, type WorkChange } from './work-change.js';

/** A change up to this many lines in one file needs no check of its own, and no notes. */
export const SMALL = 10;

/** What a check has to follow: all that is not committed yet is one piece, and so is each commit of the session. */
export interface Piece {
  /** When it was last changed, in milliseconds. */
  readonly savedAt: number;
  /** The same without the files that are gone, whose time is only a guess. */
  readonly keptAt: number;
  /** Whether a question was already about it. */
  readonly wasAsked: boolean;
  readonly isSmall: () => boolean;
}

/** What the pieces of a stop are read from. */
export interface Scene {
  readonly change: WorkChange & { readonly head: string };
  /** The session's own commits that are still there, the oldest first. */
  readonly commits: readonly Run[];
  readonly said: Said;
  /** The hash of the session that stops. */
  readonly session: string;
  /** What names the open change. */
  readonly set: string;
  readonly checks: readonly Run[];
}

// A check whose result a pipe hid counts as passed: silence wherever it cannot tell.
const isSettled = (time: number, checks: readonly Run[]): boolean =>
  checks.some(({ at, ok }) => at > time && ok !== false);

/** The commits a session made, each once, without those that an amended one replaced. */
export function commitsOf(runs: readonly Run[], session: string): Run[] {
  const made = runs.filter(({ kind }) => kind === 'commit');
  const replaced = new Set(made.map((commit) => commit.replaces));
  // `git commit || true` with nothing to commit notes the one before it again.
  const firsts = made.filter(({ id }, at) => made.findIndex((other) => other.id === id) === at);
  return firsts.filter((commit) => commit.session === session && !replaced.has(commit.id));
}

/** Whether a change is up to 10 lines in one file that git tracks. */
export function isSmallChange(change: WorkChange): boolean {
  const { tracked, untracked } = change;
  if (tracked.length !== 1 || untracked.length > 0) return false;
  return (changedLines(change, tracked) ?? Infinity) <= SMALL;
}

// What is not committed belongs to everybody, so a question to any session was about it. Saved again since, the same
// files are still the same change, until a check settles it: what comes after that is new work.
function openPiece({ change, said, session, set, checks }: Scene): Piece {
  const { savedAt, keptAt } = change;
  const times = questionsIn(said).map(({ time }) => time);
  const wasNamed = said.asked === set || bySession(said.claimed).get(session) === set;
  // A file that is gone, or whose time is still to come, does not tell that anything was saved after the check.
  const hasNewSave = keptAt <= Date.now() && !isSettled(keptAt, checks);
  const isOver = hasNewSave && times.length > 0 && isSettled(newest(times), checks);
  const wasAsked = (wasNamed && !isOver) || times.some((time) => savedAt <= time);
  return { savedAt, keptAt, wasAsked, isSmall: () => isSmallChange(change) };
}

// A question to the session itself was about its commits. One to another session was about this work only if it was
// not committed yet.
function commitPiece(
  { said, session }: Scene,
  { at, changedAt = at, keptAt = changedAt, lines }: Run,
): Piece {
  // A clock that runs ahead gives a file a time to come, which no check and no question would ever reach.
  const savedAt = Math.min(changedAt, at);
  const wasAsked = questionsIn(said).some(
    (question) => savedAt <= question.time && (question.session === session || question.time < at),
  );
  return {
    savedAt,
    keptAt: Math.min(keptAt, at),
    wasAsked,
    isSmall: () => (lines ?? Infinity) <= SMALL,
  };
}

/** All pieces of work at a stop. */
export function piecesOf(scene: Scene): Piece[] {
  const open = scene.change.files.length > 0 ? [openPiece(scene)] : [];
  return [...open, ...scene.commits.map((commit) => commitPiece(scene, commit))];
}

/**
 * Whether Claude has to be asked: a piece waits that no check followed and no question was about.
 * A small one may wait alone, but several small ones may be one large change.
 */
export function needsCheck(pieces: readonly Piece[], checks: readonly Run[]): boolean {
  const waiting = pieces.filter(({ savedAt, wasAsked }) => !wasAsked && !isSettled(savedAt, checks));
  return waiting.length > 1 || waiting.some(({ isSmall }) => !isSmall());
}
