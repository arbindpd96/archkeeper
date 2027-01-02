import path from 'node:path';
import { LANGUAGE_FILES } from '../../../core/language-files.js';
import { toLf } from '../../../core/text.js';
import { isInside, readRegularFile, realOrUndefined } from '../../../system/project.js';
import type { ToolOptions } from '../../../system/tools.js';
import {
  type CommandLookup,
  commandTool,
  nodeTool,
  pathTool,
  type ProjectTool,
  pythonTool,
  runProjectTool,
  type ToolLookup,
} from '../project-tools.js';
import type { EditedFile } from './edited-file.js';

const SCRIPTS = '.js .jsx .mjs .cjs .ts .tsx .mts .cts';
const DATA = '.json .jsonc .css .graphql .gql';

/** Finds a tool by its name in the places where its kind is installed. */
type Finder = (projectDir: string, name: string) => ToolLookup;

/** A tool format-on-edit knows: its config list, its name, how it is found, what it takes, its arguments. */
interface ToolSpec {
  readonly list: 'formatters' | 'linters';
  readonly name: string;
  readonly find: Finder;
  /** The extensions it takes, separated by spaces. */
  readonly takes: string;
  /** Its arguments before the file, separated by spaces. */
  readonly args: string;
}

const LANGUAGE_TOOLS = Object.values(LANGUAGE_FILES).flatMap(({ formatter }): ToolSpec[] => {
  if (formatter === undefined) return [];
  const [takes, args] = [formatter.takes.join(' '), formatter.arguments.join(' ')];
  return [{ list: 'formatters', name: formatter.program, find: pathTool, takes, args }];
});

// They run in this order, so the formatters come first.
const TOOLS: readonly ToolSpec[] = [
  ...LANGUAGE_TOOLS,
  {
    list: 'formatters',
    name: 'prettier',
    find: nodeTool,
    // No Markdown: prettier would re-pad the kit's blocks in AGENTS.md and CLAUDE.md. They would then no longer match
    // the lock and read as the user's edits.
    takes: `${SCRIPTS} ${DATA} .json5 .scss .less .html .vue .yaml .yml`,
    args: '--write --ignore-unknown --log-level warn',
  },
  {
    list: 'formatters',
    name: 'biome',
    find: nodeTool,
    takes: `${SCRIPTS} ${DATA}`,
    // Without the last option biome exits 1 on a file that its config or a VCS ignore file leaves out.
    args: 'format --write --no-errors-on-unmatched',
  },
  { list: 'formatters', name: 'ruff', find: pythonTool, takes: '.py .pyi', args: 'format --force-exclude' },
  // --quiet also drops the warning for an ignored file, under flat config and eslintrc alike. eslintrc refuses
  // --no-warn-ignored.
  { list: 'linters', name: 'eslint', find: nodeTool, takes: SCRIPTS, args: '--quiet' },
  {
    list: 'linters',
    name: 'ruff',
    find: pythonTool,
    takes: '.py .pyi',
    // Unsafe fixes could change what code does, or delete it, so they stay off even where the project's config sets them.
    args: 'check --fix --no-unsafe-fixes --force-exclude',
  },
];

/** What the config asks format-on-edit to run: its `formatters`, `linters` and extra `commands`. */
export interface FormatSettings {
  readonly formatters: readonly string[];
  readonly linters: readonly string[];
  readonly commands: readonly (readonly string[])[];
}

/** One run on the edited file: a recorded tool or an extra command, looked up just before it runs. */
export interface Job {
  readonly list: 'formatters' | 'linters' | 'commands';
  /** The tool's name, or the command as written. */
  readonly name: string;
  readonly lookup: () => CommandLookup;
}

/** What the runs on an edited file came to: what the checks report, the runs skipped and why, and notes for stderr. */
export interface Results {
  /** Each failing check's name line, then its output lines, each quoted with `> `, or how it exited when it printed nothing. */
  readonly reports: string[];
  readonly skipped: { readonly job: Job; readonly why: string }[];
  readonly notes: string[];
}

function toolJob(spec: ToolSpec, projectDir: string): Job {
  const lookup = (): CommandLookup => {
    const found = spec.find(projectDir, spec.name);
    return 'tool' in found ? { tool: found.tool, args: spec.args.split(' ').filter(Boolean) } : found;
  };
  return { list: spec.list, name: spec.name, lookup };
}

