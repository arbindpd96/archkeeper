import { readFileSync } from 'node:fs';
import { BRAND } from '../../core/brand.js';
import { isRecord } from '../../core/text.js';

/** A hook payload as Claude Code sends it on stdin; every field is read defensively (reference §1.4). */
export type Payload = Readonly<Record<string, unknown>>;

/** The payload read from stdin, with why it was replaced by `{}` when stdin held no JSON object. */
export interface HookInput {
  readonly payload: Payload;
  readonly problem?: string;
}

/** A PreToolUse permission decision a guard returns (reference §1.5). */
export type Decision = 'allow' | 'ask' | 'deny';

/** The JSON a hook prints on stdout with exit 0. */
export type HookOutput = Readonly<Record<string, unknown>>;

/**
 * What a hook answers: one of two kinds, never both at once (ADR-0015).
 * `done` is exit 0, with optional JSON on stdout and an optional one-line note on stderr.
 * `refuse` is exit 2, with a message on stderr that Claude Code shows Claude.
 */
export type Answer =
  | {
      readonly kind: 'done';
      readonly output?: HookOutput;
      readonly note?: string | undefined;
      /** Plain text on stdout where there is no JSON, for an event that reads it, such as PreCompact. */
      readonly plain?: string;
    }
  | { readonly kind: 'refuse'; readonly message: string };
/** An answer with exit 0. */
export type Done = Extract<Answer, { readonly kind: 'done' }>;

/** Where a hook writes its answer. */
export interface HookStreams {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

const unread = (problem: string): HookInput => ({ payload: {}, problem });

/** Reads a hook payload from text: `{}` with the problem named when it is empty, not JSON or not an object. */
export function parseInput(text: string): HookInput {
  if (text.trim() === '') return unread('stdin was empty');
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? { payload: value } : unread('stdin was not a JSON object');
  } catch {
    return unread('stdin was not valid JSON');
  }
}

/** Reads the payload Claude Code sends on stdin; a stdin that cannot be read counts as empty. */
export function readInput(): HookInput {
  try {
    return parseInput(readFileSync(0, 'utf8'));
  } catch {
    return unread('stdin could not be read');
  }
}

/** Reads a string field of an object, or undefined when it is missing or not a string. */
export function stringField(record: unknown, name: string): string | undefined {
  if (!isRecord(record)) return undefined;
  const value = record[name];
  return typeof value === 'string' ? value : undefined;
}

/** The session a payload is of; empty when it names none, so that such calls count as one session. */
export const sessionOf = (payload: Payload): string => stringField(payload, 'session_id') ?? '';

/**
 * Whether the block of a Stop hook already keeps Claude working, so that a hook can return at once and never loops.
 * Any value of `stop_hook_active` but false counts. A missing field reads as false.
 */
export function stopHookActive(payload: Payload): boolean {
  const active = payload.stop_hook_active;
  return active !== undefined && active !== false;
}

/** An answer with nothing to say: exit 0 and no output, which lets a tool call go on. */
export function noAnswer(note?: string): Done {
  return { kind: 'done', note };
}

/** A PreToolUse permission decision whose reason names the guard, as Claude and the user see it. */
export function permission(decision: Decision, reason: string): Done {
  const output = {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: decision,
      permissionDecisionReason: `${BRAND.displayName} guard: ${reason}`,
    },
  };
  return { kind: 'done', output };
}

/** What ends a context that was cut at its cap. */
export const TRUNCATED = '\n…(truncated)';

// Cuts at most `end` UTF-16 units, never between the halves of a surrogate pair.
function cutAt(text: string, end: number): string {
  const last = text.charCodeAt(end - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? end - 1 : end);
}

/**
 * Context injected into Claude's session, cut to `cap` characters so it stays inside its budget (ADR-0017).
 * A cap is always far above the length of the mark that ends a cut text.
 */
export function additionalContext(event: string, text: string, cap: number): Done {
  const cut = text.length <= cap ? text : `${cutAt(text, cap - TRUNCATED.length)}${TRUNCATED}`;
  return { kind: 'done', output: { hookSpecificOutput: { hookEventName: event, additionalContext: cut } } };
}

/** A `decision: block` answer, which keeps Claude working on Stop or blocks on PostToolUse (reference §1.5). */
export function block(reason: string): Answer {
  return { kind: 'done', output: { decision: 'block', reason } };
}

/** A message for the user, not for Claude, which lets the action stand (reference §1.5); `note` goes to stderr. */
export function systemMessage(text: string, note?: string): Answer {
  return { ...noAnswer(note), output: { systemMessage: text } };
}

/** An answer at a stop: why Claude goes on, a message for the user, or both. JSON leaves out what is undefined. */
export function stopAnswer(reason?: string, systemMessage?: string, note?: string): Done {
  if (reason === undefined && systemMessage === undefined) return noAnswer(note);
  const decision = reason === undefined ? undefined : 'block';
  return { kind: 'done', note, output: { decision, reason, systemMessage } };
}

/** Blocks the action with exit 2 and sends the message to Claude on stderr. */
export function refuse(message: string): Answer {
  return { kind: 'refuse', message };
}

/** Writes an answer and returns the exit code to end with: 0 and JSON or plain text, or 2 and stderr, never both. */
export function respond(answer: Answer, streams: HookStreams): number {
  if (answer.kind === 'refuse') {
    streams.stderr(`${answer.message}\n`);
    return 2;
  }
  if (answer.note !== undefined) streams.stderr(`${answer.note}\n`);
  if (answer.output !== undefined) streams.stdout(JSON.stringify(answer.output));
  else if (answer.plain !== undefined) streams.stdout(answer.plain);
  return 0;
}
