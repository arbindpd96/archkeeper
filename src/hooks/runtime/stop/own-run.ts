import { noteRuns, readLedger } from '../proof/ledger.js';
import { checkId } from '../proof/reader.js';
import { workChange } from '../proof/work-change.js';
import { isWorkFile } from '../work-files.js';

/** Whether Claude ran this very command alone, and it passed after the last save of a work file. */
export function hasPassed(projectDir: string, command: readonly string[]): boolean {
  const ledger = readLedger(projectDir);
  if (typeof ledger === 'string') return false;
  const id = checkId(command);
  const now = Date.now();
  const last = ledger.runs.filter(({ at }) => at <= now).findLast((run) => run.id === id);
  if (last?.ok !== true || !last.alone) return false;
  const savedAt = workChange(projectDir, isWorkFile)?.savedAt ?? Infinity;
  return last.at > savedAt;
}

/**
 * Adds the stop check's own run to the list, so that a pass counts as proof; the problem when it could not.
 * Its id is not that of Claude's run: the stop check knows its own runs by the files' contents, not by their times.
 */
export function noteOwnRun(
  projectDir: string,
  { session, command, ok }: { session: string; command: readonly string[]; ok: boolean },
): string | undefined {
  const id = checkId(['stop-check', ...command]);
  const saved = noteRuns(projectDir, [{ at: Date.now(), session, kind: 'test', id, alone: true, ok }]);
  return saved.written ? undefined : `stop-check: ${saved.problem}`;
}
