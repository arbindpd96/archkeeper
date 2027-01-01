import type { Brand } from '../core/brand.js';
import { memoryText } from '../core/doctor/memory-file.js';
import { editable } from '../core/fix/editable.js';
import { sameKitBlocks } from '../core/fix/fix-blocks.js';
import { goneFindings } from '../core/fix/gone-findings.js';
import { exactHash } from '../core/hash.js';
import { pathSafetyProblem } from '../core/path-safety.js';
import { quoted } from '../core/text.js';
import { unifiedDiff } from '../core/unified-diff.js';
import { applyWrites } from './apply.js';
import { reasonOf } from './apply-transaction.js';
import { assertRealStateFolders, backupsFolder, readBackupBlob } from './backup.js';
import type { CliContext, Session } from './context.js';
import { modeFor } from './doctor.js';
import { type FixAudit, fixAudit } from './fix-audit.js';
import { refuseGlobalAnswers } from './fix-propose.js';
import { type FixRecord, forgetRun, lastRun, runTime } from './fix-record.js';
import {
  canAskPerson,
  type ChangeSize,
  LONE_CR,
  refuseToAsk,
  sayApplied,
  sayCauses,
  sayChange,
  scrollHint,
  sizeText,
} from './fix-review.js';
import { type Reporter, reporterFor } from './init-report.js';
import { confinedPath, lstatOrUndefined, STRICT_UTF8 } from './project-files.js';
import { projectRoot } from './project-root.js';
import { uninterrupted } from './uninterrupted.js';

const COMMAND = 'fix --undo';

/** A file to put back: its text now and the one before the run. */
interface Restored {
  readonly file: string;
  readonly now: string;
  readonly before: string;
}

/** A file of the run, or why it is left alone, worded to follow "it". */
type UndoFile = Restored | { readonly file: string; readonly problem: string };

/** The run to take back, in the project as it is now. */
interface UndoRun {
  readonly context: CliContext;
  readonly rootReal: string;
  readonly report: Reporter;
  readonly record: FixRecord;
}

function strictText(bytes: Uint8Array): string | undefined {
  try {
    return STRICT_UTF8.decode(bytes);
  } catch {
    return undefined;
  }
}

function sameLineEnds(one: string, other: string): boolean {
  const ends = one.match(/\r?\n/g) ?? [];
  const others = other.match(/\r?\n/g) ?? [];
  return new Set([...ends, ...others]).size <= 1 || ends.join('') === others.join('');
}

// The diff would not show such a change, or fix would not make it, so the record is hardly that of a run.
function changeProblem({ file, now, before }: Restored, brand: Brand): string | undefined {
  if (LONE_CR.test(now) || LONE_CR.test(before)) return 'has or had a line end (CR) that a diff cannot show';
  if (!sameLineEnds(now, before)) return 'had other line ends, which a diff does not show';
  if (unifiedDiff(file, now, before) === '') return 'had no other text that a diff can show';
  return sameKitBlocks(file, [now, before], brand)
    ? undefined
    : "had other text between the kit's markers, which only the kit changes";
}

function undoFile(audit: FixAudit, file: string, after: string, blob: () => Uint8Array): UndoFile {
  const { view, brand } = audit.project;
  const now = pathSafetyProblem(file) === undefined ? memoryText(view, file) : undefined;
  if (typeof now !== 'string' || exactHash(now) !== after) {
    return { file, problem: 'is no longer as that run left it' };
  }
  const before = strictText(blob());
  if (before === undefined) return { file, problem: 'had bytes that are not UTF-8 text' };
  const problem = changeProblem({ file, now, before }, brand);
  return problem === undefined ? { file, now, before } : { file, problem };
}

function putBack(audit: FixAudit, files: readonly UndoFile[]): FixAudit {
  return files.reduce((base, one) => ('before' in one ? base.withText(one.file, one.before) : base), audit);
}

/** The files of the run, each blob checked against its name; a backup that is gone or damaged throws ApplyError. */
function undoFiles({ context, rootReal, record }: UndoRun, audit: FixAudit): UndoFile[] {
  const backup = `${backupsFolder(context.brand)}/${record.run}`;
  const files = Object.entries(record.files).map(([file, { before, after }]) =>
    undoFile(audit, file, after, () => readBackupBlob(rootReal, backup, before)),
  );
  // Judged on the project as it was before the run, which may have taken out the import that lets a file be edited.
  const { project } = putBack(audit, files);
  return files.map((one) => {
    const found = 'before' in one ? editable(project, one.file) : one;
    return 'problem' in found ? { file: one.file, problem: found.problem } : one;
  });
}

