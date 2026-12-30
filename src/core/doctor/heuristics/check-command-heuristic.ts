import { scriptNames } from '../../detect-node.js';
import { isStub } from '../agents-checks.js';
import { type CheckContext, type Draft, filesWithin } from '../check-context.js';
import { MAX_HOPS } from '../load-graph.js';

/** The names of package scripts that check a change. */
const CHECKS = ['test', 'check', 'lint', 'typecheck', 'type-check', 'verify'];
/** The package scripts that surely check nothing; any other one may run the checks, whatever its name. */
const NO_CHECK =
  /^(?:dev|start|build|serve|preview|watch|clean|deploy|release|prepare|(?:pre|post)?install)(?![a-z])/;
/** A word of a command that checks a change, and not a part of a path. */
const IN_CODE =
  /(?<![\w./-])(?:tests?|check|lint|type-?check|verify|vitest|jest|mocha|playwright|cypress|eslint|biome|tsc|pytest|rspec|turbo|nx|make|just)(?![\w/-]|\.\w)|(?<![\w-])--test\b/i;
/** A script file, which may run the checks: one of a shell, or one in a folder for scripts. */
const SCRIPT_FILE = /[\w-]\.(?:sh|bash|zsh|ps1|bat|cmd)(?![\w-])|(?<![\w/-])(?:\.\/)?(?:bin|scripts?)\/\w/i;
const MAIN = /(?:^|\/)(?:CLAUDE|AGENTS)\.md$/;
const IN_TEXT =
  /\b(?:npm|pnpm|yarn|bun|npx|make|just|turbo|nx)(?: run)? [\w:-]{0,40}(?:test|check|lint|verify)|\bnpm (?:t|tst)\b/i;
const MANAGER = /\b(?:npm|pnpm|yarn|bun|node --run)\b/;
/** A document that by its name tells how to work on the project, the commands included. */
const GUIDE = /\b(?:contributing|development|developing|testing|hacking|readme)\.md\b/i;

function mayNameOne({ graph, pieces }: CheckContext, path: string, scripts: ReadonlySet<string>): boolean {
  const { lfText, reading } = graph.file(path);
  if (reading?.kind !== 'read' || IN_TEXT.test(lfText) || GUIDE.test(lfText)) return true;
  const isRun = lfText
    .split('\n')
    .some((line) => MANAGER.test(line) && line.split(/[^\w:.-]+/).some((word) => scripts.has(word)));
  if (isRun) return true;
  return pieces(path).some(
    ({ kind, text }) =>
      kind !== 'link' && (IN_CODE.test(text) || SCRIPT_FILE.test(text) || scripts.has(text.trim())),
  );
}

/** MEM-34: a project with scripts that check a change, where its memory files name no command that may do so. */
export function checkCommandHeuristic(context: CheckContext): Draft[] {
  const { graph, manifest } = context;
  const found = manifest('');
  // A hook may add text at the start of a session, and only running it would show what that text says.
  const isAddedTo = graph.settings.some(({ lineOf }) => lineOf('hooks', 'SessionStart') !== undefined);
  if (graph.blind || isAddedTo || typeof found !== 'object') return [];
  const scripts = scriptNames(found.scripts);
  const checks = CHECKS.filter((name) => scripts.has(name));
  const files = filesWithin(context, MAX_HOPS);
  const main = files.find(({ path }) => MAIN.test(path) && graph.file(path).lfText.trim() !== '');
  if (checks.length === 0 || main === undefined) return [];
  const mayCheck = new Set([...scripts].filter((name) => !NO_CHECK.test(name)));
  // MEM-09 reports an AGENTS.md that does not load. One that names the command needs that fix, not a second line.
  const unread = graph.roots.unusedAgents.paths.filter((path) => !isStub(context, path));
  if ([...files.map(({ path }) => path), ...unread].some((path) => mayNameOne(context, path, mayCheck))) {
    return [];
  }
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
