import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { CONFLICT_LEFT } from '../core/merge3/marked-conflict.js';
import { rejectPath } from '../core/merge3/reject-text.js';
import { condensePlan, type PlanRow, summarizePlan } from '../core/plan-summary.js';
import { type Move, type PlanOp, UNOWNABLE } from '../core/plan-types.js';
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
  type Reporter,
  STAYS_LABEL,
  stateLines,
  verboseHintLines,
} from './init-report.js';
import { textAt } from './init-run.js';
import { newModules } from './module-news.js';
import { jsonLine, type StyleFormat } from './output.js';
import { isReject, waitingAfter } from './update-conflicts.js';
import { LEFT_REASONS } from './update-legacy.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';

/** A row under update's or uninstall's plan: its label, the colour of the label, and what it says. */
export type Notice = readonly [label: string, style: StyleFormat, text: string];

// What the planners say when a sidecar the user edited, or a file of theirs at its path, keeps a kit version out.
const WITHHELD: readonly RegExp[] = [
  / was edited or is not the kit's, so it is left alone and the kit version is not offered/,
  / so the kit cannot tell it from one the user edited and leaves it alone; /,
];
// What the planners say of a kit entry they keep, each listed on a row of its own (ADR-0014).
const KEPT: readonly RegExp[] = [
  /^diverged: /,
  /^its script is (?:gone, but |not the kit version, so the registration)/,
  /^the kit no longer writes it, but /,
  ...WITHHELD,
];
/** The owned key of a deny or ask rule, which ADR-0014 has every command list by name when it takes one out. */
export const DENY_OR_ASK_RULE = /^permissions\.(?:ask|deny) /;

/** A row in the plan's columns: its label padded and painted, then its text, escaped. */
export function noticeLine([label, style, text]: Notice, paint: Reporter['paint']): string {
  return `  ${paint(style, label.padEnd(8))}  ${escapeUnprintable(text)}`;
}

const LEFT: ReadonlySet<string> = new Set([...Object.values(LEFT_REASONS), UNOWNABLE]);

function opNotice(op: PlanOp): Notice[] {
  const named = `${op.entry === undefined ? op.path : `${op.path} ${op.entry}`}: ${op.reason}`;
  if (op.kind === 'delete' && op.path === SETTINGS_FILE && DENY_OR_ASK_RULE.test(op.entry ?? '')) {
    return [['removes', 'red', named]];
  }
  if (op.kind !== 'skip') return [];
  if (LEFT.has(op.reason)) return [['left', 'yellow', named]];
  return KEPT.some((reason) => reason.test(op.reason)) ? [['kept', 'yellow', named]] : [];
}

// The folders a move renames, once the trailing segments both ends share are taken off; undefined when they share
// none, as for a sidecar whose suffix changes.
function movedFolders({ from, to }: Move): readonly [from: string, to: string] | undefined {
  const [source, target] = [from.split('/'), to.split('/')];
  let shared = 0;
  const most = Math.min(source.length, target.length) - 1;
  while (shared < most && source.at(-1 - shared) === target.at(-1 - shared)) shared += 1;
  if (shared === 0) return undefined;
  return [source.slice(0, -shared).join('/'), target.slice(0, -shared).join('/')];
}

// A legacy install's moves (ADR-0012): a row per folder of the kit's earlier name with the count of files that move
// from it, and a row for each other move; --verbose gives every move a row.
function moveNotices(moves: readonly Move[], verbose: boolean): Notice[] {
  const groups = new Map<string, { readonly folders: readonly [string, string]; readonly moves: Move[] }>();
  for (const move of moves) {
    const folders = (verbose ? undefined : movedFolders(move)) ?? [move.from, move.to];
    const key = JSON.stringify(folders);
    const group = groups.get(key) ?? { folders, moves: [] };
    group.moves.push(move);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ folders: [from, to], moves: inGroup }): Notice => {
    const [only] = inGroup;
    if (inGroup.length === 1 && only !== undefined) return ['moves', 'yellow', `${only.from} to ${only.to}`];
    return ['moves', 'yellow', `${String(inGroup.length)} files from ${from}/ to ${to}/`];
  });
}

function renameNotices({ plan, tree }: UpdatePlanned): Notice[] {
  const renamed = renamedCommands(plan.ops, tree);
  return renamed.length === 0 ? [] : [['renamed', 'yellow', renamed.join(', ')]];
}

