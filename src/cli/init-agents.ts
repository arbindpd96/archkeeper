import { UsageError } from '../core/errors.js';
import { memoryImports } from '../core/memory-imports.js';
import { baseName, folderOf } from '../core/paths.js';
import { quoted } from '../core/text.js';
import type { ConfigAnswers, ExistingConfig } from './project-config.js';
import type { InitRun } from './init-run.js';
import { readConfined } from './project-files.js';
import type { Choice } from './prompts.js';
import { projectView } from './project-view.js';
import { type Planned, type Run, textAt } from './run.js';

/** The coding agents besides Claude Code that init knows, as `--agents` names them. */
export const AGENTS = ['codex', 'cursor', 'copilot', 'gemini'] as const;

/** One coding agent besides Claude Code. */
export type Agent = (typeof AGENTS)[number];

/** What init says about one agent the user named: what it reads, and what this run does for it. */
export interface AgentNote {
  readonly agent: Agent;
  readonly note: string;
}

const NAMES: Readonly<Record<Agent, string>> = {
  codex: 'Codex',
  cursor: 'Cursor',
  copilot: 'GitHub Copilot',
  gemini: 'Gemini CLI',
};
const NAME_WIDTH = Math.max(...Object.values(NAMES).map((name) => name.length));
const FOOTPRINTS: Readonly<Record<Agent, readonly string[]>> = {
  codex: ['.codex'],
  cursor: ['.cursor'],
  copilot: ['.github/copilot-instructions.md'],
  gemini: ['.gemini', 'GEMINI.md'],
};
// The module options `--agents` sets, each with the agents that need it.
const SWITCHES: Readonly<Record<string, readonly Agent[]>> = {
  geminiCli: ['gemini'],
  sharedSkills: ['codex', 'gemini'],
};
const GEMINI_FILE = 'GEMINI.md';
const SKILLS = '.claude/skills/';
const SHARED_SKILLS = '.agents/skills/';
const NONE = 'none';
const COPILOT_WARNING = "The hooks may block GitHub Copilot's commands and edits: this is not tested.";
const UNREADABLE = new Set(['EACCES', 'EPERM']);
const QUESTION = 'Do you use another coding agent here? (for several, pass --agents, such as codex,gemini)';
const GUIDED_QUESTION = 'Do you also use another coding agent in this project?';

function isAgent(name: string): name is Agent {
  return (AGENTS as readonly string[]).includes(name);
}

/** Reads `--agents codex,cursor,copilot,gemini`, any of them in any order; an unknown name names the flag to fix. */
export function agentsFlag(value: string): Agent[] {
  const names = value.split(',').map((name) => name.trim());
  const unknown = names.find((name) => !isAgent(name));
  if (unknown !== undefined) {
    throw new UsageError({
      file: '--agents',
      location: '',
      problem: `${quoted(unknown)} is not an agent init knows`,
      hint: `pass one or more of ${AGENTS.join(',')}; Claude Code is always set up`,
    });
  }
  return AGENTS.filter((agent) => names.includes(agent));
}

function isUnreadable(error: unknown): boolean {
  return error instanceof Error && 'code' in error && UNREADABLE.has(String(error.code));
}

/**
 * The agents a project already holds files of, such as a `.codex` folder, which init's question suggests. A folder
 * that may not be read suggests none, since the user still answers the question.
 */
export function detectedAgents(rootReal: string): Agent[] {
  const view = projectView(rootReal);
  const holds = (file: string): boolean => {
    try {
      return view.list(folderOf(file)).includes(baseName(file));
    } catch (error) {
      if (isUnreadable(error)) return false;
      throw error;
    }
  };
  return AGENTS.filter((agent) => FOOTPRINTS[agent].some(holds));
}

function listed(agents: readonly Agent[]): string {
  const names = agents.map((agent) => NAMES[agent]);
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
}

// A newcomer is offered only what the project has files of, all of it or one agent.
function choices(detected: readonly Agent[], guided: boolean): Choice<string>[] {
  const singles = (guided ? detected : AGENTS).map((agent) => [agent]);
  const sets = guided ? singles : [...singles, AGENTS];
  const known = sets.some((set) => set.join(',') === detected.join(','));
  const offered = known || detected.length === 0 ? sets : [detected, ...sets];
  return [
    { value: NONE, label: 'No, only Claude Code' },
    ...offered.map((set) => ({
      value: set.join(','),
      label: listed(set),
      ...(set.join(',') === detected.join(',') ? { hint: 'found in this project' } : {}),
    })),
  ];
}

/**
 * The agents this run sets up besides Claude Code: `--agents`, else, on a terminal while the project has no config,
 * the answer to one select that suggests the agents it holds files of; `--guided` asks it in a newcomer's words, and
 * only where there are such files. Undefined leaves the config's choice as it is, so a scripted run without the flag
 * writes no agent file; null when the user cancels the question.
 */
export async function chooseAgents(
  run: InitRun,
  existing: ExistingConfig | undefined,
): Promise<readonly Agent[] | undefined | null> {
  if (run.flags.agents !== undefined) return run.flags.agents;
  if (!run.asking.interactive || existing !== undefined) return undefined;
  const detected = detectedAgents(run.rootReal);
  const guided = run.flags.guided === true;
  if (guided && detected.length === 0) return undefined;
  const question = guided ? GUIDED_QUESTION : QUESTION;
  const suggested = detected.join(',') || NONE;
  const answer = await run.asking.prompter.select(question, choices(detected, guided), suggested);
  if (answer === undefined) return null;
  return answer === NONE ? [] : agentsFlag(answer);
}

