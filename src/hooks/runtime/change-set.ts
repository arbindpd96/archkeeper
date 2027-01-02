import { exactHash } from '../../core/hash.js';
import { isRecord } from '../../core/text.js';
import { readOwnState, readState, type StateWrite, writeState } from './state.js';

/** Where the proof part keeps what it said about which change. What a version before 0.5.0 left there counts no more. */
const PROOF_SAID = 'proof-stop';
/** Where the memory part keeps the change set it last asked about. */
export const MEMORY_ASKED = 'memory-stop.json';

/** Something that was said: in which session, by its hash, about what, and when, in milliseconds. */
export interface Told {
  readonly session: string;
  /** The failure or the change it was about; empty where the session says it all. */
  readonly about: string;
  readonly time: number;
}

/** What the proof part said so far. */
export interface Said {
  /** The change that the question about a check was last about. */
  readonly asked?: string | undefined;
  /** The questions about a check. */
  readonly askedAt?: readonly Told[] | undefined;
  /** For each session, the change that the sentence about its claim was about. */
  readonly claimed?: readonly Told[] | undefined;
  /** The failures that Claude was told of. */
  readonly failed?: readonly Told[] | undefined;
  /** Those that the person knows of, since Claude named them or the line for the person did. */
  readonly settled?: readonly Told[] | undefined;
  /** Those of them that came up once more after a change. */
  readonly reopened?: readonly Told[] | undefined;
  /** The sessions told twice in their turn. */
  readonly again?: readonly Told[] | undefined;
  /** Set once Claude said that it ran no check where the project has none. */
  readonly noCheck?: string | undefined;
  /** The counts of weaker tests, and the commit under a large change, that the person was told of. */
  readonly weaker?: string | undefined;
  readonly large?: string | undefined;
}
const LISTS = ['askedAt', 'claimed', 'failed', 'settled', 'reopened', 'again'] as const;

/**
 * The change set the proof sentences are about: a hash of HEAD and the names of the changed work files.
 * Names and no contents, so editing a file again keeps the set: the hook cannot tell the user's edits from Claude's.
 */
export function proofChangeSet(head: string, files: readonly string[]): string {
  return exactHash([head, ...files].join('\0'));
}

/** Of how many other sessions a list keeps what they were told, where it keeps one thing for each. */
const OTHER_SESSIONS = 9;

/** How many questions or failures a list keeps: a later one does not say what an earlier one was about. */
const MOST = 20;

/** What this session was told. */
export const ownIn = (list: readonly Told[] = [], session: string): readonly Told[] =>
  list.filter((one) => one.session === session);

/** What the newest other sessions were told. */
export const othersIn = (list: readonly Told[] = [], session: string): readonly Told[] =>
  list.filter((one) => one.session !== session).slice(-OTHER_SESSIONS);

/**
 * The questions so far.
 * One from a time to come, as after the clock went back, would hold for all work until then, so it does not count.
 */
export const questionsIn = ({ askedAt = [] }: Said): readonly Told[] =>
  askedAt.filter(({ time }) => time <= Date.now());

/** The list with what one session is told now. */
export const withNow = (list: readonly Told[] = [], session: string, ...abouts: string[]): Told[] =>
  [...list, ...abouts.map((about) => ({ session, about, time: Date.now() }))].slice(-MOST);

/** The same for failures, of which only the newest time counts. */
export const withTold = (list: readonly Told[] = [], session: string, failures: string[]): Told[] => {
  const others = list.filter((one) => one.session !== session || !failures.includes(one.about));
  return withNow(others, session, ...failures);
};

const isTold = (value: unknown): boolean =>
  isRecord(value) &&
  typeof value.session === 'string' &&
  typeof value.about === 'string' &&
  typeof value.time === 'number';

/** What was said so far in this folder; a file that is missing or damaged says nothing. */
export function readSaid(projectDir: string): Said {
  const said = readOwnState(projectDir, PROOF_SAID) ?? {};
  const isSound = LISTS.every((name) => {
    const list = said[name];
    return list === undefined || (Array.isArray(list) && list.every(isTold));
  });
  return isSound ? said : {};
}

/** Records what was said. */
export function writeSaid(projectDir: string, said: Said): StateWrite {
  return writeState(projectDir, PROOF_SAID, said);
}

/**
 * Lets proof and memory ask again after a failed test run, since what they settled is about work that is not done.
 * What the person knows stays said, and so does `again`, without which a turn whose tests keep failing never ends.
 * A record that cannot be cleared costs one question.
 */
export function forgetAsked(projectDir: string): void {
  const { asked, askedAt, claimed, failed, noCheck, ...kept } = readSaid(projectDir);
  // Another window may write its own words at this moment, so nothing is written where nothing is to forget.
  if ((asked ?? askedAt ?? claimed ?? failed ?? noCheck) !== undefined) writeSaid(projectDir, kept);
  if (readState(projectDir, MEMORY_ASKED) !== null) writeState(projectDir, MEMORY_ASKED, '');
}
