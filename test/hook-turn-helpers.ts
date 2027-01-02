import { realpathSync } from 'node:fs';
import { BRAND } from '../src/core/brand.js';
import type { Answer, Payload } from '../src/hooks/runtime/io.js';
import { turn } from '../src/hooks/runtime/turn/turn.js';
import { tempDir, tempRepo, writeFiles } from './helpers.js';
import { memoryText, setModified } from './hook-helpers.js';

export const SOURCE = 'src/total.ts';
export const LOGIN = 'docs/features/login/MEMORY.md';
export const LOCK = `${BRAND.stateDir}/lock.json`;
const MINUTE = 60_000;

const PARTS = ['base', 'feature-memory', 'proof', 'stop-check'];

/** A lock that names these modules, as the kit writes it. */
export const lockOf = (modules: readonly string[] = PARTS): string => `${JSON.stringify({ modules })}\n`;

/** `count` lines of code that differ from those of another `word`. */
export const linesOf = (count: number, word = 'a'): string =>
  Array.from({ length: count }, (_, at) => `export const ${word}${String(at)} = ${String(at)};\n`).join('');

/** Writes a file as if it was saved some minutes ago, or later than now with a negative number. */
export function save(dir: string, file: string, text: string, minutesAgo = 1): void {
  writeFiles(dir, { [file]: text });
  setModified(dir, file, -minutesAgo * MINUTE);
}

/** A repository with the lock and the started list of checks, whose work file changed a minute ago by 20 lines. */
export function project(files: Record<string, string> = {}, modules: readonly string[] = PARTS): string {
  const dir = tempRepo({ [SOURCE]: 'export {};\n', 'src/cart.ts': 'export {};\n', ...files });
  writeFiles(dir, { [LOCK]: lockOf(modules) });
  ran(dir, 'ls');
  save(dir, SOURCE, linesOf(20));
  return realpathSync.native(dir);
}

/** A project with an active feature whose notes are older than its changed file. */
export function projectWithNotes(modules?: readonly string[]): string {
  const dir = project({ [LOGIN]: memoryText() }, modules);
  setModified(dir, LOGIN, -60 * MINUTE);
  return dir;
}

function send(dir: string, payload: Payload): Answer {
  return turn.answer({ payload: { session_id: 's1', ...payload } }, { projectDir: dir, home: tempDir() });
}

/** Tells the hook that a shell command passed. */
export function ran(dir: string, command: string, extra: Payload = {}): Answer {
  const input = { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command } };
  return send(dir, { ...input, ...extra });
}

/** Tells the hook that a shell command failed with this output. */
export function failed(dir: string, command: string, error = '1 test failed', extra: Payload = {}): Answer {
  const input = { hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command }, error };
  return send(dir, { ...input, ...extra });
}

/** Ends the turn with this message. */
export function stop(dir: string, message = 'The total is rounded now.', extra: Payload = {}): Answer {
  const input = { hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: message };
  return send(dir, { ...input, ...extra });
}
