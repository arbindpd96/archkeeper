import counts from '../../benchmarks/numbers/context-counts.json' with { type: 'json' };
import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { WRITTEN_CONFIG_VERSION } from '../core/config-schema.js';
import { lockFilePath } from '../core/lock.js';
import { LOCKFILE_VERSION } from '../core/lock-schema.js';
import { MCP_FILE, SETTINGS_FILE } from '../core/manifest-schema.js';
import type { OpKind } from '../core/plan-types.js';
import { fateOf, type PathSummary, type PlanGroup, type PlanRow } from '../core/plan-summary.js';
import type { DroppedModule } from '../core/resolve.js';
import type { Stack } from '../core/schema-parts.js';
import { sidecarPath } from '../core/sidecar.js';
import { shownLanguages, type StackProfile } from '../core/stack-profile.js';
import { escapeUnprintable } from '../core/text.js';
import { baseFolder } from './blob-store.js';
import type { Planned } from './run.js';
import type { StyleFormat } from './output.js';
import type { Reporter } from './reporter.js';

/** A number of tokens as the screens say it, such as `about 1,800`. */
export function aboutHundreds(tokens: number): string {
  return `about ${(Math.round(tokens / 100) * 100).toLocaleString('en-US')}`;
}

/** What Claude reads at every start in a new project, as Claude Code counted it for the kit's own presets. */
export function startCount(preset: string): string | undefined {
  const tokens = (counts.new as Readonly<Record<string, unknown>>)[preset];
  return typeof tokens === 'number' ? aboutHundreds(tokens) : undefined;
}

/** The {@link startCount} with its unit. */
export function startTokens(preset: string): string | undefined {
  const count = startCount(preset);
  return count === undefined ? undefined : `${count} tokens`;
}

/** The line a script gets for the chosen preset, with what Claude reads at every start. */
export function presetLine(preset: string): string {
  const tokens = startTokens(preset);
  return `Preset: ${preset}${tokens === undefined ? '' : ` (${tokens} at every start, more when your notes grow)`}`;
}

/** A line for each module the resolver left out, with its reason, such as a formatter detection did not find. */
export function droppedLines(dropped: readonly DroppedModule[]): string[] {
  return dropped.map(({ id, reason }) => escapeUnprintable(`Left out: ${id} (${reason})`));
}

/** The line a script gets for the stack in effect, in the words of the screens. */
export function stackLine(stack: readonly Stack[], profile: StackProfile): string {
  return `Stack: ${shownLanguages(stack, profile) || 'none'}`;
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
  const fate = fateOf(summary);
  if (fate === 'gone') return `  ${paint('red', 'removes'.padEnd(8))}  ${escapeUnprintable(summary.path)}`;
  const label = fate === 'beside' ? STAYS_LABEL : summary.group;
  return planLine(summary.group, `${summary.path}${detail(summary)}`, paint, label);
}

/** The plan a script gets with --verbose: every path on its own line, grouped by what happens to it, escaped. */
export function planLines(summaries: readonly PathSummary[], paint: Reporter['paint']): string[] {
  if (summaries.length === 0) return [NOTHING_PLANNED];
  return summaries.map((summary) => pathLine(summary, paint));
}

function rowLine(row: PlanRow, paint: Reporter['paint']): string {
  if (row.kind === 'path') return pathLine(row.summary, paint);
  const text = row.kind === 'root' ? row.names.join(', ') : `${String(row.count)} files in ${row.folder}/`;
  return planLine(row.group, text, paint);
}

/** The plan a script gets without --verbose: `condensePlan`'s rows in the columns and colours of `planLines`, every name escaped. */
export function condensedPlanLines(rows: readonly PlanRow[], paint: Reporter['paint']): string[] {
  if (rows.length === 0) return [NOTHING_PLANNED];
  return rows.map((row) => rowLine(row, paint));
}

/** A line under the plan for the config and the lock when the plan moves its format, which an older kit refuses. */
export function formatLines(
  { written, existing, lockFormat }: Pick<Planned, 'written' | 'existing' | 'lockFormat'>,
  brand: Brand,
): string[] {
  const formats: [file: string, from: number | undefined, to: number][] = [
    [configPath(brand), existing?.format, WRITTEN_CONFIG_VERSION],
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

/** What a sidecar is, said where a person first meets the word. */
export const SIDECAR_MEANING = "the kit's version, saved beside yours";

/** Files one to a line, with what to do about them below; nothing without files. */
export function withAdvice(files: readonly string[], advice: readonly string[]): string[] {
  if (files.length === 0) return [];
  return [...files.map((file) => `  ${escapeUnprintable(file)}`), ...advice];
}

/** The line that ends an apply, with the folder of its backup. */
export function doneLine({ backup }: { readonly backup?: string | undefined }): string {
  const kept = backup === undefined ? '' : ` A backup of what changed is in ${backup}.`;
  return escapeUnprintable(`Done.${kept}`);
}

/**
 * How to resolve the sidecars waiting for review (ADR-0014).
 * The lock records no reviewed version for a JSON file.
 * So update writes a deleted sidecar of one again until a regular UTF-8 file is there.
 */
export function sidecarLines(sidecars: readonly string[], brand: Brand): string[] {
  const json = new Set([SETTINGS_FILE, MCP_FILE].map((file) => sidecarPath(file, brand)));
  const update = `npx ${brand.npmName} update`;
  const lock = escapeUnprintable(lockFilePath(brand));
  return [
    ...withAdvice(
      sidecars.filter((sidecar) => !json.has(sidecar)),
      [
        `  Take what you want from each into its file, delete the sidecar, then run ${update}`,
        `  and commit the change together with ${lock}.`,
      ],
    ),
    ...withAdvice(
      sidecars.filter((sidecar) => json.has(sidecar)),
      [
        '  The kit adds JSON entries only to a regular UTF-8 text file, never to a symlink or a folder.',
        `  Replace yours with such a file, delete the sidecar, then run ${update} and commit`,
        `  the change together with ${lock}; or keep the sidecar and commit it as it is.`,
      ],
    ),
  ];
}

/** The step after an apply that changed what Claude Code loads when it starts. */
export const RESTART_STEP = 'Restart Claude Code so it reads the new instructions.';

/** Steps to do one after the other: numbered from 1, indented and escaped. */
export function numberedSteps(steps: readonly string[]): string[] {
  return steps.map((step, index) => `  ${String(index + 1)}. ${escapeUnprintable(step)}`);
}

/** The next steps a script gets: any sidecars to review, then `steps`, numbered. */
export function stepLines(sidecars: readonly string[], steps: readonly string[], brand: Brand): string[] {
  const review = sidecars.length === 0 ? [] : [`  Review each sidecar, ${SIDECAR_MEANING}:`];
  return ['Next steps:', ...review, ...sidecarLines(sidecars, brand), ...numberedSteps(steps)];
}
