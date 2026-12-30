import type { Brand } from '../core/brand.js';
import type { DoctorFinding } from '../core/doctor/finding.js';
import type { MemoryView } from '../core/doctor/view.js';
import { GITIGNORE_FILE } from '../core/manifest-schema.js';
import { type MarkerEdge, markerStyle, parseMarker } from '../core/markers.js';
import type { PlanOp } from '../core/plan-types.js';
import { repositoryRoot } from '../hooks/runtime/git.js';
import type { CliContext } from './context.js';
import { lookupIn } from './doctor-lookup.js';
import { isOuterGit } from './doctor-repository.js';
import { textAfter } from './init-agents.js';
import type { InitRun, Planned } from './init-run.js';

/** The folders where Claude Code lets a user's agents keep notes in a project; the kit never writes there (ADR-0021). */
const SHAREABLE = '.claude/agent-memory';
const FOLDERS = [SHAREABLE, '.claude/agent-memory-local'];
/** The module whose `.gitignore` block names the folders. */
const BASE = 'base';

/** What a `.gitignore` says of one folder of notes. */
interface Sharing {
  readonly kitIgnores: boolean;
  /** The team's line to share the folder. Git goes by the last line that matches, so above the kit's block it is void. */
  readonly line: 'counts' | 'void' | 'none';
}

function sharingIn(text: string | undefined, folder: string, brand: Brand): Sharing {
  const lines = (text ?? '').split(/\r?\n/).map((line) => line.trim());
  const edgeAt = (edge: MarkerEdge): number =>
    lines.findIndex((line) => {
      const marker = parseMarker(line, markerStyle(GITIGNORE_FILE), brand);
      return marker?.id === BASE && marker.edge === edge;
    });
  const end = edgeAt('end');
  const kitIgnores = lines.slice(edgeAt('begin') + 1, Math.max(end, 0)).includes(`${folder}/`);
  const forms = [`!${folder}`, `!/${folder}`].flatMap((line) => [line, `${line}/`]);
  const at = lines.findLastIndex((line) => forms.includes(line));
  if (at === -1) return { kitIgnores, line: 'none' };
  return { kitIgnores, line: kitIgnores && at < end ? 'void' : 'counts' };
}

/** How to take a folder out of git and keep it on this computer, with what that does to everyone else. */
export function untrackAdvice(folder: string): string {
  return `run git rm -r --cached ${folder} and commit; a teammate who pulls that loses their copy, so tell them to save it first`;
}

function holdsNotes(view: Pick<MemoryView, 'listing'>, folder: string): boolean {
  const listing = view.listing(folder);
  return listing.kind === 'listed' && listing.names.length > 0;
}

type Words = Pick<DoctorFinding, 'problem' | 'why' | 'fix'>;

function voidLineWords(folder: string): Words {
  return {
    problem: `!${folder}/ in .gitignore does nothing above the kit's block, which ignores this folder.`,
    why: 'git goes by the last line that matches, so new notes of your agents never reach your team.',
    fix: `move !${folder}/ below the kit's block; above it, git ignores the notes.`,
  };
}

function sharedWords(folder: string, tracked: boolean): Words {
  const ignore = tracked ? untrackAdvice(folder) : `add ${folder}/ to .gitignore`;
  const share = `; or, to share them, review them like instructions and add !${folder}/ below the kit's block in .gitignore`;
  return {
    problem: tracked
      ? 'git tracks notes that your agents wrote in this folder, and may ignore new ones.'
      : 'git does not ignore the notes that your agents wrote in this folder.',
    why: "once shared, they go into the prompts of every teammate's agents, and nobody may have reviewed them.",
    fix: `${ignore}${folder === SHAREABLE ? share : ''}.`,
  };
}

/**
 * INS-18 (ADR-0021): notes of the user's agents that git shares, or would with the next `git add`, and a line to share
 * them that does nothing where it stands. It looks only at whether there are any, at `.gitignore` and at what git says,
 * and never opens one. A team that shares them on purpose gets none.
 */
export function agentNoteFindings(
  context: Pick<CliContext, 'trackedFolders' | 'brand'>,
  view: MemoryView,
  rootReal: string,
): DoctorFinding[] {
  const lineFor = (folder: string): Sharing['line'] =>
    sharingIn(view.read(GITIGNORE_FILE), folder, context.brand).line;
  const folders = FOLDERS.filter((folder) => holdsNotes(view, folder) && lineFor(folder) !== 'counts');
  if (folders.length === 0 || repositoryRoot(rootReal) === undefined) return [];
  const tracked = isOuterGit(rootReal) ? [] : (context.trackedFolders(rootReal, folders) ?? []);
  const { ignored, unanswered } = view.ignored(folders);
  const wordsFor = (folder: string): Words | undefined => {
    // The local folder is meant for one computer, so nobody is told how to share it.
    if (folder === SHAREABLE && lineFor(folder) === 'void') return voidLineWords(folder);
    const isTracked = tracked.includes(folder);
    const isKeptOut = ignored.has(folder) || unanswered.has(folder);
    return isTracked || !isKeptOut ? sharedWords(folder, isTracked) : undefined;
  };
  return folders.flatMap((folder) => {
    const words = wordsFor(folder);
    if (words === undefined) return [];
    return [{ id: 'INS-18', severity: 'info', file: folder, line: null, local: false, ...words }];
  });
}

/**
 * What init and update tell a team that shares its agents' notes, when the kit's block as the run leaves it has git
 * ignore new ones: their line to share them stands above the block, or there is none and git tracks some (ADR-0021).
 */
export function agentNoteWarnings(
  run: Pick<InitRun, 'rootReal' | 'brand' | 'session'>,
  planned: Pick<Planned, 'plan'>,
): string[] {
  const { rootReal, brand, session } = run;
  const { kitIgnores, line } = sharingIn(textAfter(run, planned, GITIGNORE_FILE), SHAREABLE, brand);
  if (!kitIgnores || line === 'counts') return [];
  if (line === 'void') {
    return [
      `!${SHAREABLE}/ stands above the kit's .gitignore block, so git ignores new notes of your agents there. To share them, move that line below the block.`,
    ];
  }
  if (!holdsNotes(lookupIn(rootReal), SHAREABLE)) return [];
  if (session.context.trackedFolders(rootReal, [SHAREABLE])?.includes(SHAREABLE) !== true) return [];
  return [
    `git tracks notes of your agents in ${SHAREABLE}/, and the kit's .gitignore block now ignores new ones there. To keep sharing them, add !${SHAREABLE}/ below the block.`,
  ];
}

/** What uninstall says of the notes of the user's agents, which it leaves, or undefined where there are none. */
export function agentNotesLine(rootReal: string, ops: readonly PlanOp[]): string | undefined {
  const lookup = lookupIn(rootReal);
  const there = FOLDERS.filter((folder) => holdsNotes(lookup, folder));
  if (there.length === 0) return undefined;
  const shown = ops.some((op) => op.kind === 'delete' && op.path === GITIGNORE_FILE)
    ? ", and git status may show them once the kit's .gitignore lines are gone"
    : '';
  return `The notes of your own agents in ${there.map((folder) => `${folder}/`).join(' and ')} stay: they are yours${shown}.`;
}
