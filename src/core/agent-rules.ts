import { frontmatterOf } from './skill-rules.js';

// ADR-0015's allowlist of generated agent frontmatter; the skills' is in skill-rules.ts.
const AGENT_KEYS = new Set([
  'name',
  'description',
  'tools',
  'disallowedTools',
  'model',
  'permissionMode',
  'maxTurns',
  'memory',
  'skills',
]);
const AGENT_VALUES: Readonly<Record<string, readonly string[]>> = {
  permissionMode: ['default', 'plan'],
  model: ['inherit', 'sonnet', 'opus', 'haiku'],
  memory: ['project', 'local'],
};

// Whole tools by exact name, so a wildcard, an MCP server or Agent, which starts other agents, is refused.
const AGENT_TOOLS = new Set(['Read', 'Grep', 'Glob', 'Bash', 'Edit', 'Write']);

type Fields = NonNullable<ReturnType<typeof frontmatterOf>>;

/** The names in an agent's `tools` or `disallowedTools`, written as one line or as a list. */
export function agentTools(fields: Fields, key: 'tools' | 'disallowedTools'): string[] {
  const value = fields.get(key) ?? [];
  const names = Array.isArray(value) ? value : value.split(',');
  return names.map((name) => name.trim()).filter(Boolean);
}

// Claude Code gives an agent without `tools` every tool, and one with `memory` Read, Write and Edit as well.
function agentToolProblems(fields: Fields): string[] {
  const tools = agentTools(fields, 'tools');
  const denied = agentTools(fields, 'disallowedTools');
  const problems = tools.filter((tool) => !AGENT_TOOLS.has(tool)).map((tool) => `agent tools list ${tool}`);
  if (tools.length === 0) problems.push('the agent lists no tools');
  if (!denied.includes('Agent')) problems.push('the agent does not forbid Agent');
  const gained = ['Write', 'Edit'].filter((tool) => !tools.includes(tool) && !denied.includes(tool));
  if (fields.has('memory') && gained.length > 0) {
    problems.push(`agent memory adds ${gained.join(' and ')}`);
  }
  return problems;
}

/** Breaks of ADR-0015's agent frontmatter allowlist, its allowed values and the rules for an agent's tools. */
export function agentProblems(text: string): string[] {
  const fields = frontmatterOf(text);
  if (fields === undefined) return ['the agent has no frontmatter'];
  const problems = [...fields.keys()].filter((key) => !AGENT_KEYS.has(key)).map((key) => `agent key ${key}`);
  for (const [key, allowed] of Object.entries(AGENT_VALUES)) {
    const value = fields.get(key);
    if (typeof value === 'string' && !allowed.includes(value)) problems.push(`agent ${key} is ${value}`);
  }
  return [...problems, ...agentToolProblems(fields)];
}
