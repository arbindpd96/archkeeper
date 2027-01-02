import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import { type HeldCause, heldCause } from '../core/held-cause.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { rejectPath } from '../core/merge3/reject-text.js';
import { ownStopHook, whyLeftOut } from '../core/own-stop-hook.js';
import { condensePlan, type PathSummary, type PlanRow, summarizePlan } from '../core/plan-summary.js';
import type { PlanOp } from '../core/plan-types.js';
import type { CommandReport } from '../core/report-schema.js';
import { REPORT_VERSION } from '../core/report-version.js';
import { sidecarPath } from '../core/sidecar.js';
import { renamedCommands } from '../core/slash-skills.js';
import { escapeUnprintable } from '../core/text.js';
import type { ApplyResult } from './apply.js';
import {
  condensedPlanLines,
  formatLines,
  planLines,
  STAYS_LABEL,
  stateLines,
  verboseHintLines,
} from './plan-lines.js';
import type { Reporter } from './reporter.js';
import { textAt } from './project-files.js';
import { newModules } from './module-news.js';
import { jsonLine, type Printed, type StyleFormat } from './output.js';
import { isReject, waitingAfter } from './update-conflicts.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';

/** A row under update's or uninstall's plan: its label and the colour of it, what it says, and the operation it is of. */
export type Notice = readonly [label: string, style: StyleFormat, text: string, op?: PlanOp];

// A sidecar the user edited, or a file of theirs at its path, keeps a kit version out.
const WITHHELD: ReadonlySet<HeldCause | undefined> = new Set(['sidecarEdited', 'sidecarUnsure']);
// What is held for any other cause has a row that says `kept` (ADR-0014).
const NO_KEPT_ROW: ReadonlySet<HeldCause | undefined> = new Set([undefined, 'deleted', 'git']);
/** The owned key of a deny or ask rule, which ADR-0014 has every command list by name when it takes one out. */
export const DENY_OR_ASK_RULE = /^permissions\.(?:ask|deny) /;

/** A row in the plan's columns: its label padded and painted, then its text, escaped. */
export function noticeLine([label, style, text]: Notice, paint: Reporter['paint']): string {
  return `  ${paint(style, label.padEnd(8))}  ${escapeUnprintable(text)}`;
}

/** What an operation is about, by name: a file, or a block or an entry in it. */
export function named({ path, entry }: Pick<PlanOp, 'path' | 'entry'>): string {
  return entry === undefined ? path : `${path} ${entry}`;
}

function opNotice(op: PlanOp): Notice[] {
  const text = `${named(op)}: ${op.reason}`;
  if (op.kind === 'delete' && op.path === SETTINGS_FILE && DENY_OR_ASK_RULE.test(op.entry ?? '')) {
    return [['removes', 'red', text, op]];
  }
  const cause = heldCause(op);
  if (op.kind !== 'skip' || NO_KEPT_ROW.has(cause)) return [];
  return [[cause === 'unownable' ? 'left' : 'kept', 'yellow', text, op]];
}

function renameNotices({ plan, tree }: UpdatePlanned): Notice[] {
  const renamed = renamedCommands(plan.ops, tree);
  return renamed.length === 0 ? [] : [['renamed', 'yellow', renamed.join(', ')]];
}

/**
 * A row for each file that waits from before, or with a conflict that git left.
 * A sidecar written now has its conflict row, and one the user edited has a kept row that says the kit holds back.
 */
export function waitingNotices(planned: Pick<UpdatePlanned, 'plan'>, brand: Brand): Notice[] {
  const { ops } = planned.plan;
  const shown = new Set(
    ops
      .filter((op) => op.kind === 'sidecar' || WITHHELD.has(heldCause(op)))
      .map((op) => sidecarPath(op.path, brand)),
  );
  const { sidecars, conflicts } = waitingAfter(planned, brand);
  const now = new Set(
    ops.filter((op) => op.kind === 'conflict').flatMap(({ path }) => [path, rejectPath(path)]),
  );
  const fromGit = new Map(
    ops.filter((op) => heldCause(op) === 'git').map(({ path, reason }) => [path, reason]),
  );
  const why = (file: string): string =>
    fromGit.get(file) ?? `${isReject(file) ? 'kit changes' : 'a conflict'} from before, to resolve`;
  return [
    ...sidecars
      .filter((sidecar) => !shown.has(sidecar))
      .map((sidecar) => `${sidecar}: the kit version from an earlier run, to review`),
    ...conflicts.filter((file) => !now.has(file)).map((file) => `${file}: ${why(file)}`),
  ].map((text): Notice => ['waits', 'red', text]);
}

