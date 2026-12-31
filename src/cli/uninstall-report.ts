import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import type { Lock } from '../core/lock.js';
import { lockFilePath } from '../core/lock.js';
import { type PathSummary, type PlanRow, rowsByFolder, summarizePlan } from '../core/plan-summary.js';
import type { PlanOp } from '../core/plan-types.js';
import type { CommandReport } from '../core/report-schema.js';
import { REPORT_VERSION } from '../core/report-version.js';
import { compareText, escapeUnprintable } from '../core/text.js';
import { jsonLine } from './output.js';
import { UNINSTALL_REASONS, type Kept } from '../core/uninstall-outcome.js';
import type { UninstallPlan } from '../core/uninstall-plan.js';
import type { ApplyResult } from './apply.js';
import { backupsFolder } from './backup.js';
import { verboseHintLines } from './init-report.js';
import type { UninstallRun } from './uninstall-state.js';
import { DENY_OR_ASK_RULE, type Notice, noticeLine } from './update-report.js';

function named({ path, entry }: Pick<Kept, 'path' | 'entry'>): string {
  return entry === undefined ? path : `${path} ${entry}`;
}

function isForced(op: PlanOp): boolean {
  return op.kind === 'delete' && op.reason === UNINSTALL_REASONS.forced;
}

function rowText(row: PlanRow): string {
  if (row.kind === 'path') return row.summary.path;
  if (row.kind === 'root') return row.names.join(', ');
  return `${String(row.count)} files in ${row.folder}/`;
}

// The config holds the user's settings and goes even when edited, so the row it is in says where its backup is.
function deletedText(row: PlanRow, plan: UninstallPlan, brand: Brand): string {
  const text = rowText(row);
  const config = configPath(brand);
  const keeper = `${backupsFolder(brand)}/ keeps`;
  if (text === config) return `${text}; ${keeper} a copy`;
  const holdsConfig = row.kind === 'folder' && row.folder === brand.stateDir && plan.writes.has(config);
  return holdsConfig ? `${text}; ${keeper} your config.json` : text;
}

// The files the run deletes, the lock last of all, by folder as init's short plan shows them, or each with --verbose;
// one deleted only because --force asked has a row of its own.
function deletedRows(run: UninstallRun, plan: UninstallPlan): PlanRow[] {
  const forced = new Set(
    plan.ops.filter((op) => isForced(op) && op.entry === undefined).map((op) => op.path),
  );
  const deleted = [...plan.writes].flatMap(([path, content]) =>
    content === null && !forced.has(path) ? [path] : [],
  );
  const summaries = [...deleted, lockFilePath(run.brand)]
    .sort(compareText)
    .map((path): PathSummary => ({ path, group: 'modify', ops: [] }));
  if (run.flags.verbose === true) return summaries.map((summary) => ({ kind: 'path', summary }));
  return rowsByFolder('modify', summaries);
}

// Each file that stays once the kit's blocks or entries are out of it: how many go, or, with --verbose, which.
function modifiedNotices(run: UninstallRun, plan: UninstallPlan, lock: Lock): Notice[] {
  return [...plan.writes].flatMap(([path, content]): Notice[] => {
    if (content === null) return [];
    const taken = plan.ops.filter((op) => op.path === path && op.kind === 'delete' && op.entry !== undefined);
    const [one, many] = lock.blocks.has(path) ? ['block', 'blocks'] : ['entry', 'entries'];
    const count = `${String(taken.length)} kit ${taken.length === 1 ? one : many}`;
    const what = run.flags.verbose === true ? taken.map((op) => op.entry).join(', ') : count;
    return [['modify', 'yellow', `${path} (takes out ${what})`]];
  });
}

/** The width of a plan row's text, which starts in column 13 of a terminal of 100. */
const ROW_WIDTH = 88;

function listRows(place: string, rules: readonly string[]): string[] {
  const rows: string[] = [];
  let row = `${place}:`;
  for (const [at, rule] of rules.entries()) {
    const item = at === rules.length - 1 ? rule : `${rule},`;
    const longer = `${row} ${item}`;
    if (longer.length > ROW_WIDTH) rows.push(row);
    row = longer.length > ROW_WIDTH ? item : longer;
  }
  return [...rows, row];
}

