import { BRAND } from '../../src/core/brand.js';
import { isRecord } from '../../src/core/text.js';
import type { Arm, HookEntry, Transcript } from './types.js';

const KIT_CONTEXT = `${BRAND.displayName} feature memory:`;
// A run that hits its own turn or cost limit is a result, not a fault: leaving it out would flatter the arm.
const LIMITS = new Set(['error_max_turns', 'error_max_budget_usd']);
// The tools the kit's two guards match in every preset (modules/safety/module.json).
const GUARDED_TOOLS = new Set(['Bash', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

/** Whether the run's own result says that it reached its turn or cost limit. */
export const endedAtLimit = ({ result }: Transcript): boolean =>
  result !== undefined && LIMITS.has(result.subtype);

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
  const finished = endedAtLimit(transcript) || (result.subtype === 'success' && !result.isError);
  return finished ? undefined : 'the run ended in an error that is not about the task';
}

// The project holds no hooks but the kit's. The guards are asked for only when Claude used a tool they watch, so a
// run in which Claude did nothing still counts as the bad result it is.
function kitProblem({ hooks, toolUses }: Transcript): string | undefined {
  if (!hooks.some(isKitSessionStart)) return 'the hook log does not prove that the kit was active';
  const broken = hooks.find(({ outcome, exitCode }) => outcome !== 'success' || (exitCode ?? 0) !== 0);
  if (broken !== undefined) return `a hook of the kit failed: ${broken.name}`;
  const guarded = toolUses.some(({ name }) => GUARDED_TOOLS.has(name));
  if (guarded && hooks.every(({ event }) => event !== 'PreToolUse')) {
    return 'the hook log does not show the guards on any tool call';
  }
  return undefined;
}

/**
 * Why a run does not count, or undefined when it does (ADR-0018): the hook log must prove that the kit was active
 * in the arm with it, and must not show it in the arm without.
 */
export function invalidReason(arm: Arm, transcript: Transcript): string | undefined {
  const active = transcript.hooks.some(isKitSessionStart);
  if (arm === 'without' && active) return 'the kit was active in the arm without it';
  return (arm === 'with' ? kitProblem(transcript) : undefined) ?? streamProblem(transcript);
}
