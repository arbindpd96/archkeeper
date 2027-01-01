import { resolvedImport } from '../imports.js';
import { locatedImports } from '../located-imports.js';
import { folderOf } from '../paths.js';
import { isPrivatePath } from './import-target.js';
import { memoryText } from './memory-file.js';
import { type FolderAbove, MEMORY_FILES } from './view.js';

/** What the memory files in the folders above the project load in it (#42). */
export interface AboveRoots {
  /** The project files they import, by project path, in load order. */
  readonly imported: readonly string[];
  /** The project files that they are themselves, through a link. */
  readonly linked: readonly string[];
  /** Whether there are any, which stops Claude Code reading the project's AGENTS.md by itself. */
  readonly present: boolean;
  /**
   * Whether one could load more than doctor sees: it was not read, it imports a file outside the project, or it is a
   * rule, which doctor never reads there.
   */
  readonly unseen: boolean;
  /** Whether a path that a project file imports names something in the repository outside the project. */
  readonly holds: (importer: string, path: string) => boolean;
}

/** One memory file above the project, with its path from the farthest folder. */
interface FileAbove {
  readonly folder: FolderAbove;
  readonly name: string;
  /** Undefined for a file doctor may not read. */
  readonly own: string | undefined;
}

type Loaded = Partial<AboveRoots>;

// Paths are taken from the farthest folder, so that an import that climbs out of a nearer one is still followed.
function filesAbove(folders: readonly FolderAbove[], project: string): FileAbove[] {
  return folders.flatMap((folder) => {
    const prefix = project.slice(0, Math.max(0, project.length - folder.project.length - 1));
    const names = MEMORY_FILES.filter((name) => !(folder.home && name === '.claude/CLAUDE.md'));
    return names.flatMap((name): FileAbove[] => {
      const real = folder.real(name);
      if (real.kind === 'missing') return [];
      const own = real.kind === 'file' ? resolvedImport(prefix, `./${real.path}`) : undefined;
      return [{ folder, name, own: own === undefined || isPrivatePath(own) ? undefined : own }];
    });
  });
}

function importsAbove(
  { folder, name, own = '' }: FileAbove,
  top: FolderAbove,
  inProject: (path: string) => string | undefined,
): Loaded {
  const text = memoryText(folder, name);
  const reading = typeof text === 'string' ? locatedImports(text) : undefined;
  if (reading?.kind === 'skipped') return {};
  if (reading?.kind !== 'read') return { unseen: true };
  const targets = reading.imports.map(({ path }) => resolvedImport(folderOf(own), path));
  const isUnseen = (target: string | undefined): boolean =>
    target === undefined || (inProject(target) === undefined && top.real(target).kind !== 'missing');
  return {
    imported: targets.flatMap((target) => (target === undefined ? [] : (inProject(target) ?? []))),
    unseen: targets.some(isUnseen),
  };
}

function hasRules(folder: FolderAbove): boolean {
  const listing = folder.home ? undefined : folder.listing('.claude/rules');
  return listing?.kind === 'listed' ? listing.names.length > 0 : (listing?.kind ?? 'absent') !== 'absent';
}

/** Reads the memory files above the project for what they load in it; `folders` are nearest first. */
export function aboveRoots(folders: readonly FolderAbove[]): AboveRoots {
  const top = folders.at(-1);
  if (top === undefined) {
    return { imported: [], linked: [], present: false, unseen: false, holds: () => false };
  }
  const inProject = (path: string): string | undefined =>
    path.startsWith(`${top.project}/`) ? path.slice(top.project.length + 1) : undefined;
  const files = filesAbove([...folders].reverse(), top.project);
  const loaded = files.map((file): Loaded => {
    if (file.own === undefined) return { unseen: true };
    const linked = inProject(file.own);
    return linked === undefined ? importsAbove(file, top, inProject) : { linked: [linked] };
  });
  return {
    imported: loaded.flatMap(({ imported = [] }) => imported),
    linked: loaded.flatMap(({ linked = [] }) => linked),
    present: files.length > 0,
    unseen: folders.some(hasRules) || loaded.some(({ unseen = false }) => unseen),
    holds: (importer, path) => {
      const target = resolvedImport(folderOf(`${top.project}/${importer}`), path);
      return target !== undefined && top.real(target).kind !== 'missing';
    },
  };
}
