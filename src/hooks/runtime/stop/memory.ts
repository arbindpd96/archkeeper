import { isRecord } from '../../../core/text.js';
import { slashed } from '../../../system/project.js';
import { readState, writeState } from '../state.js';

const STATE = 'stop-check.json';

/** What the stop check remembers between stops; its values are read as unknown, since anyone can edit the file. */
export interface StopMemory {
  /** The last change set that passed, the last that failed, and the last whose run gave no result. */
  readonly green?: unknown;
  readonly blocked?: unknown;
  readonly unknown?: unknown;
  /** Which of the three the last run was; `green` too once the user heard that a failure's changes are gone. */
  readonly last?: unknown;
  /** What the user was last told about a command that did not run, so each reason is told once. */
  readonly hinted?: unknown;
  /** How often each recent session was blocked in its current turn. */
  readonly blocks: Readonly<Record<string, unknown>>;
}

/** Reads what the last stops left, or nothing when it is missing or no JSON object. */
export function readMemory(projectDir: string): StopMemory {
  try {
    const state: unknown = JSON.parse(readState(projectDir, STATE) ?? '');
    if (isRecord(state)) return { ...state, blocks: isRecord(state.blocks) ? state.blocks : {} };
  } catch {
    // The first stop finds no file, and a damaged one counts as none.
  }
  return { blocks: {} };
}

/** Writes the memory; undefined once written, else the problem, for a one-line note. */
export function remember(projectDir: string, memory: StopMemory): string | undefined {
  const saved = writeState(projectDir, STATE, JSON.stringify(memory));
  return saved.written ? undefined : `stop-check: ${slashed(saved.problem)}`;
}

/** How often this session was blocked in its current turn; anything that is no count reads as none. */
export function blocksOf({ blocks }: StopMemory, session: string): number {
  return Number(blocks[session]) || 0;
}

/** The memory with this session's count set, and those of the 19 other most recent sessions. */
export function withBlocks(memory: StopMemory, session: string, count: number): StopMemory {
  const others = Object.entries(memory.blocks).filter(([name]) => name !== session);
  return { ...memory, blocks: Object.fromEntries([...others.slice(-19), [session, count]]) };
}
