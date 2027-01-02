import { isRecord } from '../../src/core/text.js';
import type { Credential } from './credential.js';
import { leakIn } from './leaks.js';
import { mapTexts, withoutMachine } from './machine-names.js';
import { withoutPerson } from './person-names.js';
import type { HeldSession } from './steps.js';
import type { Project, RunRecord, StreamEvent } from './types.js';

/** One thing that was said or done in a session, in the order of the stream. */
type Entry = Readonly<Record<string, unknown>>;

/** The file for the conversations of a start. */
export interface ConversationFile {
  readonly save: (line: string) => void;
  /** Takes back everything that was saved. */
  readonly empty: () => void;
}

/** Saves the conversation of one run. */
export type Keeper = (record: RunRecord, sessions: readonly HeldSession[], project: Project) => void;

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

const blocksOf = (content: unknown): Record<string, unknown>[] => {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return Array.isArray(content) ? content.filter(isRecord) : [];
};

// Only what is named here is kept, since the stream also tells about the account and the machine.
function blockEntry(by: string, block: Record<string, unknown>): Entry {
  switch (block.type) {
    case 'text':
      return { by, text: textOf(block.text) };
    case 'tool_use':
      return { by, call: textOf(block.id), tool: textOf(block.name), input: block.input };
    case 'tool_result': {
      const output = blocksOf(block.content).map(({ type, text }) => textOf(text) || `(${textOf(type)})`);
      const failed = block.is_error === true;
      return { by: 'tool', call: textOf(block.tool_use_id), output: output.join('\n'), failed };
    }
    default:
      return { by, leftOut: textOf(block.type) };
  }
}

function hookEntry(event: StreamEvent): Entry {
  return {
    by: 'hook',
    event: textOf(event.hook_event),
    name: textOf(event.hook_name),
    exitCode: typeof event.exit_code === 'number' ? event.exit_code : null,
    stdout: textOf(event.stdout),
    stderr: textOf(event.stderr),
  };
}

// Claude Code sends its own errors as if Claude had written them, and they can name the account.
const isOwnError = ({ type, error, message }: StreamEvent): boolean =>
  type === 'assistant' &&
  ((error !== undefined && error !== null) || (isRecord(message) && message.model === '<synthetic>'));

function entriesOf(event: StreamEvent): Entry[] {
  if (event.type === 'system') return event.subtype === 'hook_response' ? [hookEntry(event)] : [];
  if (isOwnError(event)) return [{ by: 'claude-code', leftOut: 'an error of its own' }];
  if ((event.type !== 'assistant' && event.type !== 'user') || !isRecord(event.message)) return [];
  const by = event.type === 'assistant' ? 'claude' : 'claude-code';
  const from = typeof event.parent_tool_use_id === 'string' ? { inside: event.parent_tool_use_id } : {};
  return blocksOf(event.message.content).map((block) => ({ ...blockEntry(by, block), ...from }));
}

function conversationOf(record: RunRecord, sessions: readonly HeldSession[]): Entry {
  const { mode, madeUp, start, scenario, arm, run, counted } = record;
  return {
    schema: 1,
    ...{ mode, madeUp, start, scenario, arm, run, counted },
    // The owner allowed the conversations of runs that count, and no others (ADR-0018's note).
    sessions: counted
      ? sessions.map(({ prompt, events }) => ({ prompt, entries: events.flatMap(entriesOf) }))
      : [],
  };
}

/**
 * Returns what saves each run's conversation as one line, without names of this machine and of the account.
 * One likely secret empties the file for good: who found one cannot be sure about the rest.
 */
export function conversationKeeper(
  file: ConversationFile | undefined,
  used: Credential | undefined,
  progress: (text: string) => void,
): Keeper {
  let isKeptBack = file === undefined;
  return (record, sessions, project) => {
    if (file === undefined || isKeptBack) return;
    const whole = conversationOf(record, sessions);
    // Before the paths go, since a secret can stand in one.
    const leak = leakIn(JSON.stringify(whole), used?.value, used?.called);
    if (leak === undefined) {
      const atHome = withoutMachine(project);
      // Only what was said, since the id of the start leads to the results.
      const said = mapTexts(whole.sessions, (text) => withoutPerson(atHome(text)));
      file.save(JSON.stringify({ ...whole, sessions: said }));
      return;
    }
    isKeptBack = true;
    file.empty();
    const where = `${record.scenario}, ${record.arm} the kit, run ${String(record.run)}`;
    progress(
      `The conversations of this start are kept back: ${where} holds a likely secret (${leak}). The results stay.`,
    );
  };
}
