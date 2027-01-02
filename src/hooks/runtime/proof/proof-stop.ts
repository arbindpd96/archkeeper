import { BRAND } from '../../../core/brand.js';
import { exactHash } from '../../../core/hash.js';
import {
  bySession,
  proofChangeSet,
  readSaid,
  type Said,
  withQuestion,
  withSession,
  writeSaid,
} from '../change-set.js';
import { type Answer, type HookInput, noAnswer, type Payload, stringField } from '../io.js';
import type { HookContext } from '../launch.js';
import { isFeatureWork } from '../work-files.js';
import { type Kind, readLedger, type Run } from './ledger.js';
import { admitsFailure, claimsPass, claimsTests, saysNotRun } from './report.js';
import { largeLine, weakerLine } from './weaker.js';
import { newest, type WorkChange, workChange } from './work-change.js';
import { commitsOf, needsCheck, piecesOf } from './work-pieces.js';

// Fixed texts: they name no file and quote no message, since Claude reads a Stop hook's reason as the user's words.
const SENTENCES = {
  failed:
    'with a clear result failed, and no later run shows that it passes. Fix it if you caused it, else say plainly that it still fails. Do not call the task done.',
  claimed:
    'you wrote that it passes or works, but no test, type check, lint or build has passed since the last change. Run it now and show the result, or correct the sentence.',
  asked:
    'code changed and no test, type check, lint or build has passed since. Run the one that fits now, or end with "What I ran: not run" and the reason. If you changed no code, say only that.',
};
type Finding = keyof typeof SENTENCES;
const UNTESTED =
  'you wrote that the tests pass, but no test run has passed since the last change. Run them now and show the result, or correct the sentence.';
const NAMES: Partial<Record<Kind, string>> = { test: 'test run', types: 'type check', lint: 'lint run' };

/** Of how many other sessions the state keeps that they were told twice in their turn. */
const MOST_TOLD = 9;

/** A change whose repository has a commit. */
type Committed = WorkChange & { readonly head: string };

/** What a stop is judged by: the change, the runs after it, and what Claude wrote. */
interface Stop {
  readonly change: Committed;
  /** What the sentences are said once for. */
  readonly set: string;
  /** The checks that ended after the last save of any piece of work, the oldest first. */
  readonly after: readonly Run[];
  /** Those after the last save of a file that is still there; one may have been removed since. */
  readonly afterKept: readonly Run[];
  /** Work waits that no check followed and no question was about. */
  readonly isWaiting: boolean;
  readonly session: string;
  readonly message: string;
}

const setOf = ({ files, head }: Committed, commit: Run | undefined): string =>
  files.length > 0 || commit === undefined ? proofChangeSet(head, files) : commit.id;

// A list that is missing or damaged says that nothing was noted, not that nothing ran.
function stopOf(change: Committed, payload: Payload, message: string, said: Said): Stop | undefined {
  const ledger = readLedger(change.projectDir);
  if (typeof ledger === 'string') return undefined;
  const session = stringField(payload, 'session_id') ?? '';
  // After the clock went back, a check from a time to come would hold for all work until then.
  // A commit from then would be asked about at every stop, since nothing can follow it yet.
  const runs = ledger.runs.filter(({ at }) => at <= Date.now());
  const commits = commitsOf(runs, session);
  const set = setOf(change, commits.at(-1));
  const checks = runs.filter(({ kind }) => kind !== 'commit');
  const pieces = piecesOf({ change, commits, said, session: exactHash(session), set, checks });
  if (pieces.length === 0) return undefined;
  const since = (times: readonly number[]): Run[] => checks.filter(({ at }) => at > newest(times));
  return {
    change,
    set,
    after: since(pieces.map(({ savedAt }) => savedAt)),
    afterKept: since(pieces.map(({ keptAt }) => keptAt)),
    isWaiting: needsCheck(pieces, checks),
    session,
    message,
  };
}

// The last run of each kind whose result is known decides. Neither a clean lint nor a test run whose result a pipe hid
// says that a failed test passes now.
function openFailure({ after, session }: Stop): Run | undefined {
  return after.find(
    (run, at) =>
      run.ok === false &&
      run.session === session &&
      !after.slice(at).some((later) => later.kind === run.kind && later.ok === true),
  );
}

// Silence wherever it cannot tell: without a failure, a check whose result a pipe hid counts as passed.
const hasGood = (runs: readonly Run[], onlyTests = false): boolean =>
  runs.some(({ ok, kind }) => ok !== false && (!onlyTests || kind === 'test'));

// A claim about tests needs a test run, and any other claim takes any check.
function findingOf(stop: Stop): Finding | undefined {
  const { afterKept, isWaiting, message } = stop;
  const isClaimed = claimsPass(message);
  if (openFailure(stop)) return !isClaimed && admitsFailure(message) ? undefined : 'failed';
  if (isClaimed && !hasGood(afterKept, claimsTests(message))) return 'claimed';
  return isWaiting && !saysNotRun(message) ? 'asked' : undefined;
}

function sentenceOf(finding: Finding, stop: Stop): string {
  const kind = finding === 'failed' ? openFailure(stop)?.kind : undefined;
  if (kind !== undefined) return `the last ${NAMES[kind] ?? kind} ${SENTENCES.failed}`;
  return finding === 'claimed' && claimsTests(stop.message) ? UNTESTED : SENTENCES[finding];
}

