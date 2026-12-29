import { folderOf } from '../import-blocks.js';
import { splitFrontmatter } from '../memory-imports.js';
import { foldedPath } from '../paths.js';
import { type AboveRoots, aboveRoots } from './above-roots.js';
import { danglingAt, isPrivatePath } from './import-target.js';
import type { TextOf } from './memory-file.js';
import { AGENTS_FILES, MEMORY_FILES, type MemoryView } from './view.js';

/** Why doctor does not read a memory file or a folder of rules that is there; `dangling` is a link to nothing. */
export type UncheckedReason = 'linked-out' | 'unreadable' | 'not-a-file' | 'private' | 'dangling';

/** A memory file, or a folder of rules, that is there and that doctor does not read. */
export interface Unchecked {
  readonly file: string;
  readonly reason: UncheckedReason;
}

/** The memory files Claude Code starts from, each by its real path in the project, in load order (#42). */
export interface LaunchRoots {
  /** The CLAUDE.md, `.claude/CLAUDE.md` and CLAUDE.local.md, whose imports surely load. */
  readonly certain: readonly string[];
  /** The rules, and an AGENTS.md Claude Code reads by itself, whose imports may load. */
  readonly uncertain: readonly string[];
  /** The rules without `paths:` and that AGENTS.md, which themselves load at launch. */
  readonly atLaunch: ReadonlySet<string>;
  readonly rules: RulePlaces;
  readonly unchecked: readonly Unchecked[];
  /** Files such as `claude.md`, which only a file system that ignores letter case opens as a memory file. */
  readonly misspelled: readonly string[];
  /** The AGENTS.md files that a memory file, here or above, keeps Claude Code from reading by itself. */
  readonly unusedAgents: Places;
  readonly above: AboveRoots;
}

/** Files to read, by real path, and the places doctor does not read. */
export interface Places {
  readonly paths: readonly string[];
  readonly unchecked: readonly Unchecked[];
}

/** What the folder of rules holds. */
export interface RulePlaces extends Places {
  /** The files in it that do not end in `.md`, by the path they are listed at. */
  readonly others: readonly string[];
}

/** The folder whose `.md` files, at any depth, Claude Code reads as rules. */
export const RULES = '.claude/rules';
const PATHS_KEY = /^paths[ \t]*:/m;
// An alias with no anchor, as in `paths: **/*.py`, is invalid YAML, with which a rule loads in every session.
const BARE_ALIAS = /^(?:paths[ \t]*:|[ \t]*-)[ \t]*\*/m;

function uncheckedAt(view: MemoryView, file: string): UncheckedReason | undefined {
  const real = view.real(file);
  if (real.kind === 'missing') return danglingAt(view, file) === undefined ? undefined : 'dangling';
  if (!('path' in real)) return real.kind === 'outside' ? 'linked-out' : 'unreadable';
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

// The names that a file system which ignores letter case opens as one of the memory files, which is not there itself.
function misspelledFiles(view: MemoryView): string[] {
  return [...MEMORY_FILES, ...AGENTS_FILES].flatMap((file) => {
    const folder = folderOf(file);
    const names = view.list(folder).map((name) => (folder === '' ? name : `${folder}/${name}`));
    return names.includes(file) ? [] : names.filter((name) => foldedPath(name) === foldedPath(file));
  });
}

// A folder, or a link out of the project with no extension, which may be one.
function mayHoldRules(view: MemoryView, path: string): boolean {
  const { kind } = view.real(path);
  return kind === 'folder' || (kind === 'outside' && !path.slice(path.lastIndexOf('/')).includes('.'));
}

// Every rule in `.claude/rules` at any depth, each folder once however many links lead to it.
function rulePlaces(view: MemoryView): RulePlaces {
  const entered = new Set<string>();
  const files: string[] = [];
  const others: string[] = [];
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
      else (name.endsWith('.md') ? files : others).push(`${folder}/${name}`);
    }
  };
  visit(RULES);
  const places = placesOf(view, files);
  return { paths: places.paths, unchecked: [...unchecked, ...places.unchecked], others };
}

/** Whether a rule's frontmatter scopes it to some paths, so that it does not load at launch. */
function isScoped(text: string): boolean {
  const { frontmatter = '' } = splitFrontmatter(text);
  return PATHS_KEY.test(frontmatter) && (frontmatter.includes('&') || !BARE_ALIAS.test(frontmatter));
}

/** Finds the {@link LaunchRoots} of a project, and what the memory files above it load there. */
export function launchRoots(view: MemoryView, textOf: TextOf): LaunchRoots {
  const above = aboveRoots(view.above());
  const own = placesOf(view, MEMORY_FILES);
  const present =
    above.present || own.paths.length > 0 || own.unchecked.some(({ reason }) => reason !== 'dangling');
  const none: Places = { paths: [], unchecked: [] };
  const found = placesOf(view, AGENTS_FILES);
  const [agents, unusedAgents] = present ? [none, found] : [found, none];
  const misspelled = misspelledFiles(view);
  const rules = rulePlaces(view);
  const always = rules.paths.filter((path) => {
    const text = textOf(path);
    return typeof text === 'string' && !isScoped(text);
  });
  return {
    certain: [...new Set([...above.linked, ...own.paths])],
    uncertain: [...rules.paths, ...agents.paths, ...placesOf(view, misspelled).paths],
    atLaunch: new Set([...always, ...agents.paths]),
    rules,
    misspelled,
    unusedAgents,
    unchecked: [...own.unchecked, ...rules.unchecked, ...agents.unchecked],
    above,
  };
}
