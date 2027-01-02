import { BRAND } from '../../../core/brand.js';
import { exactHash } from '../../../core/hash.js';
import {
  othersIn,
  ownIn,
  questionsIn,
  readSaid,
  type Said,
  withNow,
  withTold,
  writeSaid,
} from '../change-set.js';
import { type Answer, type HookInput, noAnswer, type Payload, stopAnswer, stringField } from '../io.js';
import type { HookContext } from '../launch.js';
import { isFeatureWork } from '../work-files.js';
import {
  type Committed,
  failureKey,
  type Finding,
  findingOf,
  hasNoCheck,
  isAdmitted,
  nameOf,
  openFailures,
  sentenceOf,
  type Stop,
  stopOf,
  untriedFailures,
  wasToldOf,
} from './finding.js';
import { namesFailureOf, saysNotRun } from './report.js';
import { largeLine, weakerLine } from './weaker.js';
import { lookAt } from './work-change.js';

/** What to say, and what to record as said once it is. */
interface Saying {
  /** For Claude, which it sends back. */
  readonly text?: string;
  /** For the person. */
  readonly line?: string;
  readonly mark: Said;
  /** Nothing the session wrote waits for a question any more. */
  readonly isSettled?: boolean;
}
const NOTHING: Saying = { mark: {} };

/** What the other parts of the stop did. */
interface Others {
  /** The test check told the person how the tests stand, so a turn sent back already may end. */
  readonly haveTold: boolean;
  /** What it told is that they fail. */
  readonly haveFailed: boolean;
  /** The notes send Claude back. */
  readonly goOn: boolean;
  /** The session may have written what waits; else that is the work of somebody else. */
  readonly hasWritten: boolean;
  /** Forgets that it wrote, once its work was asked about or found checked. */
  readonly settle: () => void;
}

// A false claim is answered once for a change, and again once a check failed after that. A failure and a piece of work
// are spoken of once too, and `findingOf` leaves them out from then on. A check that passed, or that fails in another
// way, makes a new failure.
function wasSaid(said: Said, { what }: Finding, { set, own, session, checks }: Stop): boolean {
  if (what !== 'claimed' || !ownIn(said.claimed, own).some(({ about }) => about === set)) return false;
  const answered = ownIn(questionsIn(said), own).at(-1)?.time ?? 0;
  return !checks.some((run) => run.session === session && run.ok === false && run.at > answered);
}

function markOf(said: Said, finding: Finding, stop: Stop): Said {
  const { set, own } = stop;
  if (finding.what === 'failed') return { failed: withTold(said.failed, own, [failureKey(finding.failure)]) };
  // Each of the others asks for a run, so a failure that was not tried again has had its one more time.
  const untried = untriedFailures(stop, said).map(failureKey);
  const reopened = untried.length > 0 ? { reopened: withTold(said.reopened, own, untried) } : {};
  if (finding.what === 'untried') return reopened;
  const askedAt = withNow(said.askedAt, own, set);
  // A claim that Claude then corrected needs no second sentence.
  const claimed = withNow(othersIn(said.claimed, own), own, set);
  return { ...reopened, ...(finding.what === 'asked' ? { asked: set } : { claimed }), askedAt };
}

const asKnown = (said: Said, { own }: Stop, failures: Stop['checks']): Said =>
  failures.length === 0 ? {} : { settled: withTold(said.settled, own, failures.map(failureKey)) };

// Once a check passed, the next false claim is a new one.
const isProven = ({ after, session, hasWork }: Stop): boolean =>
  hasWork && openFailures(after, session).length === 0 && after.some((run) => run.ok === true);

function markOfSilence(said: Said, stop: Stop): Said {
  const { checks, session, message } = stop;
  const named = openFailures(checks, session).filter(({ kind }) => namesFailureOf(message, kind));
  return {
    ...(said.claimed !== undefined && isProven(stop) ? { claimed: undefined } : {}),
    ...(said.noCheck === undefined && saysNotRun(message) && hasNoCheck(stop) ? { noCheck: 'said' } : {}),
    ...asKnown(said, stop, named),
  };
}

// Claude hears of a finding at the first stop of a turn. In a turn that a hook sent back already it hears once more at
// most, and never that code is unchecked.
// Not stopHookActive, which reads a missing field as false: that is doubt, and doubt lets Claude stop.
const maySay = ({ what }: Finding, active: unknown, mayRepeat: boolean): boolean =>
  active === false || (active === true && what !== 'asked' && mayRepeat);

