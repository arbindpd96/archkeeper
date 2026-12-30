import path from 'node:path';
import type { DoctorFinding } from '../core/doctor/finding.js';
import type { MemoryView } from '../core/doctor/view.js';
import { GITIGNORE_FILE } from '../core/manifest-schema.js';
import type { PlanOp } from '../core/plan-types.js';
import { repositoryRoot } from '../hooks/runtime/git.js';
import type { CliContext } from './context.js';
import { isOuterGit } from './doctor-repository.js';
import { lstatOrUndefined } from './project-files.js';

/** The folders where Claude Code lets a user's agents keep notes in a project; the kit never writes there (ADR-0021). */
const SHAREABLE = '.claude/agent-memory';
const FOLDERS = [SHAREABLE, '.claude/agent-memory-local'];

// The line a team adds below the kit's block to share the notes on purpose.
function sharesOnPurpose(view: MemoryView, folder: string): boolean {
  const lines = (view.read(GITIGNORE_FILE) ?? '').split(/\r?\n/).map((line) => line.trim());
  return [`!${folder}`, `!/${folder}`].some((line) => lines.includes(line) || lines.includes(`${line}/`));
}

function holdsNotes(view: MemoryView, folder: string): boolean {
  const listing = view.listing(folder);
  return listing.kind === 'listed' && listing.names.length > 0;
}

function finding(folder: string, tracked: boolean): DoctorFinding {
  const ignore = tracked ? `run git rm -r --cached ${folder} and commit` : `add ${folder}/ to .gitignore`;
  const share = `; or, to share them, review them like instructions and add !${folder}/ below the kit's block in .gitignore`;
  return {
    id: 'INS-18',
    severity: 'info',
    file: folder,
    line: null,
    local: false,
    problem: tracked
      ? 'git tracks notes that your agents wrote in this folder.'
      : 'git does not ignore the notes that your agents wrote in this folder.',
    why: "once shared, they go into the prompts of every teammate's agents, and nobody may have reviewed them.",
    fix: `${ignore}${folder === SHAREABLE ? share : ''}.`,
  };
}

/**
 * INS-18 (ADR-0021): notes of the user's agents that git shares, or would with the next `git add`. It looks only at
 * whether there are any and at what git says, and never opens one. A team that shares them on purpose gets none.
 */
export function agentNoteFindings(
  context: Pick<CliContext, 'trackedFolders'>,
  view: MemoryView,
  rootReal: string,
): DoctorFinding[] {
  const folders = FOLDERS.filter((folder) => holdsNotes(view, folder) && !sharesOnPurpose(view, folder));
  if (folders.length === 0 || repositoryRoot(rootReal) === undefined) return [];
  const tracked = isOuterGit(rootReal) ? [] : (context.trackedFolders(rootReal, folders) ?? []);
  const { ignored, unanswered } = view.ignored(folders);
  return folders
    .filter((folder) => tracked.includes(folder) || (!ignored.has(folder) && !unanswered.has(folder)))
    .map((folder) => finding(folder, tracked.includes(folder)));
}

/** What uninstall says of the notes of the user's agents, which it leaves, or undefined where there are none. */
export function agentNotesLine(rootReal: string, ops: readonly PlanOp[]): string | undefined {
  const there = FOLDERS.filter(
    (folder) => lstatOrUndefined(path.join(rootReal, folder))?.isDirectory() === true,
  );
  if (there.length === 0) return undefined;
  const shown = ops.some((op) => op.kind === 'delete' && op.path === GITIGNORE_FILE)
    ? ", and git status may show them once the kit's .gitignore lines are gone"
    : '';
  return `The notes of your own agents in ${there.map((folder) => `${folder}/`).join(' and ')} stay: they are yours${shown}.`;
}
