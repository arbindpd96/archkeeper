import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { importsOf } from '../scripts/context-rules.mjs';
import type { Brand } from '../src/core/brand.js';
import { frontmatterOf, skillProblems } from '../src/core/skill-rules.js';

const SETTINGS_SCHEMA = 'https://json.schemastore.org/claude-code-settings.json';
const TOOL_EVENTS = new Set(['PreToolUse', 'PostToolUse']);
const FORBIDDEN_TOP = ['model', 'autoMode', 'enabledMcpServers'];

// ADR-0015's allowlist of generated agent frontmatter; the skills' is in src/core/skill-rules.ts.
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

type Json = Record<string, unknown>;

function record(value: unknown): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {};
}

function isExecForm(handler: Json, brand: Brand): boolean {
  const script = new RegExp(String.raw`^\$\{CLAUDE_PROJECT_DIR\}/${brand.hookDir}/[a-z0-9-]+\.mjs$`);
  const args = Array.isArray(handler.args) ? handler.args : [];
  return handler.command === 'node' && args.length === 1 && script.test(String(args[0]));
}

function hookProblems(event: string, handler: Json, brand: Brand): string[] {
  const problems: string[] = [];
  if (!isExecForm(handler, brand)) {
    problems.push(`a ${event} hook is not exec form: node plus one script path`);
  }
  if ('shell' in handler || 'once' in handler) problems.push(`a ${event} hook sets shell or once`);
  const { timeout } = handler;
  if (typeof timeout !== 'number' || timeout <= 0) problems.push(`a ${event} hook has no timeout`);
  if ('if' in handler && !TOOL_EVENTS.has(event)) {
    problems.push(`a ${event} hook sets if on a non-tool event`);
  }
  return problems;
}

/** Breaks of ADR-0015's generated-settings rules in a settings.json text (reference §1.2, §1.9, §11, §12). */
export function settingsProblems(text: string, brand: Brand): string[] {
  const settings = record(JSON.parse(text));
  const problems = FORBIDDEN_TOP.filter((key) => key in settings).map((key) => `settings set ${key}`);
  if ('defaultMode' in record(settings.permissions)) problems.push('settings set permissions.defaultMode');
  if (settings.$schema !== SETTINGS_SCHEMA) problems.push('settings carry no SchemaStore $schema');
  for (const [event, groups] of Object.entries(record(settings.hooks))) {
    for (const group of Array.isArray(groups) ? groups : []) {
      const handlers = record(group).hooks;
      for (const handler of Array.isArray(handlers) ? handlers : []) {
        problems.push(...hookProblems(event, record(handler), brand));
      }
    }
  }
  return problems;
}

/** Breaks of the CLAUDE.md rules: under 100 lines and exactly one `@AGENTS.md` import (reference §11). */
export function claudeMdProblems(text: string): string[] {
  const problems: string[] = [];
  if (text.split('\n').length >= 100) problems.push('CLAUDE.md has 100 lines or more');
  const imports = importsOf(text.replaceAll('\r', '')).filter(
    (target) => target.replace(/^\.\//, '') === 'AGENTS.md',
  );
  if (imports.length !== 1) problems.push(`CLAUDE.md imports AGENTS.md ${String(imports.length)} times`);
  return problems;
}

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

function filesIn(folder: string, name: RegExp): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && name.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/** Every static rule ADR-0015 and the roadmap set for a generated setup, over a project the kit just set up. */
export function generatedProblems(dir: string, brand: Brand, settingsAreKits: boolean): string[] {
  const read = (file: string): string => readFileSync(file, 'utf8');
  const settings = path.join(dir, '.claude/settings.json');
  return [
    ...claudeMdProblems(read(path.join(dir, 'CLAUDE.md'))),
    ...(settingsAreKits && existsSync(settings) ? settingsProblems(read(settings), brand) : []),
    ...filesIn(path.join(dir, '.claude/skills'), /^SKILL\.md$/).flatMap((file) => skillProblems(read(file))),
    ...filesIn(path.join(dir, '.claude/agents'), /\.md$/).flatMap((file) => agentProblems(read(file))),
  ];
}