// A row per file for what the modules just turned on write and the user once deleted, which stays deleted.
function leftOutNotices({ plan, tree }: UpdatePlanned, ids: readonly string[]): Notice[] {
  const isTheirs = ({ path, entry }: PlanOp): boolean =>
    tree
      .get(path)
      ?.some(
        ({ module, blockId, keys }) =>
          ids.includes(module) &&
          (entry === undefined || blockId === entry || keys?.includes(entry) === true),
      ) === true;
  const files = new Map<string, string[]>();
  for (const op of plan.ops) {
    if (heldCause(op) !== 'deleted' || !isTheirs(op)) continue;
    files.set(op.path, [...(files.get(op.path) ?? []), ...(op.entry === undefined ? [] : [op.entry])]);
  }
  return [...files].map(([path, entries]) => {
    const what = entries.length === 0 ? path : `${path} (${entries.join(', ')})`;
    return ['left out', 'yellow', `${what}: you deleted it; update --restore ${path} brings it back`];
  });
}

// One row for the documents that the modules just turned off leave to the user.
function documentNotices(rootReal: string, { plan }: UpdatePlanned, ids: readonly string[]): Notice[] {
  const documents = [...plan.lock.files]
    .filter(([, { module, strategy }]) => ids.includes(module) && strategy === 'create-only')
    .map(([path]) => path)
    .filter((path) => textAt(rootReal, path) !== undefined);
  return documents.length === 0 ? [] : [['stays', 'green', `${documents.join(', ')}: yours to keep`]];
}

function choiceNotices(run: UpdateRun, planned: UpdatePlanned): Notice[] {
  if (run.choice === undefined) return [];
  const { ids, isOn } = run.choice;
  return isOn ? leftOutNotices(planned, ids) : documentNotices(run.rootReal, planned, ids);
}

/** Why `turn` leaves a part out: its user took out or changed the Stop hook it once had. */
export function whyQuiet(
  id: string,
  { plan: { lock } }: Pick<UpdatePlanned, 'plan'>,
  brand: Brand,
): ReturnType<typeof whyLeftOut> {
  const hook = ownStopHook(id, brand);
  return hook && whyLeftOut(hook, (key) => lock.json.get(SETTINGS_FILE)?.has(key) === true, lock.removed);
}

/** The Stop hooks of their own that a plan takes from parts which `turn` speaks for from then on, by path. */
export function replacedHooks(planned: UpdatePlanned, brand: Brand): Set<string> {
  const scripts = planned.modules
    .filter((id) => whyQuiet(id, planned, brand) === undefined)
    .flatMap((id) => ownStopHook(id, brand)?.script ?? []);
  return new Set(scripts.filter((script) => planned.plan.writes.get(script) === null));
}

// Each part that is left out so, and the way back.
function quietPartNotices(planned: UpdatePlanned, brand: Brand): Notice[] {
  return planned.modules.flatMap((id): Notice[] => {
    const why = whyQuiet(id, planned, brand);
    if (why === undefined) return [];
    const turnOn = npxLine('parts', 'on', id);
    const text =
      why === 'taken out'
        ? `${id}: you took out its hook, so Claude hears nothing of it at the end of a turn; ${turnOn} brings it back`
        : `${id}: its old hook in ${SETTINGS_FILE} goes on alone; to get the new one, delete that hook there and run ${turnOn}`;
    return [['left out', 'yellow', text]];
  });
}

