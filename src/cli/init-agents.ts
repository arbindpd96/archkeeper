import { type CodingAgent, type OwnFile, ownFileOf } from '../core/agents.js';
import { npxLine, WORDS } from '../core/command-words.js';
import { memoryImports } from '../core/memory-imports.js';
import { baseName, folderOf } from '../core/paths.js';
import { quoted } from '../core/text.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import { listFlag } from './flags.js';
import type { ConfigAnswers, ExistingConfig } from './project-config.js';
import type { InitRun } from './init-run.js';
import { readConfined, textAt } from './project-files.js';
import { chosen } from './asking.js';
import { fold } from './look/lines.js';
import { projectView } from './project-view.js';
import type { Planned, Run } from './run.js';

/** What init says about one agent the user named: what it reads, and what this run does for it. */
interface AgentNote {
  readonly agent: string;
  readonly note: string;
}

const BASE = 'base';
const SHARED_SKILLS = '.agents/skills/';
const SHARED_SKILLS_OPTION = 'sharedSkills';
const UNREADABLE = new Set(['EACCES', 'EPERM']);

/** Reads `--agents codex,gemini`, any of `known` in any order; an unknown name names the flag to fix. */
export function agentsFlag(value: string, known: readonly CodingAgent[]): CodingAgent[] {
  const ids = known.map(({ id }) => id);
  const named = listFlag('--agents', value, ids, (unknown) => ({
    problem: `${quoted(unknown)} is not an agent ${WORDS.setup} knows`,
    hint: `pass one or more of ${ids.join(',')}; Claude Code is always set up`,
  }));
  return known.filter(({ id }) => named.includes(id));
}

function isUnreadable(error: unknown): boolean {
  return error instanceof Error && 'code' in error && UNREADABLE.has(String(error.code));
}

/**
 * The agents a project already holds files of, such as a `.codex` folder, which init's question suggests. A folder
 * that may not be read suggests none, since the user still answers the question.
 */
export function detectedAgents(rootReal: string, known: readonly CodingAgent[]): CodingAgent[] {
  const view = projectView(rootReal);
  const holds = (file: string): boolean => {
    try {
      return view.list(folderOf(file)).includes(baseName(file));
    } catch (error) {
      if (isUnreadable(error)) return false;
      throw error;
    }
  };
  return known.filter((agent) => [...agent.foundBy, ownFileOf(agent)?.file ?? []].flat().some(holds));
}

function agentNames(agents: readonly CodingAgent[]): string {
  const names = agents.map(({ name }) => name);
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
}

/**
 * The agents this run sets up besides Claude Code, from `--agents` or a question. The question comes in a project
 * without a config that holds files of some.
 * Undefined leaves the config's choice as it is, so a scripted run without the flag writes no agent file.
 */
export async function chooseAgents(
  run: InitRun,
  existing: ExistingConfig | undefined,
): Promise<readonly CodingAgent[] | undefined | Cancelled> {
  if (run.flags.agents !== undefined) return run.flags.agents;
  if (!run.asking.interactive || existing !== undefined) return undefined;
  const detected = detectedAgents(run.rootReal, run.session.catalog.agents);
  if (detected.length === 0) return undefined;
  const { theme, show } = run.asking.report;
  const names = agentNames(detected);
  show(fold(theme, `This project also has files for ${names}.`));
  const words = { yes: 'Yes', no: 'No, only Claude Code' };
  const answer = await chosen(run.asking, `Set up ${names} too?`, words, 'yes');
  if (answer === undefined) return CANCELLED;
  return answer ? detected : [];
}

// The options of a module that an agent needs on. The one of its own file comes from data, so it reaches only `base`.
function optionsIn(module: string, agent: CodingAgent): string[] {
  const own = module === BASE ? ownFileOf(agent) : undefined;
  return [
    ...(own === undefined ? [] : [own.option]),
    ...(agent.skills === SHARED_SKILLS ? [SHARED_SKILLS_OPTION] : []),
  ];
}

/**
 * The options the config records for the chosen agents, in each module that has one. A choice without an option's
 * agents turns it off only where the config has it on, so no other config gains an option.
 */
