import { type CheckContext, type Draft, LOCAL_MEMORY, surelyLoads } from '../check-context.js';
import { named } from '../fix-text.js';
import { isPrivatePath } from '../import-target.js';
import { MEMORY_FILES } from '../view.js';

/** The instruction files and folders of other tools, which Claude Code does not read by itself. */
const OTHER_TOOLS = [
  '.cursorrules',
  '.cursor/rules',
  '.windsurfrules',
  '.clinerules',
  '.github/copilot-instructions.md',
];
const POINTS_AT_MEMORY = /\b(?:CLAUDE|AGENTS)\.md\b/;

function lateFiles(context: CheckContext): Draft[] {
  const own: ReadonlySet<string> = new Set(MEMORY_FILES);
  const nested = ['CLAUDE.md', LOCAL_MEMORY]
    .flatMap((name) => context.filesNamed(name))
    .filter((path) => !own.has(path) && !surelyLoads(context, path));
  const [first] = nested;
  if (first === undefined) return [];
  const one = nested.length === 1;
  return [
    {
      id: 'MEM-31',
      severity: 'info',
      file: first,
      line: null,
      problem: one
        ? 'this file loads only once Claude works with a file in its folder.'
        : `${String(nested.length)} memory files load only once Claude works with a file in their folder: ${named(nested)}.`,
      why: 'a session does not start with these instructions.',
      fix: 'nothing is required; keep what every session needs in the CLAUDE.md at the root.',
    },
  ];
}

// A link to a file that loads, or a text that sends its reader to one, keeps nothing from Claude.
function isCovered(context: CheckContext, path: string): boolean {
  const real = context.view.real(path);
  if (real.kind === 'folder') return context.view.list(path).length === 0;
  if (real.kind !== 'file' || isPrivatePath(real.path)) return true;
  return surelyLoads(context, real.path) || POINTS_AT_MEMORY.test(context.view.read(path) ?? '');
}

function otherTools(context: CheckContext): Draft[] {
  return OTHER_TOOLS.filter((path) => !isCovered(context, path)).map((file) => ({
    id: 'MEM-31',
    severity: 'info',
    file,
    line: null,
    problem: 'another tool reads these instructions, and Claude Code does not.',
    why: 'Claude does not follow what only they say.',
    fix: 'nothing is required; if Claude should follow them too, put them in AGENTS.md or CLAUDE.md.',
  }));
}

/** MEM-31: instruction files that Claude Code loads late, or never. */
export function reachAudit(context: CheckContext): Draft[] {
  return [...lateFiles(context), ...otherTools(context)];
}
