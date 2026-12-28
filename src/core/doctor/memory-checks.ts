import { LEFT_OUT_FOLDERS } from '../map-seed.js';
import { compareText } from '../text.js';
import { checkContext, type Draft, lastName } from './check-context.js';
import { fileFindings } from './file-checks.js';
import type { DoctorFinding } from './finding.js';
import { hopFindings } from './hop-checks.js';
import { importFindings } from './import-checks.js';
import { placementFindings } from './placement-checks.js';
import type { IgnoreAnswer, MemoryView } from './view.js';

const LOCAL_MEMORY = 'CLAUDE.local.md';

/** Why a file that is missing here may exist on another machine, or undefined when it surely belongs in the project. */
function missingElsewhere(path: string, answer: IgnoreAnswer): string | undefined {
  if (answer.ignored.has(path)) return 'git ignores that path, so the file may exist on other machines.';
  if (path.split('/').some((name) => LEFT_OUT_FOLDERS.has(name))) {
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

function settled({ missing, ...draft }: Draft, answer: IgnoreAnswer): DoctorFinding {
  const local = answer.ignored.has(draft.file) || lastName(draft.file) === LOCAL_MEMORY;
  const elsewhere = missing === undefined ? undefined : missingElsewhere(missing, answer);
  return elsewhere === undefined
    ? { ...draft, local }
    : { ...draft, severity: 'info', why: elsewhere, local };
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

/**
 * Checks the memory files Claude Code loads in a project and the files they import (#42): MEM-01 to MEM-08, the size
 * limit of MEM-11, and MEM-19 for what could not be checked. The findings come by file, line and check.
 */
export function memoryFindings(view: MemoryView): DoctorFinding[] {
  const context = checkContext(view);
  const drafts = [
    ...fileFindings(context),
    ...importFindings(context),
    ...placementFindings(context),
    ...hopFindings(context),
  ].map((draft) => capped(draft, context.graph.excluding));
  if (drafts.length === 0) return [];
  const files = drafts.map(({ file }) => file);
  const missing = drafts.flatMap((draft) => (draft.missing === undefined ? [] : [draft.missing]));
  const answer = view.ignored([...new Set([...files, ...missing])]);
  return [...drafts.map((draft) => settled(draft, answer)), ...unanswered(files, answer)].sort(inOrder);
}