function sayingOf(stop: Stop, active: unknown, said: Said, mayRepeat: boolean): Saying {
  const { own } = stop;
  const wasTold = ownIn(said.again, own).length > 0;
  const others = othersIn(said.again, own);
  const mark = active === false && wasTold ? { again: others } : {};
  const finding = stop.hasWork ? findingOf(stop, said) : undefined;
  if (finding === undefined) return { mark: { ...mark, ...markOfSilence(said, stop) } };
  if (!maySay(finding, active, mayRepeat && !wasTold) || wasSaid(said, finding, stop)) return { mark };
  const again = active === true ? { again: withNow(others, own, '') } : mark;
  const text = `${BRAND.displayName} proof: ${sentenceOf(finding, stop)}`;
  return { text, mark: { ...again, ...markOf(said, finding, stop) } };
}

// What Claude's own message admits, the person reads there.
function hiddenFailure(stop: Stop, said: Said): Saying {
  const { after, checks, session } = stop;
  const known = ownIn(said.settled, stop.own);
  const hidden = openFailures(after, session).find((run) => !wasToldOf(known, run, checks));
  if (hidden === undefined || isAdmitted(stop)) return NOTHING;
  const line = `${BRAND.displayName}: the last ${nameOf(hidden.kind)} failed, and none has passed since.`;
  return { line, mark: asKnown(said, stop, [hidden]) };
}

function atTheEnd(stop: Stop, said: Said, { haveTold, haveFailed }: Others): Saying {
  if (!haveTold) return hiddenFailure(stop, said);
  if (!haveFailed) return NOTHING;
  const { after, session } = stop;
  // The test check's own line told the person of every failed test of the session.
  const failed = after.filter((run) => run.kind === 'test' && run.ok === false && run.session === session);
  return { mark: asKnown(said, stop, failed) };
}

function toClaude(change: Committed, payload: Payload, said: Said, others: Others): Saying {
  const { haveTold, hasWritten } = others;
  const message = stringField(payload, 'last_assistant_message') ?? '';
  const found = message.trim() === '' ? undefined : stopOf(change, payload, message, said);
  if (found === undefined) return NOTHING;
  const stop = { ...found, hasWritten, isWaiting: hasWritten && found.isWaiting };
  const saying = sayingOf(stop, payload.stop_hook_active, said, !haveTold);
  const isSettled = stop.isDone || saying.text !== undefined || saysNotRun(message);
  // A turn that goes on may still mend a failure.
  const isOver = saying.text === undefined && !others.goOn && stop.hasWork;
  const last = isOver ? atTheEnd(stop, said, others) : NOTHING;
  return { ...saying, ...last, mark: { ...saying.mark, ...last.mark }, isSettled };
}

// The weaker tests are told again once their counts differ, and the size once for each commit to build on. Told by the
// change set, each new file would repeat both lines.
function toPerson(
  change: Committed,
  { weaker: told, large: toldFor }: Said,
  hasWritten: boolean,
  failing?: string,
): Saying {
  const weaker = weakerLine(change);
  const counts = weaker === undefined ? told : exactHash(`${change.head}\0${weaker}`);
  const large = toldFor === change.head || !hasWritten ? undefined : largeLine(change);
  const lines = [failing, counts === told ? undefined : weaker, large];
  const line = lines.filter((one) => one !== undefined).join('\n');
  if (line === '') return NOTHING;
  return { line, mark: { weaker: counts, large: large === undefined ? toldFor : change.head } };
}

/**
 * The proof part of a stop: whether a check passed after the last change, by the list of what ran.
 * It sends Claude back with one sentence, when {@link maySay} allows it and it was not said before.
 * The person alone hears of a check that still fails at the end of a turn, of weaker tests and of a large change.
 */
export function proofAnswer(
  { payload }: HookInput,
  { projectDir, look = lookAt(projectDir) }: HookContext,
  others: Others,
): Answer {
  const found = look.change(isFeatureWork);
  if (found === undefined) return noAnswer('git could not say what changed, so proof said nothing');
  if (found.head === undefined) return noAnswer();
  const change = { ...found, head: found.head };
  const said = readSaid(projectDir);
  const claude = toClaude(change, payload, said, others);
  const person = toPerson(change, said, others.hasWritten, claude.line);
  const marks = { ...claude.mark, ...person.mark };
  if (Object.keys(marks).length > 0 && !writeSaid(projectDir, { ...said, ...marks }).written) {
    return noAnswer('proof said nothing, since it could not write its state');
  }
  if (claude.isSettled === true) others.settle();
  return stopAnswer(claude.text, person.line);
}