/**
 * The options the config records for the chosen agents, in each module that has one of `SWITCHES`. A choice without
 * an option's agents turns it off only where the config has it on, so no other config gains an option.
 */
export function agentOptions(
  run: InitRun,
  agents: readonly Agent[] | undefined,
  existing: ExistingConfig | undefined,
): Pick<ConfigAnswers, 'options'> {
  if (agents === undefined) return {};
  const changed = [...run.session.catalog.modules].flatMap(([id, { manifest }]) =>
    Object.entries(SWITCHES).flatMap(([name, users]) => {
      const on = users.some((agent) => agents.includes(agent));
      const wasOn = existing?.config.options[id]?.[name] === true;
      return Object.hasOwn(manifest.options, name) && on !== wasOn ? [[id, { [name]: on }] as const] : [];
    }),
  );
  return changed.length === 0 ? {} : { options: Object.fromEntries(changed) };
}

/** A file as the run leaves it: what the plan writes, else the text on disk. */
export function textAfter(
  run: Pick<Run, 'rootReal'>,
  { plan }: Pick<Planned, 'plan'>,
  file: string,
): string | undefined {
  return plan.writes.get(file) ?? textAt(run.rootReal, file);
}

// The kit's skills in a folder that are there once the run is done, the user's own version of one included.
function skillsNote(run: InitRun, planned: Planned, folder: string): string {
  const there = [...planned.tree.keys()].some(
    (file) => file.startsWith(folder) && textAfter(run, planned, file) !== undefined,
  );
  return there ? ` and the skills in ${folder}` : '';
}

function importsAgents(text: string | undefined): boolean {
  return memoryImports(text ?? '').some((target) => target.replace(/^\.\//, '') === 'AGENTS.md');
}

// Why init wrote no GEMINI.md: the user deleted it, which only they can say, or one of the two files is no plain file.
function geminiFix(run: InitRun, { plan }: Planned): string {
  const isText = plan.writes.has('AGENTS.md') || textAt(run.rootReal, 'AGENTS.md') !== undefined;
  const isGone = readConfined(run.rootReal, GEMINI_FILE, 'read for the report') === undefined;
  return isText && isGone
    ? `if you deleted the file, run ${run.brand.binName} update --restore ${GEMINI_FILE}`
    : `make ${GEMINI_FILE} and AGENTS.md regular files in this project, then run init again`;
}

function geminiNote(run: InitRun, planned: Planned): string {
  const text = textAfter(run, planned, GEMINI_FILE);
  if (importsAgents(text)) {
    const verb = planned.plan.writes.has(GEMINI_FILE) ? 'now imports' : 'imports';
    const skills = skillsNote(run, planned, SHARED_SKILLS);
    return `reads ${GEMINI_FILE}, which ${verb} AGENTS.md${skills === '' ? '' : `,${skills}`}`;
  }
  return text === undefined
    ? `reads ${GEMINI_FILE}, which init did not write, so it does not see AGENTS.md; ${geminiFix(run, planned)}`
    : `reads ${GEMINI_FILE}, left as it is: check that it imports AGENTS.md`;
}

function noteOf(agent: Agent, run: InitRun, planned: Planned): string {
  if (agent === 'gemini') return geminiNote(run, planned);
  if (agent === 'codex') return `reads AGENTS.md as it is${skillsNote(run, planned, SHARED_SKILLS)}`;
  return `reads AGENTS.md as it is${skillsNote(run, planned, SKILLS)}; no file of its own`;
}

/** What each agent named in this run reads, by its own documentation (docs/research/other-agents.md), and gets. */
export function agentNotes(run: InitRun, planned: Planned): AgentNote[] {
  return (planned.agents ?? []).map((agent) => ({ agent, note: noteOf(agent, run, planned) }));
}

// Init leaves a dropped agent's files, so what it wrote for an agent the run no longer names stays until update.
function leftoverLines(run: InitRun, planned: Planned): string[] {
  const { plan, tree } = planned;
  const block = `${run.brand.markerPrefix}:begin agents-import`;
  const isLocal = planned.next.config.skills === 'local';
  // Once the plugin brings the skills, init takes the copies out itself and warns of each that stays.
  const skills = plan.ops.some(
    ({ path }) =>
      path.startsWith(SHARED_SKILLS) && !tree.has(path) && textAfter(run, planned, path) !== undefined,
  );
  const left = [
    ...(!tree.has(GEMINI_FILE) && textAfter(run, planned, GEMINI_FILE)?.includes(block) === true
      ? [`${GEMINI_FILE} keeps the kit's block`]
      : []),
    ...(isLocal && skills ? [`${SHARED_SKILLS} keeps the kit's skills`] : []),
  ];
  return left.map((what) => `  ${what} until ${run.brand.binName} update takes out what you did not change.`);
}

/**
 * init's "Other agents" lines: a note per agent the run names, where the guards stop and that the hooks may block
 * Copilot, or none without agents.
 */
export function agentLines(run: InitRun, planned: Planned): string[] {
  const notes = agentNotes(run, planned);
  if (notes.length === 0) return [];
  const namesCopilot = notes.some(({ agent }) => agent === 'copilot');
  return [
    'Other agents, by their own documentation:',
    ...notes.map(({ agent, note }) => `  ${NAMES[agent].padEnd(NAME_WIDTH)}  ${note}`),
    ...leftoverLines(run, planned),
    ...(planned.next.config.skills === 'plugin'
      ? ['  The skills come from the Claude Code plugin, which no other agent can load.']
      : []),
    '  The guards and memory hooks are built for Claude Code: do not count on them in another agent.',
    ...(namesCopilot ? [`  ${COPILOT_WARNING}`] : []),
  ];
}
