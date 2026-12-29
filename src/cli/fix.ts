import type { StoredDraft } from '../core/fix-plan.js';
import { escapeUnprintable, quoted } from '../core/text.js';
import { applyWrites } from './apply.js';
import { reasonOf } from './apply-transaction.js';
import { assertRealStateFolders } from './backup.js';
import type { CliContext, Session } from './context.js';
import { modeFor } from './doctor.js';
import { type FixAudit, fixAudit, type GoodDraft } from './fix-audit.js';
import { refuseGlobalAnswers } from './fix-propose.js';
import { recordRun } from './fix-record.js';
import { askAbout, canAskPerson, type ChangeSize, judgedNow, refuseToAsk, sayDraft } from './fix-review.js';
import { keptDrafts, removeDraft } from './fix-store.js';
import { reporterFor, type Reporter, RESTART_STEP } from './init-report.js';
import { projectRoot } from './project-root.js';
import { uninterrupted } from './uninterrupted.js';

const COMMAND = 'fix';

interface Waiting {
  readonly path: string;
  readonly draft: StoredDraft;
}

interface FixRun {
  readonly context: CliContext;
  readonly rootReal: string;
  readonly report: Reporter;
  readonly drafts: readonly Waiting[];
}

/** What a person approved: the new text of each file, and the hash of the bytes each was made from. */
interface Approved {
  readonly writes: ReadonlyMap<string, string>;
  readonly bases: ReadonlyMap<string, string>;
  /** Whether a draft could not be offered. */
  readonly dropped: boolean;
}

function waitingDrafts({ brand }: CliContext, rootReal: string, report: Reporter): Waiting[] {
  return keptDrafts(rootReal, brand).flatMap((kept) => {
    if ('draft' in kept) return [kept];
    report.warn(`${quoted(kept.path)} ${kept.problem}, so it is left alone.`);
    return [];
  });
}

/** Judges and shows one draft; gives undefined, once it said why, for one that cannot be offered. */
function shownDraft(
  { context, report, drafts }: FixRun,
  index: number,
  audit: FixAudit,
  bases: ReadonlyMap<string, string>,
): (GoodDraft & { readonly size: ChangeSize }) | undefined {
  const { say, paint } = report;
  const draft = drafts[index]?.draft;
  if (draft === undefined) return undefined;
  const { file, finding } = draft;
  say(paint('bold', `Draft ${String(index + 1)} of ${String(drafts.length)}: ${quoted(file)} ${finding}`));
  const verdict = judgedNow(audit, draft, bases);
  if ('problem' in verdict) {
    const fate = canAskPerson(context) ? ' This draft is dropped, unless you quit.' : '';
    say(`${paint('red', 'Not offered:')} ${verdict.problem}.${fate}\n`);
    return undefined;
  }
  const size = sayDraft(report, file, verdict);
  say();
  return { ...verdict, size };
}

/** Asks about each draft in turn, on the text the earlier yeses left; undefined when the person quits. */
async function review(run: FixRun, start: FixAudit): Promise<Approved | undefined> {
  const [writes, bases] = [new Map<string, string>(), new Map<string, string>()];
  let audit = start;
  let dropped = false;
  for (const [index, { draft }] of run.drafts.entries()) {
    const good = shownDraft(run, index, audit, bases);
    if (good === undefined) {
      dropped = true;
      continue;
    }
    const answer = await askAbout(run.context, draft.file, good.size);
    if (answer === 'no') continue;
    // Only a clear yes writes; anything else, Ctrl+C included, ends the run.
    if (answer !== 'yes') return undefined;
    audit = good.next;
    writes.set(draft.file, good.after);
    bases.set(draft.file, draft.baseHash);
  }
  return { writes, bases, dropped };
}

function recorded(
  { context, rootReal, report }: FixRun,
  backup: string,
  writes: Approved['writes'],
): boolean {
  try {
    recordRun(rootReal, context.brand, backup, writes);
    return true;
  } catch (error) {
    report.warn(`This run could not be recorded, so fix --undo cannot take it back: ${reasonOf(error)}`);
    return false;
  }
}

function writeApproved(run: FixRun, { writes, bases }: Approved): void {
  const { context, rootReal, report } = run;
  const { backup, warnings, canUndo } = uninterrupted(() => {
    const result = applyWrites(rootReal, writes, bases, context.brand);
    return { ...result, canUndo: result.backup !== undefined && recorded(run, result.backup, writes) };
  });
  if (backup === undefined) {
    report.say('No change was approved, so nothing was written.');
    return;
  }
  report.say(`Changed: ${[...writes.keys()].map(quoted).join(', ')}`);
  report.say(`The files as they were are in ${escapeUnprintable(backup)}.`);
  if (canUndo) report.say(`npx ${context.brand.npmName} fix --undo takes this back.`);
  report.say(RESTART_STEP);
  for (const warning of warnings) report.warn(warning);
}

/**
 * `fix` (ADR-0019): shows a person each stored draft as a diff, asks about it, and writes what they approved in one
 * apply with a backup. Where nobody can be asked it only shows the drafts. No draft goes before the apply is through.
 * Exits 0 when done, 2 when it dropped a draft it could not offer, and 1 when the person quits.
 */
export async function runFix(session: Session): Promise<number> {
  refuseGlobalAnswers(session, COMMAND);
  const { context } = session;
  const [, rootReal] = projectRoot(context, session.flags().cwd, COMMAND);
  assertRealStateFolders(rootReal, context.brand);
  const report = reporterFor(context.output, false);
  const drafts = waitingDrafts(context, rootReal, report);
  if (drafts.length === 0) {
    report.say('No draft waits. In Claude Code, /doctor-fix drafts fixes for what doctor finds.');
    return 0;
  }
  const run: FixRun = { context, rootReal, report, drafts };
  const audit = fixAudit(session, rootReal, modeFor(session, rootReal, COMMAND));
  if (!canAskPerson(context)) {
    for (const index of drafts.keys()) shownDraft(run, index, audit, new Map());
    refuseToAsk(context, COMMAND);
  }
  const approved = await review(run, audit);
  if (approved === undefined) {
    report.say('Nothing was changed, and every draft still waits.');
    return 1;
  }
  writeApproved(run, approved);
  for (const { path } of drafts) removeDraft(rootReal, context.brand, path);
  return approved.dropped ? 2 : 0;
}