// What a session wrote or ran is its own matter. Whether the question was asked already, each piece of work knows.
function wasSaid(said: Said, finding: Finding, { set, session }: Stop): boolean {
  return finding !== 'asked' && bySession(said[finding]).get(exactHash(session)) === set;
}

function markOf(said: Said, finding: Finding, { set, session }: Stop): Said {
  const own = exactHash(session);
  if (finding === 'failed') return { failed: withSession(said.failed, own, set) };
  const askedAt = withQuestion(said, own);
  // A claim that Claude then corrected needs no second sentence.
  return finding === 'asked'
    ? { asked: set, askedAt }
    : { claimed: withSession(said.claimed, own, set), askedAt };
}

/** What to say, and what to record as said once it is. */
interface Saying {
  readonly text?: string;
  readonly mark: Said;
}
const NOTHING: Saying = { mark: {} };

const isProven = (stop: Stop): boolean =>
  openFailure(stop) === undefined && stop.after.some((run) => run.ok === true);

// Once a check passed, the next false claim or silent failure is a new one.
function forgotten(said: Said): Said {
  const isEmpty = said.claimed === undefined && said.failed === undefined;
  return isEmpty ? {} : { claimed: undefined, failed: undefined };
}

// Within a turn that a hook sent back, Claude hears of a claim or a failure once more, and gets no question.
// Not stopHookActive, which reads a missing field as false: that is doubt, and doubt lets Claude stop.
function maySay(finding: Finding, active: unknown, mayRepeat: boolean): boolean {
  return active === false || (active === true && finding !== 'asked' && mayRepeat);
}

interface ToldAgain {
  readonly session: string;
  readonly wasTold: boolean;
  readonly others: readonly string[];
}

function toldAgain({ again = '' }: Said, stop: Stop): ToldAgain {
  const session = exactHash(stop.session);
  const told = again.split(' ').filter((one) => one !== '');
  const others = told.filter((one) => one !== session).slice(-MOST_TOLD);
  return { session, wasTold: told.includes(session), others };
}

function toClaude(change: Committed, payload: Payload, said: Said, mayRepeat: boolean): Saying {
  const message = stringField(payload, 'last_assistant_message') ?? '';
  const stop = message.trim() === '' ? undefined : stopOf(change, payload, message, said);
  return stop === undefined ? NOTHING : sayingOf(stop, payload.stop_hook_active, said, mayRepeat);
}

function sayingOf(stop: Stop, active: unknown, said: Said, mayRepeat: boolean): Saying {
  const { wasTold, others, session } = toldAgain(said, stop);
  const mark = active === false && wasTold ? { again: others.join(' ') } : {};
  const finding = findingOf(stop);
  if (finding === undefined) return { mark: { ...mark, ...(isProven(stop) ? forgotten(said) : {}) } };
  if (!maySay(finding, active, mayRepeat && !wasTold) || wasSaid(said, finding, stop)) return { mark };
  const again = active === true ? { again: [...others, session].join(' ') } : mark;
  const text = `${BRAND.displayName} proof: ${sentenceOf(finding, stop)}`;
  return { text, mark: { ...again, ...markOf(said, finding, stop) } };
}

// The weaker tests are told again once their counts differ, and the size once for each commit to build on. Told by the
// change set, each new file would repeat both lines.
function toPerson(change: Committed, { weaker: told, large: toldFor }: Said): Saying {
  const weaker = weakerLine(change);
  const counts = weaker === undefined ? told : exactHash(`${change.head}\0${weaker}`);
  const large = toldFor === change.head ? undefined : largeLine(change);
  const text = [counts === told ? undefined : weaker, large].filter((line) => line !== undefined).join('\n');
  if (text === '') return NOTHING;
  return { text, mark: { weaker: counts, large: large === undefined ? toldFor : change.head } };
}

/**
 * The proof part of a stop: whether a check passed after the last change, by the list of what ran.
 * It sends Claude back with one sentence, each once for a change set; a turn sent back already only if `mayRepeat`.
 * The person alone hears of weaker tests and of a large change.
 */
export function proofAnswer(
  { payload, problem }: HookInput,
  { projectDir }: HookContext,
  mayRepeat = true,
): Answer {
  if (problem !== undefined) return noAnswer(`turn: ${problem}, so proof said nothing`);
  const found = workChange(projectDir, isFeatureWork);
  if (found === undefined) return noAnswer('turn: git could not say what changed, so proof said nothing');
  if (found.head === undefined) return noAnswer();
  const change = { ...found, head: found.head };
  const said = readSaid(projectDir);
  const claude = toClaude(change, payload, said, mayRepeat);
  const person = toPerson(change, said);
  const marks = { ...claude.mark, ...person.mark };
  if (Object.keys(marks).length === 0) return noAnswer();
  if (!writeSaid(projectDir, { ...said, ...marks }).written) {
    return noAnswer('turn: proof said nothing, since it could not write its state');
  }
  return answerOf(claude.text, person.text);
}

function answerOf(reason: string | undefined, systemMessage: string | undefined): Answer {
  if (reason === undefined && systemMessage === undefined) return noAnswer();
  const back = reason === undefined ? {} : { decision: 'block', reason };
  return { kind: 'done', output: { ...back, ...(systemMessage === undefined ? {} : { systemMessage }) } };
}
