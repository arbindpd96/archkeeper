import { type Brand, slugNames } from '../brand.js';
import { type FindTarget, isPrivatePath } from '../doctor/import-target.js';
import { type FileProblem, memoryText } from '../doctor/memory-file.js';
import type { FolderView } from '../doctor/view.js';
import { pathSafetyProblem } from '../path-safety.js';
import { foldedPath } from '../paths.js';

/** What the checks of a draft need to know of the project. */
export interface FixProject {
  readonly view: FolderView;
  readonly find: FindTarget;
  /** Whether Claude Code may load a file, imports followed. */
  readonly loads: (file: string) => boolean;
  /** Whether a file is one the kit writes whole, even where the user edited it. */
  readonly kitOwns: (file: string) => boolean;
  readonly brand: Brand;
}

const MEMORY_NAME = /(?:^|\/)(?:AGENTS|CLAUDE(?:\.local)?)\.md$/;
const RULE_NAME = /(?:^|\/)\.claude\/rules\/.+\.md$/;
// A text file of another kind may be run or installed, as CMakeLists.txt and requirements.txt are.
const MARKDOWN_NAME = /\.md$/i;
const PACKAGE_FOLDER = /(?:^|\/)node_modules\//;
// Below .claude only rules and the memory files beside them hold nothing but text: a skill, an agent or a command
// can approve a tool.
const CLAUDE_TOOLS = /(?:^|\/)\.claude\/(?!rules\/)[^/]+\//;
// Where any tool may keep files that do more than instruct: dot-folders, and the folders of a Claude Code plugin.
const TOOL_FOLDER = /(?:^|\/)(?:\.[^/]*|skills|agents|commands|hooks|output-styles)\//;
const SKILL_FILE = /(?:^|\/)skill\.md$/;

function isMemoryText(file: string, loads: FixProject['loads']): boolean {
  const folded = foldedPath(file);
  if (CLAUDE_TOOLS.test(folded)) return false;
  if (MEMORY_NAME.test(file) || RULE_NAME.test(file)) return true;
  return MARKDOWN_NAME.test(file) && !TOOL_FOLDER.test(folded) && !SKILL_FILE.test(folded) && loads(file);
}

function kitProblem(file: string, { kitOwns, brand }: FixProject): string | undefined {
  const names = [brand, ...brand.legacySlugs.map(slugNames)];
  // At any depth, since a package of a workspace may have the kit too.
  const isBelow = (folder: string): boolean => `/${foldedPath(file)}`.includes(`/${foldedPath(folder)}/`);
  if (names.some(({ stateDir }) => isBelow(stateDir))) return "is in the kit's own state folder";
  if (kitOwns(file) || names.some(({ rulesDir }) => isBelow(rulesDir))) {
    return 'is written by the kit, whose update command repairs it';
  }
  return undefined;
}

function nameProblem(file: string, project: FixProject): string | undefined {
  const unsafe = pathSafetyProblem(file) ?? kitProblem(file, project);
  if (unsafe !== undefined) return unsafe;
  if (isPrivatePath(file)) return 'has a name that may hold secrets or personal settings';
  if (PACKAGE_FOLDER.test(foldedPath(file))) return 'is in node_modules, so it belongs to a package';
  return isMemoryText(file, project.loads)
    ? undefined
    : 'is not a memory file, a rule, or a Markdown file that one of them imports';
}

const TEXT_PROBLEMS: Readonly<Record<FileProblem, string>> = {
  oversized: 'is over 4 MiB',
  utf16: 'is not UTF-8 text',
  'not-utf8': 'is not UTF-8 text',
  unreadable: 'cannot be read',
};

/** The text of a file a fix may change, or why it may not, worded to follow the file's name. */
export type EditableFile = { readonly text: string } | { readonly problem: string };

/**
 * Whether a fix may change a file at all (ADR-0019): only a memory file, a rule or a Markdown file one of them imports,
 * at its real path, readable as UTF-8 and neither the kit's own nor a package's.
 */
export function editable(project: FixProject, file: string): EditableFile {
  const problem = nameProblem(file, project);
  if (problem !== undefined) return { problem };
  const real = project.view.real(file);
  if (real.kind === 'missing') return { problem: 'is not there' };
  if (!('path' in real) || real.path !== file) return { problem: 'is or runs through a link' };
  if (real.kind !== 'file') return { problem: 'is not a file' };
  const text = memoryText(project.view, file);
  return typeof text === 'string' ? { text } : { problem: TEXT_PROBLEMS[text.problem] };
}
