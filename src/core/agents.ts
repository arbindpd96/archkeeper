import type * as z from 'zod/mini';
import { agentSchema } from './agent-schema.js';
import { fail, readJson, type ReadKitFile, validate } from './loader.js';
import { KEBAB_ID } from './schema-parts.js';
import { compareText } from './text.js';

/** A coding agent besides Claude Code, from `packs/agents/<id>.json`. */
export interface CodingAgent extends Readonly<z.output<typeof agentSchema>> {
  /** The name of its file, as `--agents` takes it. */
  readonly id: string;
}

/** The file of its own that an agent reads rules in. */
export interface OwnFile {
  /** A file in the project's root, such as `GEMINI.md`. */
  readonly file: string;
  /** The line that brings AGENTS.md in. */
  readonly line: string;
  /** The option of the module `base` that writes the file, such as `geminiCli`. */
  readonly option: string;
}

const AGENT_SCHEMA = 'agentSchema in src/core/agent-schema.ts';
/** Ids whose file, such as README.md, belongs to the project or to every agent. */
const NO_OWN_FILE = new Set([
  ...['agents', 'claude', 'memory', 'skill'],
  ...['changelog', 'code-of-conduct', 'contributing', 'design', 'license', 'notice'],
  ...['readme', 'roadmap', 'security', 'support', 'todo'],
]);
/** Names that Windows keeps for devices, with any ending, so no file can have them there. */
const DEVICE = /^(?:aux|con|nul|prn|com\d|lpt\d)$/;

/** The package-relative path of an agent's file. */
export function agentPath(id: string): string {
  return `packs/agents/${id}.json`;
}

/**
 * The file of its own that `agent` reads rules in; undefined when it reads AGENTS.md.
 * Its name and its option come from the id, so no agent file can choose where the kit writes.
 */
export function ownFileOf({ id, rules }: CodingAgent): OwnFile | undefined {
  if (rules === 'AGENTS.md') return undefined;
  const camel = id.replace(/-(.)/g, (_dash, letter: string) => letter.toUpperCase());
  return { file: `${id.toUpperCase()}.md`, line: rules, option: `${camel}Cli` };
}

function loadAgent(id: string, read: ReadKitFile): CodingAgent {
  const file = agentPath(id);
  if (!KEBAB_ID.test(id)) {
    const hint = 'use lowercase letters, digits and single hyphens, as people type it after --agents';
    fail(file, { location: '', problem: 'has a name that is not kebab-case', hint });
  }
  if (DEVICE.test(id)) {
    const problem = 'has a name that no file can have on Windows';
    fail(file, { location: '', problem, hint: `write more of the agent's name, such as ${id}-coder` });
  }
  const agent = { id, ...validate(agentSchema, readJson(file, read), file, AGENT_SCHEMA) };
  if (NO_OWN_FILE.has(id) && ownFileOf(agent) !== undefined) {
    const problem = `would write ${id.toUpperCase()}.md, which is no agent's own`;
    fail(file, { location: 'rules', problem, hint: 'give the file the name of the agent' });
  }
  return agent;
}

function checkNames(agents: readonly CodingAgent[]): void {
  const taken = new Map<string, string>();
  for (const { id, name } of agents) {
    const other = taken.get(name.toLowerCase());
    if (other !== undefined) {
      const problem = `is the same as in ${agentPath(other)}`;
      fail(agentPath(id), { location: 'name', problem, hint: 'give each agent its own' });
    }
    taken.set(name.toLowerCase(), id);
  }
}

/** Loads the agents with these ids, in the order of their ids; the first problem throws ManifestError. */
export function loadAgents(ids: readonly string[], read: ReadKitFile): CodingAgent[] {
  const agents = [...ids].sort(compareText).map((id) => loadAgent(id, read));
  checkNames(agents);
  return agents;
}
