import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { configVersionFor } from '../core/config-schema.js';
import type { ProblemReport } from '../core/errors.js';
import { currentName } from '../core/legacy.js';
import { lockFilePath } from '../core/lock.js';
import { LOCKFILE_VERSION } from '../core/lock-schema.js';
import { MCP_FILE, SETTINGS_FILE } from '../core/manifest-schema.js';
import type { OpKind } from '../core/plan-types.js';
import type { PathSummary, PlanGroup, PlanRow } from '../core/plan-summary.js';
import type { DroppedModule } from '../core/resolve.js';
import { type Stack, STACK_NAMES } from '../core/schema-parts.js';
import { sidecarPath } from '../core/sidecar.js';
import { SLASH } from '../core/slash-names.js';
import { type StackProfile, stackSummary } from '../core/stack-profile.js';
import { escapeUnprintable } from '../core/text.js';
import { unifiedDiff } from '../core/unified-diff.js';
import { baseFolder } from './blob-store.js';
import { type Planned, textAt } from './init-run.js';
import { type CliOutput, folded, type StyleFormat, styled } from './output.js';

/** What init prints: lines on stdout unless --json is set, warnings on stderr always. */
export interface Reporter {
  readonly say: (text?: string) => void;
  readonly warn: (text: string) => void;
  readonly paint: (format: StyleFormat, text: string) => string;
  /** Breaks a sentence between words where the terminal is full; never for a command or path someone copies. */
  readonly fold: (sentence: string, whole?: number) => string;
}

/** A reporter over `output`; with `json` set, only warnings and the final JSON reach the terminal. */
export function reporterFor(output: CliOutput, json: boolean): Reporter {
  return {
    say: (text = '') => {
      if (!json) output.stdout(`${text}\n`);
    },
    warn: (text) => {
      output.stderr(`${styled(output, 'yellow', 'Warning:', 'stderr')} ${escapeUnprintable(text)}\n`);
    },
    paint: (format, text) => styled(output, format, text),
    fold: (sentence, whole) => folded(sentence, output.columns, whole),
  };
}

/** Warns about each problem as `file: location: problem (hint)`, such as a file detection could not read. */
export function warnProblems(report: Reporter, reports: readonly ProblemReport[]): void {
  for (const { file, location, problem, hint } of reports) {
    report.warn(`${file}: ${location === '' ? '' : `${location}: `}${problem} (${hint})`);
  }
}

function toolLine(profile: StackProfile): string[] {
  const { formatters, linters, typeCheckers, testRunners } = profile.tools;
  const jobs: [string, readonly string[]][] = [
    ['format', formatters],
    ['lint', linters],
    ['types', typeCheckers],
    ['tests', testRunners],
  ];
  const found = jobs
    .filter(([, tools]) => tools.length > 0)
    .map(([job, tools]) => `${job}: ${tools.join(', ')}`);
  return found.length === 0 ? [] : [`  ${found.join('; ')}`];
}

function extrasLine(profile: StackProfile): string[] {
  const { claudeMd, agentsMd, settings, hooks, skills } = profile.claude;
  const setup = [
    ...(claudeMd ? ['CLAUDE.md'] : []),
    ...(agentsMd ? ['AGENTS.md'] : []),
    ...(settings ? ['.claude/settings.json'] : []),
    ...(hooks ? ['.claude/hooks'] : []),
    ...(skills ? ['.claude/skills'] : []),
  ];
  const extras = [
    ...(profile.frameworks.length > 0 ? [`frameworks: ${profile.frameworks.join(', ')}`] : []),
    ...(profile.monorepo ? ['a monorepo root'] : []),
    ...(setup.length > 0 ? [`already has ${setup.join(', ')}`] : []),
  ];
  return extras.length === 0 ? [] : [`  ${extras.join('; ')}`];
}

/** A line for each module the resolver left out, with its reason, such as a formatter detection did not find (#37). */
export function droppedLines(dropped: readonly DroppedModule[]): string[] {
  return dropped.map(({ id, reason }) => escapeUnprintable(`Left out: ${id} (${reason})`));
}

