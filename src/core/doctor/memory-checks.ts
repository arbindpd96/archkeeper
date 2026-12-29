import { LEFT_OUT_FOLDERS } from '../left-out-folders.js';
import type { Lock } from '../lock.js';
import { compareText } from '../text.js';
import { agentsFindings } from './agents-checks.js';
import { type CheckContext, checkContext, type Draft, lastName, LOCAL_MEMORY } from './check-context.js';
import { commandFindings } from './command-checks.js';
import { conflictFindings } from './conflict-checks.js';
import { fileFindings } from './file-checks.js';
import type { DoctorFinding } from './finding.js';
import { hopFindings } from './hop-checks.js';
import { type ImportCheck, importFindings } from './import-checks.js';
import { withKitFix } from './kit-fix.js';
import { pathFindings } from './path-checks.js';
import { placementFindings } from './placement-checks.js';
import { sizeFindings } from './size-checks.js';
import type { IgnoreAnswer, MemoryView } from './view.js';

/** Why a file that is missing here may exist on another machine, or undefined when it surely belongs in the project. */
function missingElsewhere(path: string, answer: IgnoreAnswer): string | undefined {
  if (answer.ignored.has(path)) return 'git ignores that path, so the file may exist on other machines.';
  if (isBuilt(path)) {
    return 'that folder holds dependencies or build output, so the file may exist once they are there.';
  }
  if (answer.inSubmodule.has(path)) return 'that path is in a submodule, which may not be checked out here.';
  return answer.unanswered.has(path)
    ? 'git could not say whether it ignores that path, so the file may exist on other machines.'
    : undefined;
}

// Settings that leave out memory files may leave out the very file a finding is about, so none is surely a defect.
function capped(draft: Draft, excluding: boolean): Draft {
  return excluding && draft.severity === 'error' ? { ...draft, severity: 'warn' } : draft;
}

// The last name is a file's, such as the script `tools/build`, but a link to nothing at the root may be `dist`.
function isBuilt(path: string): boolean {
  const names = path.split('/');
  return names.some((name, index) => (index === 0 || index < names.length - 1) && LEFT_OUT_FOLDERS.has(name));
}

function settled({ missing, elsewhere, ...draft }: Draft, answer: IgnoreAnswer): DoctorFinding[] {
  const local = answer.ignored.has(draft.file) || lastName(draft.file) === LOCAL_MEMORY;
  if (missing === undefined) return [{ ...draft, local }];
  if (elsewhere === 'drop' && (answer.ignored.has(missing) || isBuilt(missing))) return [];
  const why = missingElsewhere(missing, answer);
  return [why === undefined ? { ...draft, local } : { ...draft, severity: 'info', why, local }];
}

// Without git's answer a finding in a file that only this machine has would pass for a shared one without a word.
function unanswered(files: readonly string[], answer: IgnoreAnswer): DoctorFinding[] {
  if (!files.some((file) => answer.unanswered.has(file))) return [];
  return [
    {
      id: 'MEM-19',
      severity: 'info',
      file: null,
      line: null,
      problem:
        'git could not say which memory files it ignores, so doctor cannot tell which findings are local.',
      why: 'a finding in an ignored file concerns only this machine.',
      fix: 'run git status in the project to see why git gives no answer.',
      local: false,
    },
  ];
}

function inOrder(left: DoctorFinding, right: DoctorFinding): number {
  return (
    compareText(left.file ?? '', right.file ?? '') ||
    (left.line ?? 0) - (right.line ?? 0) ||
    compareText(left.id, right.id)
  );
}

/** What changes the drafts of the memory-file checks: the lock of an install, or what the audit says of an import. */
export interface DraftChoices {
  readonly lock?: Lock | undefined;
  readonly auditImport?: ImportCheck;
}

/** What MEM-01 to MEM-19 find in a project's memory files, before git is asked about their paths. */
export function memoryDrafts(context: CheckContext, { lock, auditImport }: DraftChoices): Draft[] {
  const commands = commandFindings(context);
  const checked = commands.map(
    ({ file, line, problem }) => `${file} ${String(line)} ${problem.split(' ', 1)[0] ?? ''}`,
  );
  return [
    ...fileFindings(context),
    ...importFindings(context, auditImport),
    ...placementFindings(context),
    ...hopFindings(context),
    ...agentsFindings(context, lock),
    ...sizeFindings(context),
    ...pathFindings(context, new Set(checked)),
    ...commands,
    ...conflictFindings(context),
  ];
}

/** The findings of each draft with one for each group, counted only now that git has said which of them stand. */
function gathered(drafts: readonly Draft[], answer: IgnoreAnswer): DoctorFinding[] {
  const counts = new Map<string, number>();
  const kept = drafts.flatMap(({ group, ...draft }) =>
    settled(draft, answer).flatMap((finding) => {
      const count = group === undefined ? 0 : (counts.get(group.key) ?? 0);
      if (group !== undefined) counts.set(group.key, count + 1);
      return count === 0 ? [{ finding, group }] : [];
    }),
  );
  return kept.map(({ finding, group }) => {
    const more = group === undefined ? 0 : (counts.get(group.key) ?? 1) - 1;
    if (group === undefined || more === 0) return finding;
    return {
      ...finding,
      problem: `${finding.problem} The same goes for ${String(more)} more of the ${group.others}.`,
    };
  });
}

/** The findings that drafts come to once git is asked about their paths, by file, line and check. */
export function settledFindings({ view, graph }: CheckContext, found: readonly Draft[]): DoctorFinding[] {
  if (found.length === 0) return [];
  const drafts = found.map((draft) => capped(draft, graph.excluding));
  const files = drafts.map(({ file }) => file);
  const missing = drafts.flatMap((draft) => (draft.missing === undefined ? [] : [draft.missing]));
  const answer = view.ignored([...new Set([...files, ...missing])]);
  return [...gathered(drafts, answer), ...unanswered(files, answer)].sort(inOrder);
}

/**
 * Checks the memory files Claude Code loads in a project and the files they import (#42): MEM-01 to MEM-18, and MEM-19
 * for what could not be checked. The findings come by file, line and check. The lock only chooses the fix for text the
 * kit wrote.
 */
export function memoryFindings(view: MemoryView, lock?: Lock): DoctorFinding[] {
  const context = checkContext(view);
  return settledFindings(
    context,
    memoryDrafts(context, { lock }).map((draft) => withKitFix(context, draft, lock)),
  );
}
