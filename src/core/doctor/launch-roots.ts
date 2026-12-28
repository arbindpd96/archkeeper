import { splitFrontmatter } from '../memory-imports.js';
import { aboveRoots } from './above-roots.js';
import { isPrivatePath } from './import-target.js';
import { memoryText } from './memory-file.js';
import { MEMORY_FILES, type MemoryView } from './view.js';

/** Why doctor does not read a memory file or a folder of rules that is there. */
export type UncheckedReason = 'linked-out' | 'unreadable' | 'not-a-file' | 'private';

/** A memory file, or a folder of rules, that is there and that doctor does not read. */
export interface Unchecked {
  readonly file: string;
  readonly reason: UncheckedReason;
}

/** The memory files Claude Code starts from, each by its real path in the project, in load order (#42). */
export interface LaunchRoots {
  /** The project files the memory files above the project import: their first hop. */
  readonly fromAbove: readonly string[];
  /** The CLAUDE.md, `.claude/CLAUDE.md` and CLAUDE.local.md, whose imports surely load. */
  readonly certain: readonly string[];
  /** The rules, and an AGENTS.md Claude Code reads by itself, whose imports may load. */
  readonly uncertain: readonly string[];
  /** The rules without `paths:` and that AGENTS.md, which themselves load at launch. */
  readonly atLaunch: ReadonlySet<string>;
  readonly unchecked: readonly Unchecked[];
  /** Whether a memory file above the project could load more than doctor sees. */
  readonly unseenAbove: boolean;
}

/** Files to read, by real path, and the places doctor does not read. */
interface Places {
  readonly paths: readonly string[];
  readonly unchecked: readonly Unchecked[];
}

const AGENTS_FILES = ['AGENTS.md', '.claude/AGENTS.md'] as const;
const RULES = '.claude/rules';
const PATHS_KEY = /^paths[ \t]*:/m;
// An alias with no anchor, as in `paths: **/*.py`, is invalid YAML, with which a rule loads in every session.
const BARE_ALIAS = /^(?:paths[ \t]*:|[ \t]*-)[ \t]*\*/m;
const PATHLESS = { outside: 'linked-out', unreadable: 'unreadable', missing: undefined } as const;

function uncheckedAt(view: MemoryView, file: string): UncheckedReason | undefined {
  const real = view.real(file);
  if (!('path' in real)) return PATHLESS[real.kind];
  if (isPrivatePath(file) || isPrivatePath(real.path)) return 'private';
  return real.kind === 'file' ? undefined : 'not-a-file';
}

function placesOf(view: MemoryView, files: readonly string[]): Places {
  const paths = new Set<string>();
  const unchecked: Unchecked[] = [];
  for (const file of files) {
    const reason = uncheckedAt(view, file);
    const real = view.real(file);
    if (reason !== undefined) unchecked.push({ file, reason });
    else if (real.kind === 'file') paths.add(real.path);
  }
  return { paths: [...paths], unchecked };
}

// A folder, or a link out of the project with no extension, which may be one.
function mayHoldRules(view: MemoryView, path: string): boolean {
  const { kind } = view.real(path);
  return kind === 'folder' || (kind === 'outside' && !path.slice(path.lastIndexOf('/')).includes('.'));
}

// Every rule in `.claude/rules` at any depth, each folder once however many links lead to it.
function rulePlaces(view: MemoryView): Places {
  const entered = new Set<string>();
  const files: string[] = [];
  const unchecked: Unchecked[] = [];
  const visit = (folder: string): void => {
    const listing = view.listing(folder);
    if (listing.kind === 'outside') unchecked.push({ file: folder, reason: 'linked-out' });
    if (listing.kind === 'refused') unchecked.push({ file: folder, reason: 'unreadable' });
    const real = view.real(folder);
    if (listing.kind !== 'listed' || real.kind !== 'folder' || entered.has(real.path)) return;
    entered.add(real.path);
    for (const name of listing.names) {
      if (mayHoldRules(view, `${folder}/${name}`)) visit(`${folder}/${name}`);
      else if (name.endsWith('.md')) files.push(`${folder}/${name}`);
    }
  };
  visit(RULES);
  const places = placesOf(view, files);
  return { paths: places.paths, unchecked: [...unchecked, ...places.unchecked] };
}

/** Whether a rule's frontmatter scopes it to some paths, so that it does not load at launch. */
function isScoped(text: string): boolean {
  const { frontmatter = '' } = splitFrontmatter(text);
  return PATHS_KEY.test(frontmatter) && (frontmatter.includes('&') || !BARE_ALIAS.test(frontmatter));
}

/** Finds the {@link LaunchRoots} of a project, and what the memory files above it load there. */
export function launchRoots(view: MemoryView): LaunchRoots {
  const above = aboveRoots(view.above());
  const own = placesOf(view, MEMORY_FILES);
  const present = above.present || own.paths.length > 0 || own.unchecked.length > 0;
  const agents = placesOf(view, present ? [] : AGENTS_FILES);
  const rules = rulePlaces(view);
  const always = rules.paths.filter((path) => {
    const text = memoryText(view, path);
    return typeof text === 'string' && !isScoped(text);
  });
  return {
    fromAbove: above.imported,
    certain: [...new Set([...above.linked, ...own.paths])],
    uncertain: [...rules.paths, ...agents.paths],
    atLaunch: new Set([...always, ...agents.paths]),
    unchecked: [...own.unchecked, ...rules.unchecked, ...agents.unchecked],
    unseenAbove: above.unseen,
  };
}