/**
 * The runs for an edited file, in order: one formatter, the linters, then each extra command.
 * Biome formats only where prettier does not.
 */
export function jobsFor(edited: EditedFile, settings: FormatSettings, projectDir: string): Job[] {
  const specs = TOOLS.filter(
    (spec) => settings[spec.list].includes(spec.name) && spec.takes.split(' ').includes(edited.extension),
  );
  const prettier = specs.some((spec) => spec.name === 'prettier');
  const tools = specs
    .filter((spec) => !prettier || spec.name !== 'biome')
    .map((spec) => toolJob(spec, projectDir));
  const commands = settings.commands.map((argv): Job => ({
    list: 'commands',
    name: argv.join(' '),
    lookup: () => commandTool(projectDir, argv),
  }));
  return [...tools, ...commands];
}

/** Where a batch of runs works: the edited file, the project folder, and the results it adds to. */
interface Batch {
  readonly edited: EditedFile;
  readonly projectDir: string;
  readonly results: Results;
}

/** Whether a version manager's starter was found: one in a folder `shims`, a script, or a link to another name. */
function isStarter(found: string, program: string, name: string): boolean {
  if (path.basename(found) === 'shims' || path.parse(program).name.toLowerCase() !== name) return true;
  try {
    return readRegularFile(program, 2, true) === '#!';
  } catch {
    // It may be run but not read, so what it is stays unknown.
    return true;
  }
}

/** Where a run starts: a version manager's starter in its own folder, anything else in the project. */
export function startOf(
  job: Pick<Job, 'list' | 'name'>,
  tool: ProjectTool,
  projectDir: string,
): Pick<ToolOptions, 'cwd' | 'env'> {
  if ('entry' in tool || job.list === 'commands') return { cwd: projectDir };
  const program = realOrUndefined(tool.program);
  const root = realOrUndefined(projectDir) ?? projectDir;
  const found = path.dirname(tool.program);
  if (program === undefined || isInside(root, program) || !isStarter(found, program, job.name)) {
    return { cwd: projectDir };
  }
  // The folder on PATH counts, even where a link there leads to the program, unless it lies in the project.
  const cwd = isInside(root, realOrUndefined(found) ?? root) ? path.dirname(program) : found;
  // ruff could write its cache into the folder it starts in, and one file needs none.
  return { cwd, env: { ...process.env, RUFF_NO_CACHE: 'true', FORCE_COLOR: '0', NO_COLOR: '1' } };
}

// A formatter's failure is only noted. A linter reports what is left with exit 1, and any other failure means it
// could not lint; any failing command reports.
function runJob(job: Job, { edited, projectDir, results }: Batch, remainingMs: number): void {
  const found = job.lookup();
  if (!('tool' in found)) {
    results.skipped.push({ job, why: 'missing' in found ? `not found in ${found.missing}` : found.refused });
    return;
  }
  const run = runProjectTool(found.tool, [...found.args, edited.file], {
    ...startOf(job, found.tool, projectDir),
    timeoutMs: remainingMs,
  });
  if (run.status === 0) return;
  const exited =
    run.status === null ? `${job.name} did not finish` : `${job.name} exited ${String(run.status)}`;
  if (run.status === null || job.list === 'formatters' || (job.list === 'linters' && run.status !== 1)) {
    results.notes.push(exited);
    return;
  }
  const output = toLf(`${run.stdout}\n${run.stderr}`)
    .replace(/^(?:[ \t]*\n)+/, '')
    .trimEnd();
  const printed = output === '' ? [exited] : output.split('\n').map((line) => `> ${line}`);
  results.reports.push(`${job.name}:`, ...printed);
}

/** Runs the jobs one after another on the edited file's real path, all within one budget of `budgetMs`. */
export function runJobs(
  jobs: readonly Job[],
  edited: EditedFile,
  projectDir: string,
  budgetMs: number,
): Results {
  const deadline = Date.now() + budgetMs;
  const batch: Batch = { edited, projectDir, results: { reports: [], skipped: [], notes: [] } };
  for (const job of jobs) {
    const remainingMs = deadline - Date.now();
    if (remainingMs > 0) runJob(job, batch, remainingMs);
    else batch.results.notes.push(`${job.name} ran out of time`);
  }
  return batch.results;
}