export function agentOptions(
  run: InitRun,
  agents: readonly CodingAgent[] | undefined,
  existing: ExistingConfig | undefined,
): Pick<ConfigAnswers, 'options'> {
  if (agents === undefined) return {};
  const { modules, agents: known } = run.session.catalog;
  const changed = [...modules].flatMap(([id, { manifest }]) => {
    const wanted = new Set(agents.flatMap((agent) => optionsIn(id, agent)));
    const names = new Set(known.flatMap((agent) => optionsIn(id, agent)));
    const values = [...names]
      .filter((name) => Object.hasOwn(manifest.options, name))
      .filter((name) => wanted.has(name) !== (existing?.config.options[id]?.[name] === true))
      .map((name) => [name, wanted.has(name)] as const);
    return values.length === 0 ? [] : [[id, Object.fromEntries(values)] as const];
  });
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

// The kit's skills in the agent's folder that are there once the run is done, the user's own version of one included.
function skillsNote(run: InitRun, planned: Planned, { skills }: CodingAgent): string {
  const there = [...planned.tree.keys()].some(
    (file) => file.startsWith(skills) && textAfter(run, planned, file) !== undefined,
  );
  return there ? ` and the skills in ${skills}` : '';
}

function importsAgents(text: string): boolean {
  return memoryImports(text).some((target) => target.replace(/^\.\//, '') === 'AGENTS.md');
}

// Why init wrote no file for the agent: the user deleted it, or one of the two files is no plain file.
function ownFileFix(run: InitRun, { plan }: Planned, file: string): string {
  const isText = plan.writes.has('AGENTS.md') || textAt(run.rootReal, 'AGENTS.md') !== undefined;
  const isGone = readConfined(run.rootReal, file, 'read for the report') === undefined;
  return isText && isGone
    ? `if you deleted the file, run ${npxLine('update', '--restore', file)}`
    : `make ${file} and AGENTS.md regular files in this project, then run ${npxLine('setup')} again`;
}

function ownFileNote(run: InitRun, planned: Planned, agent: CodingAgent, { file }: OwnFile): string {
  const text = textAfter(run, planned, file);
  if (text === undefined) {
    return `reads ${file}, which ${WORDS.setup} did not write, so it does not see AGENTS.md; ${ownFileFix(run, planned, file)}`;
  }
  if (!importsAgents(text)) return `reads ${file}, left as it is: check that it imports AGENTS.md`;
  const verb = planned.plan.writes.has(file) ? 'now imports' : 'imports';
  const skills = skillsNote(run, planned, agent);
  return `reads ${file}, which ${verb} AGENTS.md${skills === '' ? '' : `,${skills}`}`;
}

function noteOf(agent: CodingAgent, run: InitRun, planned: Planned): string {
  const own = ownFileOf(agent);
  if (own !== undefined) return ownFileNote(run, planned, agent, own);
  const end = agent.skills === SHARED_SKILLS ? '' : '; no file of its own';
  return `reads AGENTS.md as it is${skillsNote(run, planned, agent)}${end}`;
}

/** What each agent named in this run reads, by its own documentation (`packs/agents`), and gets. */
export function agentNotes(run: InitRun, planned: Planned): AgentNote[] {
  return (planned.agents ?? []).map((agent) => ({ agent: agent.id, note: noteOf(agent, run, planned) }));
}

// Init leaves a dropped agent's files, so what it wrote for an agent the run no longer names stays until update.
function leftoverLines(run: InitRun, planned: Planned): string[] {
  const { plan, tree } = planned;
  const block = `${run.brand.markerPrefix}:begin agents-import`;
  const files = run.session.catalog.agents.flatMap((agent) => ownFileOf(agent)?.file ?? []);
  const skills = plan.ops.some(
    ({ path }) =>
      path.startsWith(SHARED_SKILLS) && !tree.has(path) && textAfter(run, planned, path) !== undefined,
  );
  const left = [
    ...files
      .filter((file) => !tree.has(file) && textAfter(run, planned, file)?.includes(block) === true)
      .map((file) => `${file} keeps the kit's block`),
    ...(skills ? [`${SHARED_SKILLS} keeps the kit's skills`] : []),
  ];
  return left.map((what) => `  ${what} until ${npxLine('update')} takes out what you did not change.`);
}

/** init's "Other agents" lines: a note per agent the run names and where the guards stop; none without agents. */
export function agentLines(run: InitRun, planned: Planned): string[] {
  const { agents = [] } = planned;
  if (agents.length === 0) return [];
  const width = Math.max(...run.session.catalog.agents.map(({ name }) => name.length));
  const blocked = agents.filter(({ claudeHooks }) => claudeHooks === 'may block');
  return [
    'Other agents, by their own documentation:',
    ...agents.map((agent) => `  ${agent.name.padEnd(width)}  ${noteOf(agent, run, planned)}`),
    ...leftoverLines(run, planned),
    '  The guards and memory hooks are built for Claude Code: do not count on them in another agent.',
    ...blocked.map(({ name }) => `  The hooks may block ${name}'s commands and edits: this is not tested.`),
  ];
}
