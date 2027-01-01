import budgets from '../../budgets.json' with { type: 'json' };
import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { configVersionFor } from '../core/config-schema.js';
import { lockFilePath } from '../core/lock.js';
import { LOCKFILE_VERSION } from '../core/lock-schema.js';
import { MCP_FILE, SETTINGS_FILE } from '../core/manifest-schema.js';
import type { OpKind } from '../core/plan-types.js';
import type { PathSummary, PlanGroup, PlanRow } from '../core/plan-summary.js';
import type { DroppedModule } from '../core/resolve.js';
import { type Stack, STACK_NAMES } from '../core/schema-parts.js';
import { sidecarPath } from '../core/sidecar.js';
import { escapeUnprintable } from '../core/text.js';
import type { ApplyResult } from './apply.js';
import { baseFolder } from './blob-store.js';
import type { Planned } from './run.js';
import type { StyleFormat } from './output.js';
import type { Reporter } from './reporter.js';

/** The always-on token budget of a preset, from budgets.json. */
export function presetBudget(preset: string): string {
  const budget = (budgets.alwaysOnContext as Readonly<Record<string, unknown>>)[preset];
  return typeof budget === 'number'
    ? `up to ${String(budget / 1000)}k tokens always loaded`
    : 'no context budget';
}

/** The line init prints for the chosen preset, with its always-on token budget. */
export function presetLine(preset: string): string {
  return `Preset: ${preset} (${presetBudget(preset)})`;
}

/** A line for each module the resolver left out, with its reason, such as a formatter detection did not find (#37). */
export function droppedLines(dropped: readonly DroppedModule[]): string[] {
  return dropped.map(({ id, reason }) => escapeUnprintable(`Left out: ${id} (${reason})`));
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

/** What a sidecar is, said where a person first meets the word. */
export const SIDECAR_MEANING = "the kit's version, saved beside yours";

/** Files one to a line, with what to do about them below; nothing without files. */
export function listed(files: readonly string[], advice: readonly string[]): string[] {
  if (files.length === 0) return [];
  return [...files.map((file) => `  ${escapeUnprintable(file)}`), ...advice];
}

/** The line that ends an apply, with the folder of its backup. */
export function doneLine({ backup }: Pick<ApplyResult, 'backup'>): string {
  const kept = backup === undefined ? '' : ` A backup of what changed is in ${backup}.`;
  return escapeUnprintable(`Done.${kept}`);
}

/**
 * How to resolve the sidecars waiting for review (ADR-0014): take what you want, delete each, run update, which
 * records the kit version as reviewed in the lock so `update --check` passes, and commit. The lock records no
 * version for a JSON file's sidecar, so update writes a deleted one again until a regular UTF-8 file is there.
 */
export function sidecarLines(sidecars: readonly string[], brand: Brand): string[] {
  const json = new Set([SETTINGS_FILE, MCP_FILE].map((file) => sidecarPath(file, brand)));
  const update = `npx ${brand.npmName} update`;
  const lock = escapeUnprintable(lockFilePath(brand));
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

/** The step after an apply that changed what Claude Code loads when it starts. */
export const RESTART_STEP = 'Restart Claude Code so it reads the new instructions.';

/** Steps as init prints them: numbered from 1, indented and escaped. */
export function numberedSteps(steps: readonly string[]): string[] {
  return steps.map((step, index) => `  ${String(index + 1)}. ${escapeUnprintable(step)}`);
}

/** Next steps as init and update print them: any sidecars to review, then `steps`, numbered. */
export function stepLines(sidecars: readonly string[], steps: readonly string[], brand: Brand): string[] {
  const review = sidecars.length === 0 ? [] : [`  Review each sidecar, ${SIDECAR_MEANING}:`];
  return ['Next steps:', ...review, ...sidecarLines(sidecars, brand), ...numberedSteps(steps)];
}
