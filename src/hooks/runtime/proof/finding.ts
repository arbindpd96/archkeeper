import { exactHash } from '../../../core/hash.js';
import { ownIn, proofChangeSet, type Said, type Told } from '../change-set.js';
import { type Payload, sessionOf } from '../io.js';
import { type Kind, readLedger, type Run } from './ledger.js';
import { namesCheck } from './names-check.js';
import {
  admitsFailure,
  claimsDone,
  claimsMended,
  claimsPass,
  claimsPassOf,
  claimsTests,
  saysNotRun,
} from './report.js';
import { isTestFile } from './weaker.js';
import { newest, type WorkChange } from './work-change.js';
import { commitsOf, needsCheck, piecesOf, waitingIn } from './work-pieces.js';

// Fixed texts: they name no file and quote no message, since Claude reads a Stop hook's reason as the user's words.
const FAILED = 'with a clear result failed, and no later run shows that it passes.';
const PIPED = ' A pipe or a command behind it hides the result, so run it alone.';
const MEND = ' Fix it if you caused it, else say plainly that it still fails. Do not call the task done.';
const CLAIMED =
  'you wrote that it passes or works, but no test, type check, lint or build has passed since the last change. Run it now and show the result, or correct the sentence.';
const ASKED =
  'code changed and no test, type check, lint or build has passed since. Run the one that fits now, or answer with one line: "What I ran: not run", and why. If you changed no code, say only that.';
const UNTESTED =
  'you wrote that the tests pass, but no test run has passed since the last change. Run them now and show the result, or correct the sentence.';
const NAMES: Partial<Record<Kind, string>> = { test: 'test run', types: 'type check', lint: 'lint run' };

/** The kind of a check as sentences name it. */
export const nameOf = (kind: Kind): string => NAMES[kind] ?? kind;

/**
 * What Claude is sent back for: a failure nobody named, one not tried again after a change, a false claim, or unchecked
 * code. A claim may have a failure that disproves it.
 */
export type Finding =
  | { readonly what: 'failed' | 'untried'; readonly failure: Run }
  | { readonly what: 'claimed'; readonly failure?: Run }
  | { readonly what: 'asked' };

/** A change whose repository has a commit. */
export type Committed = WorkChange & { readonly head: string };

/** What a stop is judged by: the change, the runs after it, and what Claude wrote. */
export interface Stop {
  readonly change: Committed;
  /** What the sentence about a claim is said once for. */
  readonly set: string;
  /** Something changed, or the session made a commit. */
  readonly hasWork: boolean;
  /** Every check in the list, the oldest first. */
  readonly checks: readonly Run[];
  /** The checks that ended after the last save of any piece of work. */
  readonly after: readonly Run[];
  /** Those after the last save of a file that is still there; one may have been removed since. */
  readonly afterKept: readonly Run[];
  /** A check followed all work, if only a failed one of another session, or a question was about it. */
  readonly isDone: boolean;
  /** Else, and more of it than a small change. */
  readonly isWaiting: boolean;
  /** The session may have written since it was last asked about its work. */
  readonly hasWritten: boolean;
  readonly session: string;
  /** The session's hash, which what was said goes by. */
  readonly own: string;
  readonly message: string;
}

const setOf = ({ files, head }: Committed, commit: Run | undefined): string =>
  files.length > 0 || commit === undefined ? proofChangeSet(head, files) : commit.id;

/** What a stop is judged by. A list of runs that is missing or damaged says nothing, so there is nothing to judge. */
export function stopOf(
  change: Committed,
  payload: Payload,
  message: string,
  said: Said,
): Omit<Stop, 'hasWritten'> | undefined {
  const ledger = readLedger(change.projectDir);
  if (ledger === undefined) return undefined;
  const session = sessionOf(payload);
  // After the clock went back, a check from a time to come would hold for all work until then.
  // A commit from then would be asked about at every stop, since nothing can follow it yet.
  const runs = ledger.runs.filter(({ at }) => at <= Date.now());
  const commits = commitsOf(runs, session);
  const set = setOf(change, commits.at(-1));
  const checks = runs.filter(({ kind }) => kind !== 'commit');
  const own = exactHash(session);
  const settled = ownIn(said.settled, own);
  // A run that fails in the way the person knows of answers the question about a check, as one that passed does.
  const answers = checks.map((run) => (wasToldOf(settled, run, checks) ? { ...run, ok: null } : run));
  const pieces = piecesOf({ change, commits, said, session: own, set, checks: answers });
  const since = (times: readonly number[]): Run[] => checks.filter(({ at }) => at > newest(times));
  const after = since(pieces.map(({ savedAt }) => savedAt));
  const waiting = after.length > 0 ? [] : waitingIn(pieces, answers);
  return {
    change,
    set,
    hasWork: pieces.length > 0,
    checks,
    after,
    afterKept: since(pieces.map(({ keptAt }) => keptAt)),
    isDone: waiting.length === 0,
    isWaiting: needsCheck(waiting),
    session,
    own,
    message,
  };
}

/**
 * The failures of a session that no later run settled, at most one for each kind of check.
 * Neither a clean lint nor a test run whose result a pipe hid says that a failed test passes now.
 */