/** The detected stack in a few lines, the first step of init (#27). */
export function detectedLines(profile: StackProfile): string[] {
  const summary = stackSummary(profile);
  const found = summary === '' ? 'no TS/JS or Python project files' : summary;
  return [`Detected: ${found}`, ...toolLine(profile), ...extrasLine(profile)];
}

/** The stack in effect, by the names of its languages, as init and update print it. */
export function stackLine(stack: readonly Stack[]): string {
  return `Stack: ${stack.map((name) => STACK_NAMES[name]).join(', ') || 'none'}`;
}

const GROUP_STYLE: Readonly<Record<PlanGroup, StyleFormat>> = {
  create: 'green',
  modify: 'yellow',
  conflict: 'red',
  skip: 'dim',
};

const OP_WORDS: Readonly<Record<OpKind, string>> = {
  create: 'write',
  insertBlock: 'add block',
  replaceBlock: 'update block',
  mergeJson: 'add',
  merge: 'merge',
  conflict: 'conflict',
  sidecar: 'sidecar',
  adopt: 'adopt',
  skip: 'keep',
  delete: 'remove',
  respectRemoval: 'keep removed',
};

function detail(summary: PathSummary): string {
  if (summary.group === 'conflict') {
    const conflict = summary.ops.find((op) => op.kind === 'conflict');
    const sidecar = summary.ops.find((op) => op.kind === 'sidecar');
    const reasons = [conflict, sidecar].flatMap((op) => (op === undefined ? [] : [op.reason]));
    return `: ${reasons.join('; ')}`;
  }
  if (summary.group !== 'modify') return '';
  const changes = summary.ops.filter((op) => !['skip', 'adopt'].includes(op.kind));
  const words = changes.map((op) => `${OP_WORDS[op.kind]}${op.entry === undefined ? '' : ` ${op.entry}`}`);
  return words.length === 0 ? '' : ` (${words.join(', ')})`;
}

const NOTHING_PLANNED = '  nothing to plan';

/** The label of a file of the user's that stays, with the kit's version beside it: only a merge is a `conflict`. */
export const STAYS_LABEL = 'yours stays';

function planLine(group: PlanGroup, text: string, paint: Reporter['paint'], label: string = group): string {
  return `  ${paint(GROUP_STYLE[group], label.padEnd(8))}  ${escapeUnprintable(text)}`;
}

function pathLine(summary: PathSummary, paint: Reporter['paint']): string {
  const goes = summary.ops.some((op) => op.kind === 'delete' && op.entry === undefined);
  if (summary.group === 'modify' && goes) {
    return `  ${paint('red', 'removes'.padEnd(8))}  ${escapeUnprintable(summary.path)}`;
  }
  const stays = summary.group === 'conflict' && !summary.ops.some((op) => op.kind === 'conflict');
  const label = stays ? STAYS_LABEL : summary.group;
  return planLine(summary.group, `${summary.path}${detail(summary)}`, paint, label);
}

/** The plan init prints with --verbose: every path on its own line, grouped as create, modify, conflict and skip (#27), escaped. */
export function planLines(summaries: readonly PathSummary[], paint: Reporter['paint']): string[] {
  if (summaries.length === 0) return [NOTHING_PLANNED];
  return summaries.map((summary) => pathLine(summary, paint));
}

function rowLine(row: PlanRow, paint: Reporter['paint']): string {
  if (row.kind === 'path') return pathLine(row.summary, paint);
  const text = row.kind === 'root' ? row.names.join(', ') : `${String(row.count)} files in ${row.folder}/`;
  return planLine(row.group, text, paint);
}

/** init's default plan: `condensePlan`'s rows in the columns and colours of `planLines`, every name escaped. */
export function condensedPlanLines(rows: readonly PlanRow[], paint: Reporter['paint']): string[] {
  if (rows.length === 0) return [NOTHING_PLANNED];
  return rows.map((row) => rowLine(row, paint));
}

/** A line under the plan for the config and the lock when the plan moves its format, which an older kit refuses. */
export function formatLines(
  { written, existing, next, lockFormat }: Pick<Planned, 'written' | 'existing' | 'next' | 'lockFormat'>,
  brand: Brand,
): string[] {
  const formats: [file: string, from: number | undefined, to: number][] = [
    [configPath(brand), existing?.format, configVersionFor(next.config.skills)],
    [lockFilePath(brand), lockFormat, LOCKFILE_VERSION],
  ];
  return formats
    .filter(([file, from, to]) => from !== undefined && from < to && written.includes(file))
    .map(
      ([file, from, to]) =>
        `  ${file} moves from format ${String(from)} to ${String(to)}; an older ${brand.displayName} can't read it afterwards`,
    );
}

