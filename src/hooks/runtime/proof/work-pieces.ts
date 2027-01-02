import { ownIn, questionsIn, type Said } from '../change-set.js';
import { FEW_FILES, fileIds, type Run } from './ledger.js';
import { sizeOf } from './weaker.js';
import { newest, type WorkChange } from './work-change.js';

/** Changes up to this many lines together need no check, and no notes. */
export const SMALL = 10;

/** What a check has to follow: all that is not committed yet is one piece, and so is each commit of the session. */
export interface Piece {
  /** When it was last changed, in milliseconds. */
  readonly savedAt: number;
  /** The same without the files that are gone, whose time is only a guess. */
  readonly keptAt: number;
  /** Whether a question was already about it. */
  readonly wasAsked: boolean;
  readonly size: () => Size;
}

/** How many lines changed, and the ids of the files they are in. */
interface Size {
  readonly lines: number;
  readonly files: readonly string[];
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

// Where the count may not be complete, the change may be a large one. A new lock file is work, so it counts too.
function openSize(change: WorkChange): Size {
  const { lines, isAll } = sizeOf(change, () => true);
  return { lines: isAll ? lines : Infinity, files: fileIds([...change.tracked, ...change.untracked]) };
}

// Files are counted once, also one that several commits changed.
function isSmall(sizes: readonly Size[]): boolean {
  const files = new Set(sizes.flatMap((size) => size.files));
  return files.size <= FEW_FILES && sizes.reduce((total, { lines }) => total + lines, 0) <= SMALL;
}

/** Whether a change is up to 10 lines in at most three files. */
export const isSmallChange = (change: WorkChange): boolean => isSmall([openSize(change)]);

// What is not committed belongs to everybody, so a question to any session was about it. Saved again since, the same
// files are still the same change, until a check settles it: what comes after that is new work.
function openPiece({ change, said, session, set, checks }: Scene): Piece {
  const { savedAt, keptAt } = change;
  const questions = questionsIn(said).map(({ time }) => time);
  const wasAskedSinceTheSave = questions.some((time) => savedAt <= time);
  const wasAskedForTheseFiles =
    said.asked === set || ownIn(said.claimed, session).some(({ about }) => about === set);
  const wasCheckedSinceTheQuestion = questions.length > 0 && isSettled(newest(questions), checks);
  // A file that is gone, or whose time is still to come, does not tell that anything was saved after the check.
  const wasSavedSinceTheCheck = keptAt <= Date.now() && !isSettled(keptAt, checks);
  const isNewWork = wasCheckedSinceTheQuestion && wasSavedSinceTheCheck;
  const wasAsked = wasAskedSinceTheSave || (wasAskedForTheseFiles && !isNewWork);
  return { savedAt, keptAt, wasAsked, size: () => openSize(change) };
}

// A question to the session itself was about its commits. One to another session was about this work only if it was
// not committed yet.
function commitPiece(
  { said, session }: Scene,
  { at, changedAt = at, keptAt = changedAt, lines = Infinity, files = [] }: Run,
): Piece {
  // A clock that runs ahead gives a file a time to come, which no check and no question would ever reach.
  const savedAt = Math.min(changedAt, at);
  const wasAsked = questionsIn(said).some(
    (question) => savedAt <= question.time && (question.session === session || question.time < at),
  );
  return { savedAt, keptAt: Math.min(keptAt, at), wasAsked, size: () => ({ lines, files }) };
}

/** All pieces of work at a stop. */
export function piecesOf(scene: Scene): Piece[] {
  const open = scene.change.files.length > 0 ? [openPiece(scene)] : [];
  return [...open, ...scene.commits.map((commit) => commitPiece(scene, commit))];
}

/** The pieces that no check followed and no question was about. */
export const waitingIn = (pieces: readonly Piece[], checks: readonly Run[]): Piece[] =>
  pieces.filter(({ savedAt, wasAsked }) => !wasAsked && !isSettled(savedAt, checks));

/** Whether Claude has to be asked about the pieces that wait: together more than 10 lines, or more than three files. */
export const needsCheck = (waiting: readonly Piece[]): boolean => !isSmall(waiting.map(({ size }) => size()));
