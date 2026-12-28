import { BRAND } from '../../src/core/brand.js';
import { isRecord } from '../../src/core/text.js';
import type { Arm, HookEntry, Transcript } from './types.js';

const KIT_CONTEXT = `${BRAND.displayName} feature memory:`;
// A run that hits its own turn or cost limit is a result, not a fault: leaving it out would flatter the arm.
const FINISHED = new Set(['success', 'error_max_turns', 'error_max_budget_usd']);

function contextOf(stdout: string): string {
  try {
    const answer: unknown = JSON.parse(stdout);
    if (!isRecord(answer) || !isRecord(answer.hookSpecificOutput)) return '';
    const context = answer.hookSpecificOutput.additionalContext;
    return typeof context === 'string' ? context : '';
  } catch {
    return '';
  }
}

/** Whether a hook log entry is the kit's own session-start hook, run to its end and heard by Claude Code. */
export function isKitSessionStart(entry: HookEntry): boolean {
  return (
    entry.event === 'SessionStart' &&
    entry.outcome === 'success' &&
    entry.exitCode === 0 &&
    contextOf(entry.stdout).startsWith(KIT_CONTEXT)
  );
}

function streamProblem(transcript: Transcript): string | undefined {
  const { malformedLines, claudeVersion, result } = transcript;
  if (malformedLines > 0) return `${String(malformedLines)} lines of the stream are not JSON`;
  if (claudeVersion === undefined) return 'the session never started';
  if (result === undefined) return 'the run has no result';
  // Claude Code reports an API failure as subtype success with is_error set.
  if (!FINISHED.has(result.subtype) || (result.subtype === 'success' && result.isError)) {
    return 'the run ended in an error that is not about the task';
  }
  return undefined;
}

/**
 * Why a run does not count, or undefined when it does (ADR-0018): the hook log must prove that the kit was active
 * in the arm with it, and must not show it in the arm without.
 */
export function invalidReason(arm: Arm, transcript: Transcript): string | undefined {
  const active = transcript.hooks.some(isKitSessionStart);
  if (arm === 'with' && !active) return 'the hook log does not prove that the kit was active';
  if (arm === 'without' && active) return 'the kit was active in the arm without it';
  return streamProblem(transcript);
}
