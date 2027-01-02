import { WORDS } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import { withoutHelpers } from '../core/parts.js';
import { condensePlan, summarizePlan } from '../core/plan-summary.js';
import { RELAXED } from '../core/relaxed-rules.js';
import { shownLanguages } from '../core/stack-profile.js';
import { agentNoteWarnings } from './agent-notes.js';
import { guardsLeftOut } from './asking.js';
import { commandsMovedWarnings, offerKeptWarnings } from './commands-moved.js';
import { installPlanLine } from './compose-install.js';
import { guardsOffWarning } from './init-answers.js';
import { shownCommandWarnings } from './init-config-commands.js';
import { lintHint, lintLines } from './init-lint.js';
import { ownHooksRow, ownHooksWarnings } from './init-own-hooks.js';
import type { InitPlanned, InitRun } from './init-run.js';
import { rows } from './look/blocks.js';
import { fold } from './look/lines.js';
import { ownRulesLine } from './own-rules.js';
import { presetWarnings, rulesKeptWarnings, strictRows } from './permission-warnings.js';
import {
  condensedPlanLines,
  droppedLines,
  formatLines,
  planLines,
  presetLine,
  stackLine,
  stateLines,
  verboseHintLines,
} from './plan-lines.js';
import { noticeRows } from './plan-rows.js';
import { foreignWarnings } from './plugin-offer.js';
import { newCheckWarnings } from './relaxed-checks.js';
import type { ExistingConfig } from './project-config.js';
import { planPage } from './setup-screens.js';
import { clashWarnings } from './slash-clashes.js';
import { agreementWarnings, type StopAgreement } from './stop-agreement.js';
import { tableWarnings } from './tokens-table.js';
import { stopLines } from './unasked-commands.js';
import { leftConflictWarnings } from './update-conflicts.js';
import { waitingNotices } from './update-report.js';
import { fileRows, stateRows } from './update-screen.js';

/** Why the plan leaves a part out, in the few words that fit behind its name. */
const SHORT_REASONS: ReadonlyMap<string, string> = new Map([
  ['format-on-edit', 'no formatter found'],
  ['duplicate-check', 'reads TypeScript, JavaScript and Python'],
]);

function planListing(run: InitRun, planned: InitPlanned): string[] {
  const { paint } = run.asking.report;
  const summaries = summarizePlan(planned.plan);
  const state = [...stateLines(planned.written, run.brand), ...formatLines(planned, run.brand)];
  const { lintLeft } = planned;
  if (run.flags.verbose === true) {
    return [...planLines(summaries, paint), ...state, ...lintLines(run, lintLeft)];
  }
  const rows = condensePlan(summaries);
  const short = [...condensedPlanLines(rows, paint), ...state];
  return [...short, ...lintHint(verboseHintLines(rows), lintLeft)];
}

// --stop-check is a yes too, to the command init detects.
const isByFlag = (run: InitRun, agreement: StopAgreement | undefined): boolean =>
  run.agreesByFlag && agreement?.detected === true;

// The flag's yes has no question, so a person gets the block of one to read.
function flaggedStop(run: InitRun, agreement: StopAgreement | undefined): StopAgreement | undefined {
  const isOpen = agreement?.id !== undefined && !agreement.agreed;
  return run.inPerson && isOpen && isByFlag(run, agreement) ? agreement : undefined;
}

function hookWarnings(run: InitRun, planned: InitPlanned, agreement: StopAgreement | undefined): string[] {
  const { interactive } = run.asking;
  const asks = (interactive || isByFlag(run, agreement)) && run.flags.dryRun !== true;
  const writes = planned.written.length > 0;
  const chance = { asks, interactive, seen: planned.stopSeen, brand: run.brand };
  return [
    ...presetWarnings(run, planned, run.inPerson),
    ...rulesKeptWarnings(run, planned),
    ...newCheckWarnings(run, planned, run.flags.permissions === RELAXED),
    ...(run.inPerson || interactive ? [] : ownHooksWarnings(run, planned)),
    ...shownCommandWarnings(planned, run.brand, agreement, interactive && asks && writes),
    ...(flaggedStop(run, agreement) === undefined ? agreementWarnings(agreement, chance) : []),
  ];
}

/**
 * Whether the question about the guards says all there is to say: the config leaves them out of a project that has none
 * yet. Guards that stay installed, or a part of them that an optOut entry leaves out, need the warning that names them.
 */
export function asksAboutGuards({ asking }: InitRun, planned: InitPlanned): boolean {
  const { next, hooksKept, optedOut, written } = planned;
  const isFresh = hooksKept.length === 0 && optedOut.length === 0;
  return asking.interactive && written.length > 0 && isFresh && guardsLeftOut(next.config).length > 0;
}

