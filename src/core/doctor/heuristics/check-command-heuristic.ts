import { scriptNames } from '../../detect-node.js';
import { type CheckContext, type Draft, filesWithin } from '../check-context.js';
import { MAX_HOPS } from '../load-graph.js';

/** The names of package scripts that check a change. */
const CHECKS = ['test', 'check', 'lint', 'typecheck', 'type-check', 'verify'];
/** A word of a command that checks a change, and not a part of a path. */
const IN_CODE =
  /(?<![\w./-])(?:tests?|check|lint|type-?check|verify|vitest|jest|mocha|playwright|cypress|eslint|biome|tsc|pytest|turbo|nx|make|just)(?![\w/-]|\.\w)/i;
const MAIN = /(?:^|\/)(?:CLAUDE|AGENTS)\.md$/;
const IN_TEXT =
  /\b(?:npm|pnpm|yarn|bun|npx|make|just|turbo|nx)(?: run)? [\w:-]{0,40}(?:test|check|lint|verify)/i;

/** MEM-34: a project with scripts that check a change, none of which its memory files name. */
export function checkCommandHeuristic(context: CheckContext): Draft[] {
  const { graph, manifest, pieces } = context;
  const found = manifest('');
  if (graph.blind || typeof found !== 'object') return [];
  const scripts = scriptNames(found.scripts);
  const checks = CHECKS.filter((name) => scripts.has(name));
  const files = filesWithin(context, MAX_HOPS);
  const main = files.find(({ path }) => MAIN.test(path) && graph.file(path).lfText.trim() !== '');
  if (checks.length === 0 || main === undefined) return [];
  const isNamed = files.some(({ path }) => {
    const { lfText, reading } = graph.file(path);
    if (reading?.kind !== 'read' || IN_TEXT.test(lfText)) return true;
    return pieces(path).some(({ kind, text }) => kind !== 'link' && IN_CODE.test(text));
  });
  if (isNamed) return [];
  return [
    {
      id: 'MEM-34',
      severity: 'info',
      file: main.path,
      line: null,
      problem: `no memory file names a command that checks a change; package.json has these scripts: ${checks.join(', ')}.`,
      why: 'Claude checks its own work more reliably when it is told which command to run.',
      fix: 'add one line with the command to run before a change is done.',
    },
  ];
}
