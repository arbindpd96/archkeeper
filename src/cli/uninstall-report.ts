import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import type { Lock } from '../core/lock.js';
import { lockFilePath } from '../core/lock.js';
import { type PathSummary, type PlanRow, rowsByFolder, summarizePlan } from '../core/plan-summary.js';
import type { PlanOp } from '../core/plan-types.js';
import type { CommandReport } from '../core/report-schema.js';
import { REPORT_VERSION } from '../core/report-version.js';
import { compareText } from '../core/text.js';
import { jsonLine, type Printed } from './output.js';
import { UNINSTALL_REASONS, type Kept } from '../core/uninstall-outcome.js';
import type { UninstallPlan } from '../core/uninstall-plan.js';
import type { ApplyResult } from './apply.js';
import { backupsFolder } from './backup.js';
import type { Row } from './look/blocks.js';
import { doneLine, verboseHintLines } from './plan-lines.js';
import { noticeRows, ruleLists, ruleRows } from './plan-rows.js';
import type { UninstallRun } from './uninstall-state.js';
import { type Notice, noticeLine } from './update-report.js';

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

// A file deleted only because --force asked has a row of its own elsewhere.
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

function ruleNotices(plan: UninstallPlan): Notice[] {
  return [...ruleLists(plan.ops)].flatMap(([place, rules]) =>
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

// The plan is the last place to name --force: the run deletes the lock, and a later one could not take the rest.
function hintLines(rows: readonly PlanRow[], forcible: number): string[] {
  const verbose = verboseHintLines(rows);
  if (forcible === 0) return verbose;
  const force = '--force to remove what you changed too, after a backup.';
  return [verbose.length > 0 ? `  Add --verbose to list every file, or ${force}` : `  Add ${force}`];
}

/** The plan uninstall prints: what it deletes, edits and removes by name, then what stays and why (ADR-0014). */
export function uninstallPlanLines(
  run: UninstallRun,
  plan: UninstallPlan,
  lock: Lock,
  forcible: number,
): string[] {
  const { paint } = run.asking.report;
  const notices = uninstallNotices(run, plan, lock);
  const hints = hintLines(deletedRows(run, plan), forcible);
  return [...notices.map((notice) => noticeLine(notice, paint)), ...hints];
}

function uninstallNotices(
  run: UninstallRun,
  plan: UninstallPlan,
  lock: Lock,
  byName = [...ruleNotices(plan), ...forcedNotices(plan)],
): Notice[] {
  return [
    ...deletedRows(run, plan).map((row): Notice => ['removes', 'red', deletedText(row, plan, run.brand)]),
    ...modifiedNotices(run, plan, lock),
    ...byName,
    ...keptNotices(plan),
  ];
}

/** What a short plan still names one by one: the deny and ask rules that go, and what goes only with `--force`. */
export function namedRemovals(plan: UninstallPlan): Row[] {
  const forced = plan.ops.filter(isForced);
  return [
    ...ruleRows(plan.ops),
    ...forced.map((op): Row => ({
      label: 'Gone too',
      role: 'danger',
      text: `${named(op)}, which you changed`,
    })),
  ];
}

/** Every file of a removal with what happens to it, for a screen. */
export function everyRemoval(run: UninstallRun, plan: UninstallPlan, lock: Lock): Row[] {
  const verbose = { ...run, flags: { ...run.flags, verbose: true } };
  const own = `${run.brand.stateDir}/`;
  const notices = uninstallNotices(verbose, plan, lock, []).filter(
    ([label, , text]) => label !== 'removes' || !text.startsWith(own),
  );
  return [
    ...noticeRows(notices),
    { label: 'Gone', role: 'danger', text: `what ${run.brand.displayName} wrote down, in ${own}` },
    ...namedRemovals(plan),
  ];
}

/**
 * The lines after the apply: where the backup is, which uninstall leaves with `<state dir>/local/.gitignore`, then,
 * when it kept anything, a pointer to the kept rows. None names `--force`: the apply deleted the lock, so a later run
 * could not tell what the kit wrote.
 */
export function doneLines(plan: UninstallPlan, applied: ApplyResult): string[] {
  if (plan.kept.length === 0) return [doneLine(applied)];
  return [doneLine(applied), 'Kept what the plan lists above; everything else the kit added is gone.'];
}

/** Prints the run as the one JSON line `uninstall --json` gives, as `schema/report.schema.json` describes it. */
export function printUninstallJson(
  run: UninstallRun,
  plan: UninstallPlan,
  ending: { readonly applied: ApplyResult | null; readonly exitCode: 0 | 2; readonly force: boolean },
): void {
  if (!run.json) return;
  const report: Printed<CommandReport> = {
    reportVersion: REPORT_VERSION,
    command: 'uninstall',
    root: run.root,
    dryRun: run.flags.dryRun === true,
    force: ending.force,
    plan: summarizePlan(plan).map(({ path, group, ops }) => ({ path, group, ops })),
    kept: plan.kept.map(({ path, entry, reason }) => ({
      path,
      ...(entry === undefined ? {} : { entry }),
      reason,
    })),
    applied: ending.applied,
    exitCode: ending.exitCode,
  };
  run.session.context.output.stdout(jsonLine(report));
}