export function openFailures(runs: readonly Run[], session: string): Run[] {
  return runs.filter((run, at) => {
    const isOver = ({ kind, ok, session: by }: Run): boolean =>
      kind === run.kind && (ok === true || (ok === false && by === session));
    return run.ok === false && run.session === session && !runs.slice(at + 1).some(isOver);
  });
}

/** What tells one failure from another: what its output says apart from numbers, else the command. */
export const failureKey = ({ signature, id }: Run): string => signature ?? id;

/** Whether a failure was spoken of already, and no check of its kind passed since. */
export function wasToldOf(told: readonly Told[], run: Run, checks: readonly Run[]): boolean {
  return told.some(({ about, time }) => {
    const hasPassedSince = checks.some(({ kind, ok, at }) => kind === run.kind && ok === true && at > time);
    return about === failureKey(run) && time <= Date.now() && !hasPassedSince;
  });
}

/** Whether the message says itself that something fails or was not run. */
export const isAdmitted = ({ message }: Stop): boolean => !claimsPass(message) && admitsFailure(message);

// Silence wherever it cannot tell: without a failure, a check whose result a pipe hid counts as passed.
const hasGood = (runs: readonly Run[], onlyTests = false): boolean =>
  runs.some(({ ok, kind }) => ok !== false && (!onlyTests || kind === 'test'));

// A claim about tests needs a test run, and any other claim takes any check.
const isUnfounded = ({ afterKept, message }: Stop): boolean =>
  claimsPass(message) && !hasGood(afterKept, claimsTests(message));

/** Whether the project has no check: its files name none, the change holds no test, and none ever ran. */
export const hasNoCheck = ({ checks, change }: Stop): boolean =>
  checks.length === 0 &&
  ![...change.tracked, ...change.untracked].some(isTestFile) &&
  !namesCheck(change.projectDir);

// A claim that the failed check passes is answered, whoever knows of the failure.
function failuresToTell(stop: Stop, said: Said): Run[] {
  if (isAdmitted(stop)) return [];
  return openFailures(stop.after, stop.session).filter(
    (run) => !wasToldOf(said.settled ?? [], run, stop.checks) || claimsPassOf(stop.message, run.kind),
  );
}

/** The settled failures after which this session wrote, without a new try: a later run of a check of that kind. */
export function untriedFailures(stop: Stop, said: Said, tries = stop.after): Run[] {
  const { checks, session } = stop;
  if (!stop.hasWritten || isAdmitted(stop)) return [];
  const settled = ownIn(said.settled, stop.own);
  return openFailures(checks, session).filter(
    (run) => wasToldOf(settled, run, checks) && !tries.some(({ kind }) => kind === run.kind),
  );
}

// "Fixed" is not true after a run that failed once more, while "done" may be about something else then.
function disprovedBy(stop: Stop, said: Said): Run | undefined {
  if (claimsMended(stop.message)) {
    return untriedFailures(
      stop,
      said,
      stop.after.filter(({ ok }) => ok !== false),
    )[0];
  }
  return claimsDone(stop.message) ? untriedFailures(stop, said)[0] : undefined;
}

// Work that waits comes first, since the question about it asks for a run too.
function unchecked(stop: Stop, said: Said): Finding | undefined {
  if (stop.isWaiting && !saysNotRun(stop.message)) {
    return said.noCheck !== undefined && hasNoCheck(stop) ? undefined : { what: 'asked' };
  }
  const failure = disprovedBy(stop, said);
  if (failure !== undefined) return { what: 'claimed', failure };
  const reopened = ownIn(said.reopened, stop.own);
  const quiet = untriedFailures(stop, said).find((run) => !wasToldOf(reopened, run, stop.checks));
  return quiet === undefined ? undefined : { what: 'untried', failure: quiet };
}

/** What a stop found. A failure that Claude was told of, and a piece of work it was asked about, are no finding. */
export function findingOf(stop: Stop, said: Said): Finding | undefined {
  const heard = ownIn(said.failed, stop.own);
  const failures = failuresToTell(stop, said);
  const failure = failures.find((run) => !wasToldOf(heard, run, stop.checks));
  if (failure !== undefined) return { what: 'failed', failure };
  if (isUnfounded(stop)) return { what: 'claimed' };
  // A narrower run may have passed before the one that failed.
  const disproof = failures.find(({ kind }) => claimsPassOf(stop.message, kind));
  return disproof === undefined ? unchecked(stop, said) : { what: 'claimed', failure: disproof };
}

function failureSentence({ kind, at }: Run, { after }: Stop): string {
  const isHidden = after.some((run) => run.kind === kind && run.at > at && run.ok === null);
  return `the last ${nameOf(kind)} ${FAILED}${isHidden ? PIPED : ''}${MEND}`;
}

/** The sentence that Claude reads for a finding. */
export function sentenceOf(finding: Finding, stop: Stop): string {
  if (finding.what === 'asked') return ASKED;
  if (finding.failure !== undefined) return failureSentence(finding.failure, stop);
  return claimsTests(stop.message) ? UNTESTED : CLAIMED;
}
