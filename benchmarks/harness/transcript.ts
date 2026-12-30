import { isRecord } from '../../src/core/text.js';
import type { HookEntry, RunResult, StreamEvent, Tokens, ToolUse, Transcript } from './types.js';

const WRITTEN_BY_HAND = 'written-by-hand';

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const countOf = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;

function parseLines(output: string): { events: StreamEvent[]; malformedLines: number } {
  const events: StreamEvent[] = [];
  let malformedLines = 0;
  for (const line of output.split('\n').filter((text) => text.trim() !== '')) {
    try {
      const value: unknown = JSON.parse(line);
      if (!isRecord(value)) throw new TypeError('not an object');
      events.push(value);
    } catch {
      malformedLines += 1;
    }
  }
  return { events, malformedLines };
}

const isSystem = (event: StreamEvent, subtype: string): boolean =>
  event.type === 'system' && event.subtype === subtype;

function hookEntry(event: StreamEvent): HookEntry {
  return {
    event: textOf(event.hook_event),
    name: textOf(event.hook_name),
    outcome: textOf(event.outcome),
    exitCode: typeof event.exit_code === 'number' ? event.exit_code : null,
    stdout: textOf(event.stdout),
  };
}

function toolUsesOf(event: StreamEvent): ToolUse[] {
  if (event.type !== 'assistant' || !isRecord(event.message)) return [];
  const content: unknown = event.message.content;
  if (!Array.isArray(content)) return [];
  return content
    .filter((block: unknown) => isRecord(block) && block.type === 'tool_use')
    .map((block: Record<string, unknown>) => ({
      name: textOf(block.name),
      input: isRecord(block.input) ? block.input : {},
    }));
}

// `usage` leaves out subagents and internal calls, so the tokens come from `modelUsage`, as the SDK reference advises.
function tokensOf(modelUsage: unknown): Tokens {
  const models = isRecord(modelUsage) ? Object.values(modelUsage).filter(isRecord) : [];
  const sum = (field: string): number => models.reduce((total, model) => total + countOf(model[field]), 0);
  return {
    input: sum('inputTokens'),
    output: sum('outputTokens'),
    cacheRead: sum('cacheReadInputTokens'),
    cacheCreation: sum('cacheCreationInputTokens'),
  };
}

function resultOf(event: StreamEvent): RunResult {
  const cost = event.total_cost_usd;
  return {
    subtype: textOf(event.subtype),
    isError: event.is_error !== false,
    costUsd: typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : undefined,
    tokens: tokensOf(event.modelUsage),
    turns: countOf(event.num_turns),
    durationMs: countOf(event.duration_ms),
  };
}

/** Reads a run's stream-json output. Lines that are not JSON objects are counted, since a run with any is not whole. */
export function parseTranscript(output: string): Transcript {
  const { events, malformedLines } = parseLines(output);
  const init = events.find((event) => isSystem(event, 'init'));
  // A background task can add a result after the first; each holds the totals so far, so the last one counts.
  const last = events.findLast((event) => event.type === 'result');
  return {
    events,
    malformedLines,
    claudeVersion: textOf(init?.claude_code_version) || undefined,
    model: textOf(init?.model) || undefined,
    hooks: events.filter((event) => isSystem(event, 'hook_response')).map(hookEntry),
    toolUses: events.flatMap(toolUsesOf),
    madeUp: events.some((event) => event.session_id === WRITTEN_BY_HAND),
    finalText: textOf(last?.result),
    result: last === undefined ? undefined : resultOf(last),
  };
}
