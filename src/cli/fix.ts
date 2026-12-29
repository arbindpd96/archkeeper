import path from 'node:path';
import type { StoredDraft } from '../core/fix-plan.js';
import { exactHash } from '../core/hash.js';
import { quoted } from '../core/text.js';
import { applyWrites } from './apply.js';
import { reasonOf } from './apply-transaction.js';
import { assertRealStateFolders } from './backup.js';
import type { CliContext, CommandSetup, Session } from './context.js';
import { modeFor } from './doctor.js';
import { type FixAudit, fixAudit, type GoodDraft } from './fix-audit.js';
import { refuseGlobalAnswers, runFixPropose } from './fix-propose.js';
import { recordRun } from './fix-record.js';
import { askAbout, canAskPerson, judgedNow, refuseToAsk, sayApplied, sayDraft } from './fix-review.js';
import { keptDrafts, removeDraft } from './fix-store.js';
import { runFixUndo } from './fix-undo.js';
import { reporterFor, type Reporter } from './init-report.js';
import { projectRoot } from './project-root.js';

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
  { report, drafts }: FixRun,
  index: number,
  audit: FixAudit,
  bases: ReadonlyMap<string, string>,
): GoodDraft | undefined {
  const { say, paint } = report;
  const draft = drafts[index]?.draft;
  if (draft === undefined) return undefined;
  const { file, finding } = draft;
  say(paint('bold', `Draft ${String(index + 1)} of ${String(drafts.length)}: ${quoted(file)} ${finding}`));
  const verdict = judgedNow(audit, draft, bases);
  if ('problem' in verdict) say(`${paint('red', 'Not offered:')} ${verdict.problem}.`);
  else sayDraft(report, file, verdict);
  say();
  return 'problem' in verdict ? undefined : verdict;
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
    const answer = await askAbout(run.context, draft.file);
    if (answer === 'quit') return undefined;
    if (answer === 'no') continue;
    audit = good.next;
    writes.set(draft.file, good.after);
    bases.set(draft.file, draft.baseHash);
  }
  return { writes, bases, dropped };
}

function record({ context, rootReal, report }: FixRun, backup: string, { writes, bases }: Approved): void {
  const files = [...writes].map(([file, text]) => {
    return [file, { before: bases.get(file) ?? '', after: exactHash(text) }] as const;
  });
  try {
    const run = path.posix.basename(backup);
    recordRun(rootReal, context.brand, { run, files: Object.fromEntries(files) });
    report.say(`npx ${context.brand.npmName} fix --undo takes this back.`);
  } catch (error) {
    report.warn(`This run could not be recorded, so fix --undo cannot take it back: ${reasonOf(error)}`);
  }
}

function writeApproved(run: FixRun, approved: Approved): void {
  const { writes, bases } = approved;
  const result = applyWrites(run.rootReal, writes, bases, run.context.brand);
  if (result.backup === undefined) {
    run.report.say('No change was approved, so nothing was written.');
    return;
  }
  sayApplied(run.report, writes.keys(), result);
  record(run, result.backup, approved);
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
  for (const draft of drafts) removeDraft(rootReal, context.brand, draft.path);
  return approved.dropped ? 2 : 0;
}

const HELP = `
fix shows each change that /doctor-fix drafted in Claude Code and asks you about it, in your own terminal. Nothing is
written before the last answer, and then after a backup.

Exit codes: 0 done, or nothing waits; 2 done, but a draft was dropped or a file left alone; 1 you quit, or nobody could
be asked.`;

/** `fix`, with `--undo` for its last run, and `fix propose`, which an agent runs to hand in its drafts (ADR-0019). */
export const setupFix: CommandSetup = (command, session) => {
  command
    .helpCommand(false)
    .option('--undo', 'Put back what the last fix changed')
    .addHelpText('after', HELP)
    .action(async ({ undo = false }: { undo?: boolean }) => {
      session.finish(await (undo ? runFixUndo(session) : runFix(session)));
    });
  command
    .command('propose')
    .description('Check the drafts an agent wrote and keep the good ones for fix')
    .action(() => {
      session.finish(runFixPropose(session));
    });
};
