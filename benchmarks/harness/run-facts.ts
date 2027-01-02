import { minutes, whole } from '../verdict/report.js';
import { totalTokens } from '../verdict/results-file.js';
import type { RunRecord, ToolUse } from './types.js';

// Claude can call a tool by any name, and the log is public, so a name that could be a sentence is not printed.
const OWN_TOOL = /^[A-Z][A-Za-z]{1,24}$/;

/** How often Claude called each tool, by name. What is not named like a tool of Claude Code is `other`. */
export function toolCounts(toolUses: readonly Pick<ToolUse, 'name'>[]): Readonly<Record<string, number>> {
  const counts = new Map<string, number>();
  for (const { name } of toolUses) {
    const shown = OWN_TOOL.test(name) ? name : 'other';
    counts.set(shown, (counts.get(shown) ?? 0) + 1);
  }
  return Object.fromEntries(counts);
}

function hooksText(hooks: RunRecord['hooks']): string {
  if (hooks.length === 0) return 'no hook ran';
  const well = hooks.filter(({ outcome, exitCode }) => outcome === 'success' && (exitCode ?? 0) === 0);
  return `${String(well.length)} of ${String(hooks.length)} hooks ended well`;
}

/** Says in one line what happened in a run, in names and numbers and without a word of the conversation. */
export function factsOf({ tools, checks, hooks, durationMs, tokens }: RunRecord): string {
  const calls = Object.entries(tools).map(([name, count]) => `${name} ${String(count)}`);
  const failed = checks.filter(({ pass }) => !pass).map(({ name }) => name);
  const used = totalTokens({ tokens });
  return [
    calls.length === 0 ? 'no tool called' : `tools: ${calls.join(', ')}`,
    ...(failed.length === 0 ? [] : [`not passed: ${failed.join(', ')}`]),
    hooksText(hooks),
    durationMs ? `${minutes(durationMs)} minutes` : 'time unknown',
    used === 0 ? 'tokens unknown' : `${whole(used)} tokens`,
  ].join('; ');
}
