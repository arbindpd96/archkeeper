import path from 'node:path';
import { WORDS } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import type { StoredDraft } from '../core/fix/draft-format.js';
import { exactHash } from '../core/hash.js';
import { SLASH } from '../core/slash-names.js';
import { quoted } from '../core/text.js';
import { skillCommand } from '../hooks/runtime/skill-command.js';
import { type ApplyResult, applyWrites, checkWrites } from './apply.js';
import { assertRealStateFolders } from './backup.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import type { CliContext, CommandSetup, Session } from './context.js';
import { modeFor } from './doctor.js';
import { type FixAudit, fixAudit, type GoodDraft } from './fix-audit.js';
import { refuseGlobalAnswers, runFixPropose } from './fix-propose.js';
import { forgetRun, recordRun } from './fix-record.js';
import {
  askAbout,
  canAskPerson,
  type ChangeSize,
  judgedNow,
  refuseToAsk,
  sayApplied,
  sayDraft,
} from './fix-review.js';
import { keptDrafts, removeDraft } from './fix-store.js';
import { runFixUndo } from './fix-undo.js';
import { mark } from './look/banner.js';
import { badge } from './look/blocks.js';
import { fold, page } from './look/lines.js';
import { reporterFor, type Reporter } from './reporter.js';
import { lstatOrUndefined } from './project-files.js';
import { projectRoot } from './project-root.js';
import { shortFolder, tell } from './screen.js';
import { reasonOf } from './thrown.js';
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

// Without a config the project may not have the command.
function skillWords(rootReal: string, { brand }: CliContext): string {
  const config = lstatOrUndefined(path.join(rootReal, configPath(brand)));
  return config === undefined ? `the ${SLASH.fix} skill` : skillCommand(rootReal, SLASH.fix, brand);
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

/** Asks about each draft in turn, on the text the earlier yeses left; CANCELLED when the person quits. */
async function review(run: FixRun, start: FixAudit): Promise<Approved | Cancelled> {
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
    if (answer !== 'yes') return CANCELLED;
    audit = good.next;
    writes.set(draft.file, good.after);
    bases.set(draft.file, draft.baseHash);
  }
  return { writes, bases, dropped };
}

/** Records the run for `fix --undo`, and says whether it could. */
function recorded(
  { context, rootReal, report }: FixRun,
  backup: string,
  { writes, bases }: Approved,
): boolean {
  const files = [...writes].map(([file, text]) => {
    return [file, { before: bases.get(file) ?? '', after: exactHash(text) }] as const;
  });
  try {
    const run = path.posix.basename(backup);
    recordRun(rootReal, context.brand, { run, files: Object.fromEntries(files) });
    return true;
  } catch (error) {
    report.warn(`This run could not be recorded, so fix --undo cannot take it back: ${reasonOf(error)}`);
    return false;
  }
}

/** Writes the files. The older record goes first, so that fix --undo never takes the older run for this one. */
function applyApproved({ context, rootReal, report }: FixRun, { writes, bases }: Approved): ApplyResult {
  // A file that changed during the questions stops the run here, with the older record still there.
  checkWrites(rootReal, writes, bases);
  const hadOlder = forgetRun(rootReal, context.brand);
  try {
    return applyWrites(rootReal, writes, bases, context.brand);
  } catch (error) {
    if (hadOlder) report.warn('The fix before this one can no longer be taken back with fix --undo.');
    throw error;
  }
}

function writeApproved(run: FixRun, approved: Approved): void {
  const { context, report } = run;
  const { writes } = approved;
  if (writes.size === 0) {
    report.say('No change was approved, so nothing was written.');
    return;
  }
  const { result, canUndo } = uninterrupted(() => {
    const applied = applyApproved(run, approved);
    return {
      result: applied,
      canUndo: applied.backup !== undefined && recorded(run, applied.backup, approved),
    };
  });
  sayApplied(report, writes.keys(), result);
  if (canUndo) report.say(`npx ${context.brand.npmName} fix --undo takes this back.`);
}

function dropDrafts({ context, rootReal, report, drafts }: FixRun): void {
  for (const draft of drafts) {
    try {
      removeDraft(rootReal, context.brand, draft.path);
    } catch (error) {
      report.warn(`${quoted(draft.path)} could not be deleted, so fix shows it again: ${reasonOf(error)}`);
    }
  }
}

/**
 * `fix` (ADR-0019): shows a person each stored draft as a diff, asks about it, and writes what they approved in one
 * apply with a backup. Where nobody can be asked it only shows the drafts. No draft goes before the apply is through.
 * Exits 0 when done, 2 when it dropped a draft it could not offer, and 1 when the person quits.
 */
async function runFix(session: Session): Promise<number> {
  refuseGlobalAnswers(session, COMMAND);
  const { context } = session;
  const [, rootReal] = projectRoot(context, session.flags().cwd, COMMAND);
  assertRealStateFolders(rootReal, context.brand);
  const report = reporterFor(context);
  const drafts = waitingDrafts(context, rootReal, report);
  if (drafts.length === 0) {
    const none = 'No draft waits.';
    const how = `In Claude Code, ${skillWords(rootReal, context)} drafts fixes for what ${WORDS.check} finds.`;
    tell(session, {
      lines: [`${none} ${how}`],
      page: (theme) =>
        page(mark(theme, COMMAND, shortFolder(theme, path.basename(rootReal)), context.brand), [
          ...fold(theme, badge(theme, 'done', none)),
          ...fold(theme, how),
        ]),
    });
    return 0;
  }
  const run: FixRun = { context, rootReal, report, drafts };
  const audit = fixAudit(session, rootReal, modeFor(session, rootReal, COMMAND));
  if (!canAskPerson(context)) {
    for (const index of drafts.keys()) shownDraft(run, index, audit, new Map());
    refuseToAsk(COMMAND);
  }
  const approved = await review(run, audit);
  if (approved === CANCELLED) {
    report.say('Nothing was changed, and every draft still waits.');
    return 1;
  }
  writeApproved(run, approved);
  dropDrafts(run);
  return approved.dropped ? 2 : 0;
}

const HELP = `
fix shows each change that the ${SLASH.fix} skill drafted in Claude Code and asks you about it, in your own terminal.
Nothing is written before the last answer, and then after a backup.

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
