import type { Brand } from '../core/brand.js';
import { memoryText } from '../core/doctor/memory-file.js';
import { editable } from '../core/fix-plan.js';
import { exactHash } from '../core/hash.js';
import { pathSafetyProblem } from '../core/path-safety.js';
import { quoted } from '../core/text.js';
import { applyWrites } from './apply.js';
import { assertRealStateFolders, backupsFolder, readBackupBlob } from './backup.js';
import type { Session } from './context.js';
import { modeFor } from './doctor.js';
import { type FixAudit, fixAudit } from './fix-audit.js';
import { refuseGlobalAnswers } from './fix-propose.js';
import { type FixRecord, forgetRun, lastRun } from './fix-record.js';
import { canAskPerson, LONE_CR, refuseToAsk, sayApplied, sayChange } from './fix-review.js';
import { type Reporter, reporterFor } from './init-report.js';
import { projectRoot } from './project-root.js';

const COMMAND = 'fix --undo';

/** A file of the run: its text now and the one to put back, or why it is left alone. */
type UndoFile = { readonly file: string } & (
  { readonly now: string; readonly before: string } | { readonly problem: string }
);

function undoFile(audit: FixAudit, file: string, after: string, blobText: () => string): UndoFile {
  const now = pathSafetyProblem(file) === undefined ? memoryText(audit.project.view, file) : undefined;
  if (typeof now !== 'string' || exactHash(now) !== after) {
    return { file, problem: 'is no longer as that run left it' };
  }
  const before = blobText();
  return LONE_CR.test(before)
    ? { file, problem: 'had a line end (CR) that a diff cannot show' }
    : { file, now, before };
}

/** The files of the run, each blob checked against its name; a backup that is gone or damaged throws ApplyError. */
function undoFiles(rootReal: string, brand: Brand, record: FixRecord, audit: FixAudit): UndoFile[] {
  const backup = `${backupsFolder(brand)}/${record.run}`;
  const files = Object.entries(record.files).map(([file, { before, after }]) =>
    undoFile(audit, file, after, () => readBackupBlob(rootReal, backup, before).toString()),
  );
  // Judged on the project as it was before the run, which may have taken out the import that lets a file be edited.
  const { project } = files.reduce(
    (base, one) => ('before' in one ? base.withText(one.file, one.before) : base),
    audit,
  );
  return files.map((one) => {
    const found = 'before' in one ? editable(project, one.file) : one;
    return 'problem' in found ? { file: one.file, problem: found.problem } : one;
  });
}

function sayFile(report: Reporter, one: UndoFile): void {
  report.say(report.paint('bold', quoted(one.file)));
  if ('problem' in one) report.say(`${report.paint('yellow', 'Left alone:')} it ${one.problem}.`);
  else sayChange(report, one.file, one.now, one.before);
  report.say();
}

/**
 * `fix --undo` (ADR-0019): shows a person what the last run of `fix` changed, asks once, and puts back each file that
 * is still as that run left it, after a backup of its own. Exits 0 when done or when there is no run, 2 when it left a
 * file alone, and 1 on a no or where nobody can be asked.
 */
export async function runFixUndo(session: Session): Promise<number> {
  refuseGlobalAnswers(session, COMMAND);
  const { context } = session;
  const { brand } = context;
  const [, rootReal] = projectRoot(context, session.flags().cwd, COMMAND);
  assertRealStateFolders(rootReal, brand);
  const report = reporterFor(context.output, false);
  const record = lastRun(rootReal, brand);
  if (record === undefined) {
    report.say('There is no run of fix to take back.');
    return 0;
  }
  const audit = fixAudit(session, rootReal, modeFor(session, rootReal, COMMAND));
  const files = undoFiles(rootReal, brand, record, audit);
  for (const one of files) sayFile(report, one);
  const restored = files.filter((one) => 'before' in one);
  if (restored.length === 0) {
    report.say('Nothing can be taken back, so nothing was changed.');
    return 2;
  }
  if (!canAskPerson(context)) refuseToAsk(context, COMMAND);
  if ((await context.prompter.confirm('Put these files back as they were?', false)) !== true) {
    report.say('Nothing was changed.');
    return 1;
  }
  const writes = new Map(restored.map(({ file, before }) => [file, before]));
  const expected = new Map(restored.map(({ file, now }) => [file, exactHash(now)]));
  sayApplied(report, writes.keys(), applyWrites(rootReal, writes, expected, brand));
  forgetRun(rootReal, brand);
  return restored.length === files.length ? 0 : 2;
}
