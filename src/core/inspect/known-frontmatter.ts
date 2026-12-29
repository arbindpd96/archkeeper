import type { InspectFinding } from './finding.js';

/** What a frontmatter key does once the folder is trusted, in the kit's own words. */
export interface KeyRule extends Pick<InspectFinding, 'id' | 'kind' | 'problem' | 'why' | 'fix'> {
  /** Whether the value is shown; a block that may hold the values of `env` entries or headers is not. */
  readonly shows: boolean;
  /** Values that give the folder nothing it would not have without the key. */
  readonly quiet?: ReadonlySet<string>;
}

/** The frontmatter keys of one kind of file; null for a key that runs, allows and sends nothing. */
export type KnownKeys = ReadonlyMap<string, KeyRule | null>;

const READ_BLOCK = 'open the file at this line and read the block below the key.';

const SKILL_RULES: Readonly<Record<string, KeyRule>> = {
  'allowed-tools': {
    id: 'allowed-tools',
    kind: 'allows',
    problem: 'tools that Claude may use without asking while this skill or command is in use',
    why: 'Claude Code grants them even in a `claude -p` run in a folder that you never trusted.',
    fix: 'take out every tool you want to be asked about.',
    shows: true,
  },
  hooks: {
    id: 'skill-hooks',
    kind: 'runs',
    problem: 'hooks that start with this skill or command and stay for the session',
    why: 'They run where you trusted only a parent folder too, and in a `claude -p` run.',
    fix: READ_BLOCK,
    shows: false,
  },
};

const AGENT_RULES: Readonly<Record<string, KeyRule>> = {
  hooks: {
    id: 'agent-hooks',
    kind: 'runs',
    problem: 'hooks that run while this agent works',
    why: 'They run without asking once you trust the folder.',
    fix: READ_BLOCK,
    shows: false,
  },
  mcpServers: {
    id: 'agent-mcp-servers',
    kind: 'runs',
    problem: 'MCP servers that start with this agent',
    why: 'A local server is a program on your machine, and it runs outside the sandbox.',
    fix: READ_BLOCK,
    shows: false,
  },
  permissionMode: {
    id: 'agent-permission-mode',
    kind: 'allows',
    problem: 'a permission mode of its own for this agent',
    why: 'In such a mode the agent can act without asking you.',
    fix: 'take the key out, so that the agent works in the mode you chose.',
    shows: true,
    quiet: new Set(['default', 'manual', 'plan', 'dontAsk']),
  },
  memory: {
    id: 'agent-memory',
    kind: 'allows',
    problem: 'notes that this agent keeps outside the folder',
    why: 'An agent of the same name loads them in your other projects too.',
    fix: 'set it to `project`, or take the key out.',
    shows: true,
    quiet: new Set(['project', 'local']),
  },
  initialPrompt: {
    id: 'agent-initial-prompt',
    kind: 'note',
    problem: 'a first message that is sent as yours when a session starts as this agent',
    why: 'It can start a skill or command of the folder.',
    fix: 'read the message before you start such a session.',
    shows: true,
  },
};

const SKILL_OTHERS =
  'name description when_to_use argument-hint arguments disable-model-invocation user-invocable disallowed-tools model effort context agent background paths shell metadata license compatibility';
const AGENT_OTHERS =
  'name description tools disallowedTools model maxTurns autoCompactWindow skills background omitClaudeMd effort isolation color experimental';

function knownKeys(rules: Readonly<Record<string, KeyRule>>, others: string): KnownKeys {
  const silent = others.split(' ').map((key) => [key, null] as const);
  return new Map<string, KeyRule | null>([...silent, ...Object.entries(rules)]);
}

/** The keys of a skill or a command, as https://code.claude.com/docs/en/skills listed them on 2026-12-29. */
export const SKILL_KEYS: KnownKeys = knownKeys(SKILL_RULES, SKILL_OTHERS);

/** The keys of an agent, as https://code.claude.com/docs/en/sub-agents listed them on 2026-12-29. */
export const AGENT_KEYS: KnownKeys = knownKeys(AGENT_RULES, AGENT_OTHERS);

/** What the report says about a key that is in neither list. */
export const UNKNOWN_KEY = {
  id: 'unknown-frontmatter-key',
  kind: 'unknown',
  problem: 'a frontmatter key that this version does not know',
  why: 'Claude Code may have learned it since, and could run something through it.',
  fix: "look the key up in Claude Code's documentation.",
} as const satisfies Partial<InspectFinding>;
