import type { DoctorFinding } from '../core/doctor/finding.js';
import { UsageError } from '../core/errors.js';
import { editable, escapeHidden, type StoredDraft } from '../core/fix-plan.js';
import { exactHash } from '../core/hash.js';
import { escapeUnprintable, quoted } from '../core/text.js';
import { unifiedDiff } from '../core/unified-diff.js';
import type { ApplyResult } from './apply.js';
import type { CliContext } from './context.js';
import { findingLines, reportedFindings } from './doctor-report.js';
import { type FixAudit, type GoodDraft, judgedDraft } from './fix-audit.js';
import { diffLines, type Reporter, RESTART_STEP } from './init-report.js';

const LONG_BLANKS = /[\p{Zs}\t]{41,}/gu;
const BLANK_LINES = /^([+-])[\p{Zs}\t]*(?:\n\1[\p{Zs}\t]*){5,}$/gmu;
/** A line end that a diff reads as any other, so a person would not see it change. */
export const LONE_CR = /\r(?!\n)/;

/** What a person decides about one draft; quitting decides nothing about any. */
export type Answer = 'yes' | 'no' | 'quit';

// The mark Claude Code sets in the shells it starts.
function isAgentShell(): boolean {
  return (process.env.CLAUDECODE ?? '') !== '';
}

/**
 * Whether a person can be asked: not without a terminal, in CI or in a shell that an agent started. The agent's mark
 * only ever refuses; nothing in the environment stands for a yes (ADR-0019).
 */
export function canAskPerson({ interactive }: CliContext): boolean {
  return interactive && !isAgentShell();
}

/** Ends `command` where {@link canAskPerson} is false, and says where to run it instead. */
export function refuseToAsk({ brand }: CliContext, command: string): never {
  const isAgent = isAgentShell();
  throw new UsageError({
    file: command,
    location: '',
    problem: isAgent
      ? 'asks a person, and this shell belongs to a coding agent; nothing was changed'
      : 'asks a person, and there is no terminal to ask on; nothing was changed',
    hint: `run npx ${brand.npmName} ${command} in your own terminal`,
  });
}

/**
 * Judges a stored draft on the project as the yeses of this run left it. `bases` has the hash that each file they
 * change had before the first one; every other file must still hold the bytes its draft was made from.
 */
export function judgedNow(
  audit: FixAudit,
  draft: StoredDraft,
  bases: ReadonlyMap<string, string>,
): GoodDraft | { readonly problem: string } {
  const found = editable(audit.project, draft.file);
  if ('text' in found) {
    const base = bases.get(draft.file) ?? exactHash(found.text);
    if (base !== draft.baseHash) return { problem: 'the file changed after this was drafted' };
    if (LONE_CR.test(found.text)) return { problem: 'the file has a line end (CR) that a diff cannot show' };
  }
  return judgedDraft(audit, draft);
}

/** Shows long runs of blanks as a count, so that they cannot push a line out of sight. */
function countedBlanks(diff: string): string {
  return diff
    .replace(
      BLANK_LINES,
      (run: string, kind: string) => `${kind}[${String(run.split('\n').length)} blank lines]`,
    )
    .replace(LONG_BLANKS, (run) => `[${String(run.length)} blanks]`);
}

function changedLines(diff: string): string {
  const lines = diff.split('\n').slice(2);
  const count = (kind: string): string => String(lines.filter((line) => line.startsWith(kind)).length);
  return `+${count('+')} -${count('-')} lines`;
}

function sayFinding(say: Reporter['say'], finding: DoctorFinding): void {
  // Without doctor's own advice, the third line: the draft is the answer to it.
  for (const line of reportedFindings([finding]).flatMap(findingLines).slice(0, 2)) say(`  ${line}`);
}

/** Prints the size and the diff of a change, with hidden characters escaped and long runs of blanks counted. */
export function sayChange({ say, paint }: Reporter, file: string, text: string, after: string): void {
  const diff = unifiedDiff(file, text, after);
  say(changedLines(diff));
  const printable = countedBlanks(diff).split('\n').map(escapeHidden).join('\n');
  for (const line of diffLines(printable, paint)) say(line);
}

/** Prints what an apply changed, where the files as they were are, and the step after it. */
export function sayApplied(
  report: Reporter,
  files: Iterable<string>,
  { backup = '', warnings }: ApplyResult,
): void {
  report.say(`Changed: ${[...files].map(quoted).join(', ')}`);
  report.say(`The files as they were are in ${escapeUnprintable(backup)}.`);
  report.say(RESTART_STEP);
  for (const warning of warnings) report.warn(warning);
}

/** Prints what a person needs to decide: the finding, what else the change would cause, its size and its diff. */
export function sayDraft(report: Reporter, file: string, good: GoodDraft): void {
  const { say, paint } = report;
  sayFinding(say, good.answers);
  if (good.causes.length > 0) {
    say(paint('yellow', 'With this change, doctor would also report:'));
    for (const finding of good.causes) sayFinding(say, finding);
  }
  sayChange(report, file, good.text, good.after);
}

/** Asks about the draft just shown, with no preselected; Ctrl+C quits. */
export async function askAbout({ prompter }: CliContext, file: string): Promise<Answer> {
  const answer = await prompter.select<Answer>(
    `Write this change to ${quoted(file)}?`,
    [
      { value: 'yes', label: 'Yes', hint: 'written after the last question' },
      { value: 'no', label: 'No', hint: 'drops this draft' },
      { value: 'quit', label: 'Quit', hint: 'changes nothing and keeps every draft' },
    ],
    'no',
  );
  return answer ?? 'quit';
}
