import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { condensePlan, pendingSidecars, type PlanRow, summarizePlan } from '../core/plan-summary.js';
import type { PlanOp } from '../core/plan-types.js';
import type { CommandReport } from '../core/report-schema.js';
import { sidecarPath } from '../core/sidecar.js';
import { escapeUnprintable } from '../core/text.js';
import type { ApplyResult } from './apply.js';
import { condensedPlanLines, planLines, type Reporter, stateLines, verboseHintLines } from './init-report.js';
import type { StyleFormat } from './output.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';

/** A row under update's plan: its label, the colour of the label, and what it says. */
type Notice = readonly [label: string, style: StyleFormat, text: string];

// What the planners say of a kit entry they keep or leave, each listed on a row of its own (ADR-0014).
const KEPT: readonly (readonly [label: string, reason: RegExp])[] = [
  ['kept', /^diverged: /],
  ['kept', /^its script is (?:gone, but the user changed|not the kit version, so the registration)/],
  ['kept', /^the kit no longer writes it, but /],
  ['left', /^the lock lists it, but no selected module writes it/],
];
// A deny or ask rule the kit takes out, or narrows by replacing it; no module may add an allow rule (ADR-0014).
const RULE = /^permissions\.(?:ask|deny) /;

function noticeLine([label, style, text]: Notice, paint: Reporter['paint']): string {
  return `  ${paint(style, label.padEnd(8))}  ${escapeUnprintable(text)}`;
}

function opNotice(op: PlanOp): Notice[] {
  const named = `${op.entry === undefined ? op.path : `${op.path} ${op.entry}`}: ${op.reason}`;
  if (op.kind === 'delete' && op.path === SETTINGS_FILE && RULE.test(op.entry ?? '')) {
    return [['removes', 'red', named]];
  }
  const found = op.kind === 'skip' ? KEPT.find(([, reason]) => reason.test(op.reason)) : undefined;
  return found === undefined ? [] : [[found[0], 'yellow', named]];
}

function waitingNotices(planned: UpdatePlanned, brand: Brand): Notice[] {
  const written = new Set(
    planned.plan.ops.filter((op) => op.kind === 'sidecar').map((op) => sidecarPath(op.path, brand)),
  );
  return pendingSidecars(planned.plan, brand)
    .filter((sidecar) => !written.has(sidecar))
    .map((sidecar): Notice => ['waits', 'red', `${sidecar}: the kit version from an earlier run, to review`]);
}

// A conflict row says what happens in a few words, so it fits a terminal; --verbose gives each reason in full.
function rowLines(row: PlanRow, brand: Brand, paint: Reporter['paint']): string[] {
  if (row.kind !== 'path' || row.summary.group !== 'conflict') return condensedPlanLines([row], paint);
  const { path } = row.summary;
  const text = `${path}: kept as it is; the kit version goes to ${sidecarPath(path, brand)}`;
  return [noticeLine(['conflict', 'red', text], paint)];
}

/**
 * The plan update prints (#40): init's short plan by folder, or every path with `--verbose`, then the kit's own files
 * it writes, then a row for each sidecar still waiting from an earlier run, each kit entry it keeps because the user
 * changed it, each lock entry no manifest could own, and each deny or ask rule it removes.
 */
export function updatePlanLines(run: UpdateRun, planned: UpdatePlanned): string[] {
  const { paint } = run.asking.report;
  const summaries = summarizePlan(planned.plan);
  const rows = condensePlan(summaries);
  const listed =
    run.flags.verbose === true
      ? planLines(summaries, paint)
      : [...rows.flatMap((row) => rowLines(row, run.brand, paint)), ...verboseHintLines(rows)];
  const notices = [...waitingNotices(planned, run.brand), ...planned.plan.ops.flatMap(opNotice)];
  const state = stateLines(planned.written, run.brand);
  return [...listed, ...state, ...notices.map((notice) => noticeLine(notice, paint))];
}

/** Prints the run as the one JSON line `update --json` gives, as `schema/report.schema.json` describes it (#40). */
export function printUpdateJson(
  run: UpdateRun,
  planned: UpdatePlanned,
  applied: ApplyResult | null,
  ending: { readonly exitCode: 0 | 1 | 2; readonly nextSteps: readonly string[] },
): void {
  if (!run.json) return;
  const report: CommandReport = {
    command: 'update',
    root: run.root,
    dryRun: run.flags.dryRun === true,
    check: run.flags.check === true,
    restore: run.flags.restore ?? null,
    kit: { from: planned.from, to: run.kit.version },
    preset: planned.next.config.preset,
    stack: [...planned.stack],
    modules: [...planned.modules],
    dropped: planned.dropped.map(({ id, reason }) => ({ id, reason })),
    plan: summarizePlan(planned.plan).map(({ path, group, ops }) => ({ path, group, ops: [...ops] })),
    config: { path: configPath(run.brand), changed: planned.written.includes(configPath(run.brand)) },
    sidecars: pendingSidecars(planned.plan, run.brand),
    warnings: [...run.warnings],
    applied: applied === null ? null : { ...applied, warnings: [...applied.warnings] },
    nextSteps: [...ending.nextSteps],
    exitCode: ending.exitCode,
  };
  run.session.context.output.stdout(`${escapeUnprintable(JSON.stringify(report))}\n`);
}