function guardWarnings(run: InitRun, planned: InitPlanned): string[] {
  if (asksAboutGuards(run, planned)) return [];
  const guards = guardsLeftOut(planned.next.config);
  const { hooksKept, optedOut } = planned;
  return [
    ...(guards.length > 0 ? [guardsOffWarning(guards, hooksKept.length > 0, run.brand)] : []),
    ...(optedOut.length > 0
      ? [
          `optOut in ${configPath(run.brand)} leaves out ${optedOut.join(', ')}, so these protections are ` +
            `off for everyone who runs ${WORDS.setup} with this config`,
        ]
      : []),
  ];
}

/** Warns of all that a person should know before they say yes to the plan. */
export function warnOfPlan(run: InitRun, planned: InitPlanned, agreement: StopAgreement | undefined): void {
  const warnings = [
    ...guardWarnings(run, planned),
    ...foreignWarnings(run),
    ...commandsMovedWarnings(planned, run),
    ...offerKeptWarnings(planned, run.brand),
    ...clashWarnings(planned.slashClashes, run.brand),
    ...leftConflictWarnings(planned.plan),
    ...hookWarnings(run, planned, agreement),
    ...agentNoteWarnings(run, planned),
    ...tableWarnings(run, planned),
  ];
  const { warn, show, theme } = run.asking.report;
  for (const warning of warnings) warn(warning);
  const flagged = flaggedStop(run, agreement);
  if (flagged !== undefined) show(...stopLines(theme, flagged, run.brand));
}

/** Prints the plan as a script and a pipe get it: the settings in effect, then the files by what happens to them. */
export function sayPlan(run: InitRun, planned: InitPlanned): void {
  const { say, paint, fold: folded } = run.asking.report;
  say(presetLine(planned.next.config.preset));
  const ownRules = ownRulesLine(run, planned);
  if (ownRules !== undefined) say(folded(ownRules));
  say(stackLine(planned.stack, planned.profile));
  say(folded(`Modules: ${withoutHelpers(planned.modules, run.session.catalog).join(', ')}`));
  for (const line of droppedLines(planned.dropped)) say(line);
  say();
  say(paint('bold', 'Plan:'));
  for (const line of planListing(run, planned)) say(line);
  if (run.flags.installSuperpowers === true) say(installPlanLine(run.session.catalog.compose.superpowers));
}

/** Every file of the plan for a person, one to a row, with the parts that were left out and why. */
export function everyFileLines(run: InitRun, planned: InitPlanned): string[] {
  return rows(run.asking.report.theme, [
    ...fileRows(planned, run.brand),
    ...noticeRows(waitingNotices(planned, run.brand)),
    ...planned.lintLeft.map(({ file }) => ({ label: 'Kept', text: `${file} stays as it is` })),
    ...stateRows(run, planned),
  ]);
}

/** Whether setup begins with the gate and the question about the size, which a given size or a config answers. */
export function asksForSize({ asking, flags }: InitRun, existing: ExistingConfig | undefined): boolean {
  return asking.interactive && flags.guided !== true && flags.preset === undefined && existing === undefined;
}

/** Shows the plan to a person in a few rows, and every file with what stays out and why as well with `--verbose`. */
export function showPlan(run: InitRun, planned: InitPlanned, git?: string): void {
  const { theme, show, say } = run.asking.report;
  const installs = run.flags.installSuperpowers === true;
  const notes = [
    ...formatLines(planned, run.brand),
    ...(installs ? [installPlanLine(run.session.catalog.compose.superpowers)] : []),
  ];
  const { stack, dropped, written, next } = planned;
  const found = shownLanguages(stack, planned.profile) || 'no language we know';
  const named = dropped.map(({ id }) => {
    const reason = SHORT_REASONS.get(id);
    return reason === undefined ? id : `${id} (${reason})`;
  });
  const without = named.length === 0 ? '' : `, without ${named.join(', ')}`;
  const { stateDir } = run.brand;
  const words = {
    isNamed: !asksForSize(run, planned.existing),
    found: `${found}, ${next.config.preset}${without}`,
    records: written.some((file) => file.startsWith(`${stateDir}/`)) ? stateDir : undefined,
    ownRules: ownRulesLine(run, planned),
    hooks: ownHooksRow(run, planned),
    strict: strictRows(run, planned),
    git,
  };
  show(
    ...planPage(theme, summarizePlan(planned.plan), words, run.brand),
    notes.flatMap((note) => fold(theme, note.trim())),
  );
  if (run.flags.verbose !== true) return;
  show(everyFileLines(run, planned));
  for (const line of lintLines(run, planned.lintLeft)) say(line);
}