/** The line after the plan for the kit's own files in `written`, the apply's writes: the config, then its records. */
export function stateLines(written: readonly string[], brand: Brand): string[] {
  const blobs = `${baseFolder(brand)}/`;
  const isRecord = (file: string): boolean => file === lockFilePath(brand) || file.startsWith(blobs);
  const names = [
    ...(written.includes(configPath(brand)) ? [configPath(brand)] : []),
    ...(written.some(isRecord) ? [`the kit's own records in ${brand.stateDir}/`] : []),
  ];
  return names.length === 0 ? [] : [`  and ${escapeUnprintable(names.join(' and '))}`];
}

/** The line after a short plan whose folder rows hide files, which `--verbose` lists one by one. */
export function verboseHintLines(rows: readonly PlanRow[]): string[] {
  return rows.some((row) => row.kind === 'folder') ? ['  Add --verbose to list every file.'] : [];
}

const DIFF_STYLE: readonly [prefix: string, format: StyleFormat][] = [
  ['@@', 'cyan'],
  ['+', 'green'],
  ['-', 'red'],
];

/**
 * A unified diff of one file for the terminal: each line escaped, the two file lines bold, and every other line
 * coloured by its kind, so a removed `---` rule reads as a removal, not a file line.
 */
export function diffLines(diff: string, paint: Reporter['paint']): string[] {
  return diff
    .trimEnd()
    .split('\n')
    .map((line, index) => {
      const format = index < 2 ? 'bold' : DIFF_STYLE.find(([prefix]) => line.startsWith(prefix))?.[1];
      const text = escapeUnprintable(line);
      return format === undefined ? text : paint(format, text);
    });
}

/** What {@link sayDiffs} reads of an init, update or uninstall run. */
interface DiffRun {
  readonly asking: { readonly report: Reporter };
  readonly rootReal: string;
  readonly brand: Brand;
  readonly flags: { readonly verbose?: boolean };
}

// The kit's bundled hooks and lock, under its current or an earlier name; a plan's writes never hold the base blobs.
function isMachineMade(file: string, brand: Brand): boolean {
  const name = currentName(file, brand);
  return name === lockFilePath(brand) || name.startsWith(`${brand.hookDir}/`);
}

function leftOutLines(created: number, kit: number): string[] {
  if (created + kit === 0) return [];
  const files = `${String(created)} new ${created === 1 ? 'file' : 'files'}`;
  const own = `${String(kit)} of the kit's own`;
  const what = kit === 0 ? files : created === 0 ? `${own} files` : `${files} and ${own}`;
  const [are, them] = created + kit === 1 ? ['is', 'it'] : ['are', 'them'];
  return ['', `${what} ${are} not shown. Add --verbose to read ${them}.`];
}

/** What a `--dry-run` prints of the files a plan writes: their diffs, and the line that counts those left out. */
interface ShownDiffs {
  readonly diffs: readonly string[];
  readonly notShown: readonly string[];
}

/**
 * A unified diff of each file `writes` changes, against the file as it is in the project, as `--dry-run` shows them: a
 * delete as the file's lines taken out, and nothing for a file the write leaves as it is. Without `--verbose` it only
 * counts the new files, which the plan names, and the kit's machine-made ones.
 */
export function diffsOf(run: DiffRun, writes: ReadonlyMap<string, string | null>): ShownDiffs {
  const { paint } = run.asking.report;
  const diffs: string[] = [];
  const leftOut = { created: 0, kit: 0 };
  for (const [file, text] of writes) {
    const before = textAt(run.rootReal, file);
    const diff = unifiedDiff(file, before, text ?? undefined);
    if (diff === '') continue;
    if (run.flags.verbose !== true && isMachineMade(file, run.brand)) leftOut.kit += 1;
    else if (run.flags.verbose !== true && before === undefined) leftOut.created += 1;
    else for (const line of ['', ...diffLines(diff, paint)]) diffs.push(line);
  }
  return { diffs, notShown: leftOutLines(leftOut.created, leftOut.kit) };
}

