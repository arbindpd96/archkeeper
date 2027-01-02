import { runScript } from './helpers.js';

/** The tool a call is for, and what the tool would get. */
export interface ToolCall {
  readonly tool: string;
  readonly input: Readonly<Record<string, unknown>>;
}

/** The folders a guard judges by. Neither has to exist. */
export interface Folders {
  readonly project: string;
  readonly home: string;
}

/**
 * What a built guard answers to a tool call that it gets as Claude Code sends it: deny, ask or allow.
 * The guard only reads the call, so no command runs and no file is written.
 */
export function builtDecision(
  guard: 'guard-bash' | 'guard-secrets',
  { tool, input }: ToolCall,
  { project, home }: Folders,
): string {
  const { status, stdout, stderr } = runScript(`dist/hooks/${guard}.mjs`, {
    payload: { hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd: project },
    env: { CLAUDE_PROJECT_DIR: project, HOME: home, USERPROFILE: home },
  });
  if (status !== 0) throw new Error(`${guard} ended with ${String(status)}: ${stderr}`);
  if (stdout === '') return 'allow';
  const answer = JSON.parse(stdout) as { hookSpecificOutput?: { permissionDecision?: string } };
  return answer.hookSpecificOutput?.permissionDecision ?? 'allow';
}