// A sidecar written now has its conflict row, and one the user edited has a kept row that says the kit holds back.
function waitingNotices(planned: UpdatePlanned, brand: Brand): Notice[] {
  const { ops } = planned.plan;
  const withheld = (op: PlanOp): boolean => WITHHELD.some((reason) => reason.test(op.reason));
  const shown = new Set(
    ops.filter((op) => op.kind === 'sidecar' || withheld(op)).map((op) => sidecarPath(op.path, brand)),
  );
  const { sidecars, conflicts } = waitingAfter(planned, brand);
  const now = new Set(
    ops.filter((op) => op.kind === 'conflict').flatMap(({ path }) => [path, rejectPath(path)]),
  );
  const fromGit = new Map(
    ops.filter((op) => op.reason.startsWith(CONFLICT_LEFT)).map(({ path, reason }) => [path, reason]),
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
    if (!op.reason.startsWith('the user deleted ') || !isTheirs(op)) continue;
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

/**
 * The plan update prints (#40): init's short plan by folder, or every path with `--verbose`, then the kit's own files
 * it writes, then a row for the slash commands with a new name, one for the files a legacy install moves, each sidecar
 * or conflict waiting from before, each kit entry it keeps because the user changed it, each lock entry no manifest
 * could own, each file a legacy install leaves, and each deny or ask rule it removes, then what `modules` leaves out or
 * leaves to the user; last, as in init's and uninstall's plans, the `--verbose` hint.
 */
export function updatePlanLines(run: UpdateRun, planned: UpdatePlanned): string[] {
  const { paint } = run.asking.report;
  const { moves } = planned.plan;
  const verbose = run.flags.verbose === true;
  const moved = new Set(moves.map((move) => move.from));
  // A file that git's conflict holds back has its row among those that wait; one that --restore writes has both.
  const heldBack = new Set(planned.plan.gitConflicts?.filter((file) => !planned.plan.writes.has(file)));
  const summaries = summarizePlan(planned.plan).filter(({ path }) => !moved.has(path) && !heldBack.has(path));
  const rows = condensePlan(summaries);
  const listed = verbose
    ? planLines(summaries, paint)
    : rows.flatMap((row) => rowLines(row, run.brand, paint, planned.plan.writes));
  const notices = [
    ...renameNotices(planned),
    ...moveNotices(moves, verbose),
    ...waitingNotices(planned, run.brand),
    ...planned.plan.ops.flatMap(opNotice),
    ...choiceNotices(run, planned),
  ];
  const state = [...stateLines(planned.written, run.brand), ...formatLines(planned, run.brand)];
  const hint = verbose ? [] : verboseHintLines(rows);
  return [...listed, ...state, ...notices.map((notice) => noticeLine(notice, paint)), ...hint];
}

/** Prints the run as the one JSON line `update --json` gives, as `schema/report.schema.json` describes it (#40). */
export function printUpdateJson(
  run: UpdateRun,
  planned: UpdatePlanned,
  applied: ApplyResult | null,
  ending: { readonly exitCode: 0 | 1 | 2; readonly nextSteps: readonly string[] },
): void {
  if (!run.json) return;
  const waiting = waitingAfter(planned, run.brand);
  const report: CommandReport = {
    reportVersion: REPORT_VERSION,
    command: 'update',
    root: run.root,
    dryRun: run.flags.dryRun === true,
    check: run.flags.check === true,
    restore: run.flags.restore ?? null,
    kit: { from: planned.from, to: run.kit.version },
    preset: planned.next.config.preset,
    stack: [...planned.stack],
    modules: [...planned.modules],
    newModules: newModules(run, planned),
    dropped: planned.dropped.map(({ id, reason }) => ({ id, reason })),
    plan: summarizePlan(planned.plan).map(({ path, group, ops }) => ({ path, group, ops: [...ops] })),
    config: { path: configPath(run.brand), changed: planned.written.includes(configPath(run.brand)) },
    sidecars: [...waiting.sidecars],
    conflicts: [...waiting.conflicts],
    warnings: [...run.warnings],
    applied: applied === null ? null : { ...applied, warnings: [...applied.warnings] },
    nextSteps: [...ending.nextSteps],
    exitCode: ending.exitCode,
  };
  run.session.context.output.stdout(jsonLine(report));
}
