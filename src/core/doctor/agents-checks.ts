import { WORDS } from '../command-words.js';
import { loadedText } from '../loaded-text.js';
import type { Lock } from '../lock.js';
import { type CheckContext, type Draft, LOCAL_MEMORY, surelyLoads } from './check-context.js';
import { UNCHECKED } from './file-checks.js';
import type { Told } from './finding.js';
import { importAdvice, shown } from './fix-text.js';
import { UPDATE } from './kit-fix.js';
import { loads } from './load-graph.js';

const BOTH_FILES = ['pluginConfigs', 'cc-plugin-agents-md@builtin'] as const;
const IMPORT_BLOCK = 'agents-import';
/** The share of AGENTS.md's lines a CLAUDE.md holds when it is a copy. */
const COPIED = 0.8;
const STUB_LINES = 2;

type Verdict = Omit<Told, 'fix'> & { readonly fix?: string };

function linesOf({ graph }: CheckContext, file: string): string[] {
  const lines = loadedText(graph.memoryFile(file).lfText).split('\n');
  return lines.map((line) => line.trim()).filter((line) => line !== '');
}

/** Whether an AGENTS.md only sends its reader to CLAUDE.md, or holds nothing, so that it has nothing to load. */
export function isStub(context: CheckContext, agents: string): boolean {
  if (context.graph.memoryFile(agents).problem !== undefined) return false;
  const lines = linesOf(context, agents).filter((line) => !line.startsWith('#'));
  return lines.length <= STUB_LINES && lines.every((line) => line.includes('CLAUDE.md'));
}

function isCopied(context: CheckContext, agents: string, roots: readonly string[]): boolean {
  const lines = linesOf(context, agents);
  const held = new Set(roots.flatMap((root) => linesOf(context, root)));
  return lines.length > 0 && lines.filter((line) => held.has(line)).length >= lines.length * COPIED;
}

// Teammates have no CLAUDE.local.md, so what only it imports reaches one person.
function onlyLocally({ graph }: CheckContext, agents: string, team: readonly string[]): boolean {
  if (!graph.roots.certain.includes(LOCAL_MEMORY) || agents === LOCAL_MEMORY) return false;
  if (team.length === 0 && !graph.roots.above.present) return false;
  const above = graph.roots.above.imported.map((path) => graph.targetOf('', path).path);
  return !loads(graph.routesFrom([...team, ...above]), agents);
}

function importFix(at: string, agents: string, lock?: Lock): string {
  if (at === agents) return `create a CLAUDE.md that holds @${shown(agents)}.`;
  const removed = lock?.removed.some(({ path, blockId }) => path === at && blockId === IMPORT_BLOCK);
  return removed === true
    ? `run ${UPDATE} --restore ${shown(at)}, which puts back the import block that was deleted.`
    : importAdvice(at, agents, 'add ', ' on a line of its own, after the YAML frontmatter if there is one.');
}

/** What to say of an AGENTS.md at the file the finding is on; without a `fix`, {@link importFix} gives it. */
function verdictOn(context: CheckContext, agents: string, at: string): Verdict {
  const { graph } = context;
  const name = shown(agents);
  const why = `sessions here run without the rules in ${name}, unless someone turned on the both-files mode in their own settings.`;
  const isRead = graph.memoryFile(agents).problem === undefined;
  if (surelyLoads(context, agents)) {
    const problem = `${name} reaches only you: CLAUDE.local.md imports it, and no shared memory file does.`;
    return { severity: 'warn', problem, why };
  }
  const onlyLine = graph.memoryFile(at).lfText.trim();
  if (at !== agents && onlyLine.replace(/^(?:\.\.?\/)+/, '') === agents) {
    return {
      severity: 'warn',
      problem: `this file holds only the path of ${name}, so ${name} does not reach Claude: git checked a symbolic link out as a plain file.`,
      why,
      fix: importAdvice(at, agents, 'replace the path with ', ', which works on every system.'),
    };
  }
  if (isRead && isCopied(context, agents, graph.roots.certain)) {
    const problem = `Claude reads a copy of ${name} here, not the file itself, which nothing imports.`;
    return { severity: 'info', problem, why: 'an edit to one of the two does not reach the other.' };
  }
  if (!isRead || context.maybeLoads(agents)) {
    const problem = `${WORDS.check} cannot tell whether ${name} reaches Claude: a memory file turns off Claude Code's own AGENTS.md reading, and nothing that surely loads imports it.`;
    return { severity: 'info', problem, why, fix: 'run /memory in Claude Code to see which files load.' };
  }
  const which = at === agents ? 'a memory file above the project' : 'this file';
  const problem = `${name} does not reach Claude: ${which} turns off Claude Code's own AGENTS.md reading, and nothing that loads imports ${name}.`;
  return { severity: 'warn', problem, why };
}

function reachFindings(context: CheckContext, lock?: Lock): Draft[] {
  const { roots, memoryFile } = context.graph;
  const team = roots.certain.filter((path) => path !== LOCAL_MEMORY);
  const unread = roots.unusedAgents.unchecked
    .filter(
      (one) =>
        !roots.certain.some((path) =>
          memoryFile(path).imports.some(({ target }) => target.path === one.file),
        ),
    )
    .map((one) => ({ ...UNCHECKED[one.reason], file: one.file }));
  const silent = roots.unusedAgents.paths.flatMap((agents): Draft[] => {
    if (roots.certain.includes(agents) || isStub(context, agents)) return [];
    if (surelyLoads(context, agents) && !onlyLocally(context, agents, team)) return [];
    const at = team[0] ?? roots.certain[0] ?? agents;
    const { fix = importFix(at, agents, lock), ...verdict } = verdictOn(context, agents, at);
    return [{ id: 'MEM-09', file: at, line: null, ...verdict, fix }];
  });
  return [...unread, ...silent];
}

// Where MEM-09 already warns that AGENTS.md is not reached, a second warning would lower the score twice for one fault.
function modeFindings(context: CheckContext, isWarned: boolean): Draft[] {
  const { settings, roots } = context.graph;
  const unreached = !isWarned && roots.unusedAgents.paths.some((path) => !surelyLoads(context, path));
  return settings.flatMap(({ file, lineOf }): Draft[] => {
    const line = lineOf(...BOTH_FILES);
    if (line === undefined) return [];
    return [
      {
        id: 'MEM-10',
        severity: unreached ? 'warn' : 'info',
        file,
        line,
        problem: `${BOTH_FILES[0]}["${BOTH_FILES[1]}"] has no effect in project settings.`,
        why: `Claude Code reads the both-files mode only from user, --settings or managed settings, or from /config.`,
        fix: `delete the entry${unreached ? ' and import AGENTS.md from CLAUDE.md' : ''}.`,
      },
    ];
  });
}

/** MEM-09, an AGENTS.md that a memory file keeps from Claude, and MEM-10, a mode set where it does nothing. */
export function agentsFindings(context: CheckContext, lock?: Lock): Draft[] {
  const reach = reachFindings(context, lock);
  const isWarned = reach.some(({ id, severity }) => id === 'MEM-09' && severity === 'warn');
  return [...reach, ...modeFindings(context, isWarned)];
}