/** Prints what {@link diffsOf} gives, the count of the files left out last. */
export function sayDiffs(run: DiffRun, writes: ReadonlyMap<string, string | null>): void {
  const { diffs, notShown } = diffsOf(run, writes);
  for (const line of [...diffs, ...notShown]) run.asking.report.say(line);
}

/** What a sidecar is, said where a person first meets the word. */
export const SIDECAR_MEANING = "the kit's version, saved beside yours";

function listed(sidecars: readonly string[], advice: readonly string[]): string[] {
  if (sidecars.length === 0) return [];
  return [...sidecars.map((sidecar) => `  ${escapeUnprintable(sidecar)}`), ...advice];
}

/**
 * How to resolve the sidecars waiting for review (ADR-0014): take what you want, delete each, run update, which
 * records the kit version as reviewed in the lock so `update --check` passes, and commit. The lock records no
 * version for a JSON file's sidecar, so update writes a deleted one again until a regular UTF-8 file is there.
 */
export function sidecarLines(sidecars: readonly string[], brand: Brand): string[] {
  const json = new Set([SETTINGS_FILE, MCP_FILE].map((file) => sidecarPath(file, brand)));
  const update = `npx ${brand.npmName} update`;
  const lock = `${escapeUnprintable(brand.stateDir)}/lock.json`;
  return [
    ...listed(
      sidecars.filter((sidecar) => !json.has(sidecar)),
      [
        `  Take what you want from each into its file, delete the sidecar, then run ${update}`,
        `  and commit the change together with ${lock}.`,
      ],
    ),
    ...listed(
      sidecars.filter((sidecar) => json.has(sidecar)),
      [
        '  The kit adds JSON entries only to a regular UTF-8 text file, never to a symlink or a folder.',
        `  Replace yours with such a file, delete the sidecar, then run ${update} and commit`,
        `  the change together with ${lock}; or keep the sidecar and commit it as it is.`,
      ],
    ),
  ];
}

const START_SKILL = `.claude/skills/${SLASH.start}/SKILL.md`;

/** The step after an apply that changed what Claude Code loads when it starts. */
export const RESTART_STEP = 'Restart Claude Code so it reads the new instructions.';

// One step, not two, since the demo tapes' frames have no row left under init's output.
const COMMIT_STEP = 'Commit what init wrote, so your team gets it too, then restart Claude Code.';

const IGNORED_STEP =
  'Git ignores .claude/. To share its hooks and skills, take it out of .gitignore, then commit.';

/**
 * What init says about the user's team: to `commit` what it wrote, that the project's .gitignore leaves `.claude/` out
 * (`ignored`), or nothing.
 */
export type TeamAdvice = 'commit' | 'ignored' | 'none';

/**
 * The steps to take once init has applied its plan (#27): what `team` says, with the restart of Claude Code, start a
 * feature when one of the `files` the modules write is the /start skill, then any `more`, such as the stop
 * check's and compose's.
 */
export function nextSteps(files: readonly string[], more: readonly string[], team: TeamAdvice): string[] {
  return [
    team === 'commit' ? COMMIT_STEP : RESTART_STEP,
    ...(team === 'ignored' ? [IGNORED_STEP] : []),
    ...(files.includes(START_SKILL)
      ? [`In Claude Code, run /${SLASH.start} <name> to start your first feature.`]
      : []),
    ...more,
  ];
}

/** Steps as init prints them: numbered from 1, indented and escaped. */
export function numberedSteps(steps: readonly string[]): string[] {
  return steps.map((step, index) => `  ${String(index + 1)}. ${escapeUnprintable(step)}`);
}

/** Next steps as init and update print them: any sidecars to review, then `steps`, numbered. */
export function stepLines(sidecars: readonly string[], steps: readonly string[], brand: Brand): string[] {
  const review = sidecars.length === 0 ? [] : [`  Review each sidecar, ${SIDECAR_MEANING}:`];
  return ['Next steps:', ...review, ...sidecarLines(sidecars, brand), ...numberedSteps(steps)];
}