// The deny and ask rules the run removes, by name: one list for each file and kind, over as few rows as it fits.
function ruleNotices(plan: UninstallPlan): Notice[] {
  const lists = new Map<string, string[]>();
  for (const op of plan.ops) {
    const entry = op.entry ?? '';
    const [list] = DENY_OR_ASK_RULE.exec(entry) ?? [];
    if (list === undefined || op.kind !== 'delete' || isForced(op)) continue;
    const place = `${op.path} ${list.trimEnd()}`;
    lists.set(place, [...(lists.get(place) ?? []), entry.slice(list.length)]);
  }
  return [...lists].flatMap(([place, rules]) =>
    listRows(place, rules).map((row, at): Notice => [at === 0 ? 'removes' : '', 'red', row]),
  );
}

function forcedNotices(plan: UninstallPlan): Notice[] {
  return plan.ops.filter(isForced).map((op) => ['removes', 'red', `${named(op)}: ${op.reason}`]);
}

function keptNotices(plan: UninstallPlan): Notice[] {
  return plan.kept.map((kept): Notice => {
    const label = kept.reason === UNINSTALL_REASONS.left ? 'left' : 'kept';
    return [label, 'yellow', `${named(kept)}: ${kept.reason}`];
  });
}

// The hints under the plan: --verbose while folder rows hide files, and --force while the plan keeps changes it would
// remove; the run deletes the lock, so only a run with --force can take them, and no line after the apply names it.
function hintLines(rows: readonly PlanRow[], forcible: number): string[] {
  const verbose = verboseHintLines(rows);
  if (forcible === 0) return verbose;
  const force = '--force to remove what you changed too, after a backup.';
  return [verbose.length > 0 ? `  Add --verbose to list every file, or ${force}` : `  Add ${force}`];
}

/**
 * The plan uninstall prints (#41, ADR-0014): the files it deletes by folder, or each with `--verbose`, the lock
 * included, and where the config's backup is; each file it edits and keeps; the deny and ask rules it removes, by name;
 * each change of the user's that `--force` removes; then what stays, each with why, labelled `left` for a lock entry no
 * manifest could own; last the hints, `--force` among them while the plan keeps `forcible` changes it would remove.
 */
export function uninstallPlanLines(
  run: UninstallRun,
  plan: UninstallPlan,
  lock: Lock,
  forcible: number,
): string[] {
  const { paint } = run.asking.report;
  const rows = deletedRows(run, plan);
  const notices = [
    ...rows.map((row): Notice => ['removes', 'red', deletedText(row, plan, run.brand)]),
    ...modifiedNotices(run, plan, lock),
    ...ruleNotices(plan),
    ...forcedNotices(plan),
    ...keptNotices(plan),
  ];
  return [...notices.map((notice) => noticeLine(notice, paint)), ...hintLines(rows, forcible)];
}

/**
 * The lines after the apply: where the backup is, which uninstall leaves with `<state dir>/local/.gitignore`, then,
 * when it kept anything, a pointer to the kept rows. None names `--force`: the apply deleted the lock, so a later run
 * could not tell what the kit wrote.
 */
export function doneLines(plan: UninstallPlan, applied: ApplyResult): string[] {
  const backup = applied.backup === undefined ? '' : ` A backup of what changed is in ${applied.backup}.`;
  const done = escapeUnprintable(`Done.${backup}`);
  if (plan.kept.length === 0) return [done];
  return [done, 'Kept what the plan lists above; everything else the kit added is gone.'];
}

/** Prints the run as the one JSON line `uninstall --json` gives, as `schema/report.schema.json` describes it (#41). */
export function printUninstallJson(
  run: UninstallRun,
  plan: UninstallPlan,
  ending: { readonly applied: ApplyResult | null; readonly exitCode: 0 | 2; readonly force: boolean },
): void {
  if (!run.json) return;
  const { applied } = ending;
  const report: CommandReport = {
    reportVersion: REPORT_VERSION,
    command: 'uninstall',
    root: run.root,
    dryRun: run.flags.dryRun === true,
    force: ending.force,
    plan: summarizePlan(plan).map(({ path, group, ops }) => ({ path, group, ops: [...ops] })),
    kept: plan.kept.map(({ path, entry, reason }) => ({
      path,
      ...(entry === undefined ? {} : { entry }),
      reason,
    })),
    applied: applied === null ? null : { ...applied, warnings: [...applied.warnings] },
    exitCode: ending.exitCode,
  };
  run.session.context.output.stdout(jsonLine(report));
}
