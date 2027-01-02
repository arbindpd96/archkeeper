import * as z from 'zod/mini';
import { BRAND } from './brand.js';
import { foldedPath, TARGET_PATH_HINT, targetPathProblem } from './paths.js';
import { address, day, type Refusal, refusing } from './schema-parts.js';

/** At most four words and no comma, so that no name reads as a sentence in a report. */
const NAME = /^[A-Za-z0-9]+(?:[.+-][A-Za-z0-9]+)*(?: [A-Za-z0-9]+(?:[.+-][A-Za-z0-9]+)*){0,3}$/;
/** The one program that changed its name, which people know by both. */
const RENAMED_PROGRAM = 'Cursor, now Grok Build';
/** Names with a dot that projects without the agent have too. */
const SHARED_NAMES = new Set([
  ...['.agents', '.github', '.vscode', '.idea', '.devcontainer', '.husky', '.config', '.ds_store'],
  ...['.gitignore', '.gitattributes', '.gitmodules', '.gitlab-ci.yml', '.dockerignore', '.editorconfig'],
  ...['.npmrc', '.nvmrc', '.node-version', '.python-version', '.ruby-version', '.tool-versions'],
  ...['.prettierrc', '.prettierignore', '.eslintrc', '.eslintrc.json', '.pre-commit-config.yaml'],
]);
/** Places of git, of Claude Code and of this kit, with everything below them. */
const TAKEN_PLACES = new Set(['.git', '.claude', '.claude-plugin', '.mcp.json', BRAND.stateDir]);
const ENV_FILE = /^\.env(?:rc|\.|$)/;

function isShared(path: string): boolean {
  const folded = foldedPath(path);
  const [first = ''] = folded.split('/');
  return SHARED_NAMES.has(folded) || TAKEN_PLACES.has(first) || ENV_FILE.test(first);
}

// The first name has a dot, so no agent file can speak for a project's own folders or files.
function agentPathRefusal(path: string): Refusal | undefined {
  const problem = targetPathProblem(path);
  if (problem !== undefined) return { problem, hint: TARGET_PATH_HINT };
  if (!path.startsWith('.')) {
    return {
      problem: 'does not start with a dot',
      hint: 'name a file or folder such as .gemini/settings.json',
    };
  }
  return isShared(path)
    ? { problem: 'is in projects without this agent too', hint: 'name what only this agent uses' }
    : undefined;
}

const NAME_HINT = 'write a name of at most four words, in letters and digits, such as Gemini CLI';
const agentName = z.string().check(z.regex(NAME, { error: NAME_HINT }), z.maxLength(30));
const programName = z.string().check(
  z.refine((name) => name === RENAMED_PROGRAM || NAME.test(name), { error: NAME_HINT }),
  z.maxLength(30),
);
const agentPath = z.string().check(refusing(agentPathRefusal));

/** A file, or a folder of files, through which an agent starts commands or servers. */
const runs = z.strictObject({
  path: agentPath,
  /** The kind, never words of its own: `scan` prints them in a report that people trust. */
  holds: z.enum([
    'hooks',
    'hook folder',
    'servers',
    'settings',
    'server settings',
    'permissions',
    'cloud setup',
  ]),
  /** The program that reads the file, where it is not called like the agent. */
  program: z.optional(programName),
});

/**
 * The contract of `packs/agents/<id>.json`: what one coding agent reads in a project, by its own documentation.
 * It has no field for a hook, a command, a permission or a path to write, so an agent file can only share the rules.
 */
export const agentSchema = z.strictObject({
  name: agentName,
  /** Files or folders that only a project with this agent holds; a file of its own counts without being named. */
  foundBy: z.array(agentPath).check(z.minLength(1)),
  /** `AGENTS.md` when it reads that; else the line with which a file of its own, such as GEMINI.md, imports it. */
  rules: z.enum(['AGENTS.md', '@./AGENTS.md', '@AGENTS.md']),
  skills: z.enum(['.agents/skills/', '.claude/skills/', 'none']),
  /** What it does with the hooks in Claude Code's settings. */
  claudeHooks: z.enum(['not read', 'unknown', 'may block']),
  runs: z.array(runs),
  /** The page that says each fact, and the day somebody read them. */
  sources: z.strictObject({ read: day, rules: address, skills: address, hooks: address }),
});
