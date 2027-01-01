import { WORDS } from '../command-words.js';
import { resolvedImport } from '../imports.js';
import { baseName, folderOf } from '../paths.js';
import { type CheckContext, isMemoryFile, type Unplaced } from './check-context.js';
import { pathFrom, shown } from './fix-text.js';
import { danglingAt, type Target } from './import-target.js';

/** A path as a memory file names it. */
export interface NamedPath {
  readonly file: string;
  readonly path: string;
  /** Whether it is a link's address, which a reader follows from the file's own folder. */
  readonly isLink?: boolean;
  /** Whether it may be no path at all, such as a branch name or an API route. */
  readonly isVague?: boolean;
}

/** What a check says of a path that is gone: its id, what is gone, and why it matters. */
export interface Wording {
  readonly id: string;
  readonly gone: string;
  readonly why: string;
  /** Whether the path is surely a file's, so that git and the build folders are asked about it, not what is inside. */
  readonly isFile: boolean;
}

/** What marks a word as a placeholder, a glob or a variable. */
export const PLACEHOLDER = /[<>{}[\]*?$"'`]|\.\.\.|(?:^|\/)(?:your[-_]|my_)/i;

function written({ file, path, isLink }: NamedPath, target: string): string {
  if (isLink === true) return shown(pathFrom(folderOf(file), target).replaceAll(' ', '%20'));
  return `${path.startsWith('./') ? './' : ''}${shown(target)}`;
}

function nearestMatch(context: CheckContext, named: NamedPath): Pick<Unplaced, 'severity' | 'fix'> {
  const { filesNamed, fileBelow, view } = context;
  const plain = named.path.replace(/^(?:\.\/)+/, '');
  const nested = fileBelow(plain);
  if (nested !== undefined) {
    if (named.isLink === true) {
      return { severity: 'info', fix: `point the link at ${written(named, nested)}.` };
    }
    const folder = shown(nested.slice(0, -plain.length));
    return { severity: 'info', fix: `if it means the one in ${folder}, name that folder on the line.` };
  }
  const { capped, unread } = view.walk();
  const severity = capped || unread.length > 0 ? 'info' : 'warn';
  const [only, other] = filesNamed(baseName(plain));
  const fix =
    only === undefined || other !== undefined
      ? 'correct the path, or delete the reference.'
      : `change it to ${written(named, only)} (a file with that name), or delete the reference.`;
  return { severity: named.isVague === true ? 'info' : severity, fix };
}

/** Whether a file or folder is there under exactly the name looked up. */
export function isFound({ kind, misspelled }: Target): boolean {
  return /^(?:file|not-text|private)$/.test(kind) && !misspelled;
}

// `src/lib/utils` names utils.ts as code does, and a package of a larger repository may name a path from its root.
function isThere({ view, shortNames }: CheckContext, { file, path }: NamedPath, targets: readonly Target[]) {
  if (targets.some(isFound)) return true;
  const isShort = [folderOf(file), ''].some((folder) => {
    const at = resolvedImport(folder, path);
    return at !== undefined && shortNames(folderOf(at)).has(baseName(at));
  });
  const fromTop = resolvedImport('', path);
  return (
    isShort || (fromTop !== undefined && view.above().some(({ real }) => real(fromTop).kind !== 'missing'))
  );
}

/** What is wrong with a path a memory file names, taken from the file's folder or the root, or undefined if it is there. */
export function pathFinding(context: CheckContext, named: NamedPath, words: Wording): Unplaced | undefined {
  const { graph, view } = context;
  const { file, path } = named;
  const targets = [graph.targetOf(file, path), graph.targetOf('', path)].filter(
    ({ kind }) => kind !== 'outside',
  );
  const [target] = targets;
  if (target === undefined || isThere(context, named, targets)) return undefined;
  const name = shown(path);
  if (targets.some(({ kind }) => kind === 'linked-out' || kind === 'unreadable')) {
    return {
      id: 'MEM-19',
      severity: 'info',
      problem: `${WORDS.check} could not check whether ${name} exists: the system refuses to look it up, or a link on the way leaves the project.`,
      why: words.why,
      fix: 'nothing is required; check the path by hand.',
    };
  }
  const other = targets.find(({ misspelled }) => misspelled);
  if (other !== undefined) {
    const problem = `${name} is spelled ${shown(other.named)} on disk, so it is not found where letter case counts, as on Linux.`;
    return {
      id: words.id,
      severity: 'warn',
      names: path,
      problem,
      why: words.why,
      fix: `write ${written(named, other.named)}.`,
    };
  }
  const root = resolvedImport('', path) ?? target.path;
  const { severity, fix } = nearestMatch(context, named);
  return {
    id: words.id,
    severity: isMemoryFile(context, file) ? severity : 'info',
    names: path,
    problem: `${name} ${words.gone}.`,
    why: words.why,
    fix,
    // A path inside it, since git matches a pattern such as `state/` only to what it knows to be a folder.
    missing: danglingAt(view, root) ?? (words.isFile ? root : `${root}/_`),
    elsewhere: 'drop',
  };
}

/** Whether the first folder a path names is there, seen from the file or from the root, so that it can be a path. */
export function startsInFolder({ view }: CheckContext, { file, path }: NamedPath): boolean {
  const first = /^(?:\.{1,2}\/)*[^/]+\//.exec(path)?.[0];
  return [folderOf(file), ''].some((folder) => {
    const at = first === undefined ? undefined : resolvedImport(folder, first);
    return at !== undefined && view.real(at).kind === 'folder';
  });
}