function sayFile(report: Reporter, one: UndoFile): ChangeSize {
  report.say(report.paint('bold', quoted(one.file)));
  let size: ChangeSize = { added: 0, removed: 0 };
  if ('problem' in one) report.say(`${report.paint('yellow', 'Left alone:')} it ${one.problem}.`);
  else size = sayChange(report, one.file, one.now, one.before);
  report.say();
  return size;
}

/** Shows every file of the run, and then in a short list, right above the question, those that go back. */
function sayUndo({ report, record }: UndoRun, audit: FixAudit, files: readonly UndoFile[]): ChangeSize {
  const shown = files.map((one) => ({ one, size: sayFile(report, one) }));
  const back = shown.filter(({ one }) => 'before' in one);
  if (back.length > 0) {
    sayCauses(report, goneFindings(putBack(audit, files).findings, audit.findings));
    report.say(`Back to how it was before the fix of ${runTime(record.run)}:`);
    for (const { one, size } of back) report.say(`  ${quoted(one.file)} (${sizeText(size)})`);
  }
  return shown.reduce(
    (sum, { size }) => ({ added: sum.added + size.added, removed: sum.removed + size.removed }),
    { added: 0, removed: 0 },
  );
}

function writeBack({ context, rootReal, report }: UndoRun, restored: readonly Restored[]): void {
  const { brand } = context;
  const writes = new Map(restored.map(({ file, before }) => [file, before]));
  const expected = new Map(restored.map(({ file, now }) => [file, exactHash(now)]));
  const result = uninterrupted(() => {
    const applied = applyWrites(rootReal, writes, expected, brand);
    try {
      forgetRun(rootReal, brand);
    } catch (error) {
      report.warn(reasonOf(error));
    }
    return applied;
  });
  sayApplied(report, writes.keys(), result);
}

/** Asks once and puts the files back; gives false where the person says anything but yes. */
async function tookBack(run: UndoRun, restored: readonly Restored[], size: ChangeSize): Promise<boolean> {
  const { context, report, record } = run;
  if (!canAskPerson(context)) refuseToAsk(context, COMMAND);
  const count = restored.length === 1 ? '1 file' : `${String(restored.length)} files`;
  const question = `Take back the fix of ${runTime(record.run)} in ${count}?${scrollHint(size)}`;
  if ((await context.prompter.confirm(question, false)) !== true) {
    report.say('Nothing was changed.');
    return false;
  }
  writeBack(run, restored);
  return true;
}

// An apply keeps only the last few backups, so the one of the run may be gone by now.
function sayBackupStays({ context, rootReal, report, record }: UndoRun): void {
  const backup = `${backupsFolder(context.brand)}/${record.run}`;
  if (lstatOrUndefined(confinedPath(rootReal, backup, 'the kit backup folder')) === undefined) return;
  report.say(`The backup of that run stays in ${backup}, for the files left alone.`);
}

/**
 * `fix --undo` (ADR-0019): shows a person what the last run of `fix` changed, asks once, and puts back each file that
 * is still as that run left it, after a backup of its own. Exits 0 when done or when there is no run, 2 when it left a
 * file alone, and 1 on a no or where nobody can be asked.
 */
export async function runFixUndo(session: Session): Promise<number> {
  refuseGlobalAnswers(session, COMMAND);
  const { context } = session;
  const [, rootReal] = projectRoot(context, session.flags().cwd, COMMAND);
  assertRealStateFolders(rootReal, context.brand);
  const report = reporterFor(context.output, false);
  const record = lastRun(rootReal, context.brand);
  if (record === undefined) {
    report.say('There is no run of fix to take back.');
    return 0;
  }
  const run: UndoRun = { context, rootReal, report, record };
  const audit = fixAudit(session, rootReal, modeFor(session, rootReal, COMMAND));
  const files = undoFiles(run, audit);
  const size = sayUndo(run, audit, files);
  const restored = files.filter((one) => 'before' in one);
  if (restored.length === 0) report.say('Nothing can be taken back, so nothing was changed.');
  else if (!(await tookBack(run, restored, size))) return 1;
  if (restored.length === files.length) return 0;
  sayBackupStays(run);
  return 2;
}