// A conflict row says what happens in a few words, so it fits a terminal; --verbose gives each reason in full. A
// blocks file whose unchanged blocks the plan updates is written too, beside its sidecar (ADR-0014).
function rowLines(
  row: PlanRow,
  brand: Brand,
  paint: Reporter['paint'],
  written: ReadonlyMap<string, unknown>,
): string[] {
  if (row.kind !== 'path' || row.summary.group !== 'conflict') return condensedPlanLines([row], paint);
  const { path, ops } = row.summary;
  const done = written.has(path) ? 'updated but for your edits' : 'kept as it is';
  const reject = rejectPath(path);
  const merged = written.has(reject)
    ? `merged but for the lines you changed too; the kit's go to ${reject}`
    : 'merged, with a conflict marked in it for each place you changed too';
  const texts = [
    ...(ops.some((op) => op.kind === 'conflict') ? [['conflict', merged] as const] : []),
    ...(ops.some((op) => op.kind === 'sidecar')
      ? [[STAYS_LABEL, `${done}; the kit's version goes to ${sidecarPath(path, brand)}`] as const]
      : []),
  ];
  return texts.map(([label, text]) => noticeLine([label, 'red', `${path}: ${text}`], paint));
}

/** The plan update prints: init's short plan, then a row for all that waits, stays or goes. */
export function updatePlanLines(run: UpdateRun, planned: UpdatePlanned): string[] {
  const { paint } = run.asking.report;
  const verbose = run.flags.verbose === true;
  const summaries = plannedPaths(planned);
  const rows = condensePlan(summaries);
  const listed = verbose
    ? planLines(summaries, paint)
    : rows.flatMap((row) => rowLines(row, run.brand, paint, planned.plan.writes));
  const notices = updateNotices(run, planned);
  const state = [...stateLines(planned.written, run.brand), ...formatLines(planned, run.brand)];
  const hint = verbose ? [] : verboseHintLines(rows);
  return [...listed, ...state, ...notices.map((notice) => noticeLine(notice, paint)), ...hint];
}

/** The paths of the plan without those that have a row among {@link updateNotices}. */
export function plannedPaths({ plan }: Pick<UpdatePlanned, 'plan'>): PathSummary[] {
  // A file that git's conflict holds back has its row among those that wait; one that --restore writes has both.
  const heldBack = new Set(plan.gitConflicts?.filter((file) => !plan.writes.has(file)));
  return summarizePlan(plan).filter(({ path }) => !heldBack.has(path));
}

/** A row for all that waits, stays or goes, each deny or ask rule by name (ADR-0014). */
export function updateNotices(run: UpdateRun, planned: UpdatePlanned): Notice[] {
  return [
    ...renameNotices(planned),
    ...waitingNotices(planned, run.brand),
    ...planned.plan.ops.flatMap(opNotice),
    ...quietPartNotices(planned, run.brand),
    ...choiceNotices(run, planned),
  ];
}

/** Prints the run as the one JSON line `update --json` gives, as `schema/report.schema.json` describes it. */
export function printUpdateJson(
  run: UpdateRun,
  planned: UpdatePlanned,
  applied: ApplyResult | null,
  ending: { readonly exitCode: 0 | 1 | 2; readonly nextSteps: readonly string[] },
): void {
  if (!run.json) return;
  const waiting = waitingAfter(planned, run.brand);
  const report: Printed<CommandReport> = {
    reportVersion: REPORT_VERSION,
    command: 'update',
    root: run.root,
    dryRun: run.flags.dryRun === true,
    check: run.flags.check === true,
    restore: run.flags.restore ?? null,
    kit: { from: planned.from, to: run.kit.version },
    preset: planned.next.config.preset,
    stack: planned.stack,
    modules: planned.modules,
    newModules: newModules(run, planned),
    dropped: planned.dropped.map(({ id, reason }) => ({ id, reason })),
    plan: summarizePlan(planned.plan).map(({ path, group, ops }) => ({ path, group, ops })),
    config: { path: configPath(run.brand), changed: planned.written.includes(configPath(run.brand)) },
    sidecars: waiting.sidecars,
    conflicts: waiting.conflicts,
    warnings: run.warnings,
    applied,
    nextSteps: ending.nextSteps,
    exitCode: ending.exitCode,
  };
  run.session.context.output.stdout(jsonLine(report));
}
