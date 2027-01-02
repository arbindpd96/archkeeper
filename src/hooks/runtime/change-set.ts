import { exactHash, HASH } from '../../core/hash.js';
import { isRecord } from '../../core/text.js';
import { readState, type StateWrite, writeState } from './state.js';

/** Where the proof part keeps what it said about which change. Before 0.5.0 it held one hash, of `asked`. */
const PROOF_SAID = 'proof-stop';
/** Where the memory part keeps the change set it last asked about. */
export const MEMORY_ASKED = 'memory-stop.json';

/** What the proof part says once: three sentences to Claude and three lines for the person. */
export type SaidKey = 'asked' | 'askedAt' | 'claimed' | 'failed' | 'failing' | 'weaker' | 'large' | 'again';
/**
 * For each of them, the change it was last said about, and for `claimed` and `failed` that of each session.
 * `askedAt` is when which session was asked to run a check. `again` holds the sessions told twice in their turn.
 * `failing` is, for each session, the kind of check whose failure the person was told of.
 */
export type Said = Readonly<Partial<Record<SaidKey, string | undefined>>>;

/**
 * The change set the proof sentences are about: a hash of HEAD and the names of the changed work files.
 * Names and no contents, so editing a file again keeps the set: the hook cannot tell the user's edits from Claude's.
 */
export function proofChangeSet(head: string, files: readonly string[]): string {
  return exactHash([head, ...files].join('\0'));
}

/** Of how many sessions the state keeps what they were told. */
const MOST_SESSIONS = 10;

/** How many questions it keeps: a later one to the same session does not say what an earlier one was about. */
const MOST_QUESTIONS = 20;

type Pair = readonly [session: string, value: string];

function pairsIn(list = ''): Pair[] {
  const pairs = list.split(' ').map((one) => one.split(':'));
  return pairs.flatMap(([session = '', value]): Pair[] => (value === undefined ? [] : [[session, value]]));
}

const listOf = (pairs: readonly Pair[]): string => pairs.map((pair) => pair.join(':')).join(' ');

/** What a part of the record holds for each session, by the session's hash. */
export const bySession = (list?: string): ReadonlyMap<string, string> => new Map(pairsIn(list));

/**
 * The questions so far: the hash of the session that got one, and when, in milliseconds.
 * One from a time to come, as after the clock went back, would hold for all work until then, so it does not count.
 */
export function questionsIn({ askedAt }: Said): { readonly session: string; readonly time: number }[] {
  const questions = pairsIn(askedAt).map(([session, time]) => ({ session, time: Number(time) }));
  return questions.filter(({ time }) => time <= Date.now());
}

/** The questions with one more, asked now. */
export function withQuestion({ askedAt }: Said, session: string): string {
  return listOf([...pairsIn(askedAt), [session, String(Date.now())] as const].slice(-MOST_QUESTIONS));
}

/** The same with a new value for one session, as the newest. */
export function withSession(list: string | undefined, session: string, value: string): string {
  const others = [...bySession(list)].filter(([one]) => one !== session).slice(1 - MOST_SESSIONS);
  return listOf([...others, [session, value]]);
}

/** What was said so far; a file that is missing or damaged says nothing. */
export function readSaid(projectDir: string): Said {
  const text = readState(projectDir, PROOF_SAID) ?? '';
  if (HASH.test(text)) return { asked: text };
  try {
    const value: unknown = JSON.parse(text);
    const entries = isRecord(value) ? Object.entries(value) : [];
    return Object.fromEntries(entries.filter(([, set]) => typeof set === 'string'));
  } catch {
    return {};
  }
}

/** Records what was said. */
export function writeSaid(projectDir: string, said: Said): StateWrite {
  return writeState(projectDir, PROOF_SAID, `${JSON.stringify(said)}\n`);
}

/**
 * Lets proof and memory ask again after a failed test run, since what they settled is about work that is not done.
 * The lines for the person stay said, and so does `again`, without which a turn whose tests keep failing never ends.
 * A record that cannot be cleared costs one question.
 */
export function forgetAsked(projectDir: string): void {
  const { failing, weaker, large, again, ...asked } = readSaid(projectDir);
  if (Object.keys(asked).length > 0) writeSaid(projectDir, { failing, weaker, large, again });
  if (readState(projectDir, MEMORY_ASKED) !== null) writeState(projectDir, MEMORY_ASKED, '');
}
