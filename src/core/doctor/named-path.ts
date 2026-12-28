import { folderOf, resolved } from '../import-blocks.js';
import { type CheckContext, type Draft, isMemoryFile, lastName } from './check-context.js';
import { shown } from './fix-text.js';
import { danglingAt } from './import-target.js';

/** A path as a memory file names it. */
export interface NamedPath {
  readonly file: string;
  readonly path: string;
}

type Finding = Pick<Draft, 'id' | 'severity' | 'problem' | 'why' | 'fix' | 'missing' | 'elsewhere'>;

/** What a check says of a path that is gone: its id, what is gone, and why it matters. */
export interface Wording {
  readonly id: string;
  readonly gone: string;
  readonly why: string;
}

/** Lines about what must not be there, or is not there yet (#42). */
export const PLANNED = /\b(?:never|avoid|removed|created?|creates|generated?|generates|will|planned)\b/i;
/** What marks a word as a placeholder, a glob or a variable. */
export const PLACEHOLDER = /[<>{}[\]*?$"'`]|\.\.\./;

function moved({ filesNamed, view }: CheckContext, path: string): Pick<Finding, 'severity' | 'fix'> {
  const plain = path.replace(/^(?:\.\/)+/, '');
  const same = filesNamed(lastName(plain));
  const [nested] = same.filter((file) => file.endsWith(`/${plain}`));
  if (nested !== undefined) {
    const folder = shown(nested.slice(0, -plain.length));
    return { severity: 'info', fix: `if it means the one in ${folder}, name that folder on the line.` };
  }
  const { capped, unread } = view.walk();
  const severity = capped || unread.length > 0 ? 'info' : 'warn';
  const [only, other] = same;
  const fix =
    only === undefined || other !== undefined
      ? 'correct the path, or delete the reference.'
      : `change it to ${path.startsWith('./') ? './' : ''}${shown(only)} (a file with that name), or delete the reference.`;
  return { severity, fix };
}

/** What is wrong with a path a memory file names, taken from the file's folder or the root, or undefined if it is there. */
export function pathFinding(context: CheckContext, named: NamedPath, words: Wording): Finding | undefined {
  const { graph, view } = context;
  const { file, path } = named;
  const targets = [graph.find(file, path), graph.find('', path)].filter(({ kind }) => kind !== 'outside');
  const isThere = targets.some(
    ({ kind, misspelled }) => /^(?:file|not-text|private)$/.test(kind) && !misspelled,
  );
  const [target] = targets;
  if (isThere || target === undefined) return undefined;
  const name = shown(path);
  if (targets.some(({ kind }) => kind === 'linked-out' || kind === 'unreadable')) {
    return {
      id: 'MEM-19',
      severity: 'info',
      problem: `doctor could not check whether ${name} exists: the system refuses to look it up, or a link on the way leaves the project.`,
      why: words.why,
      fix: 'nothing is required; check the path by hand.',
    };
  }
  const other = targets.find(({ misspelled }) => misspelled);
  if (other !== undefined) {
    const problem = `${name} is spelled ${shown(other.named)} on disk, so it is not found where letter case counts, as on Linux.`;
    return { id: words.id, severity: 'warn', problem, why: words.why, fix: `write ${shown(other.named)}.` };
  }
  const root = resolved('', path) ?? target.path;
  const { severity, fix } = moved(context, path);
  return {
    id: words.id,
    severity: isMemoryFile(context, file) ? severity : 'info',
    problem: `${name} ${words.gone}.`,
    why: words.why,
    fix,
    // A path inside it, since git matches a pattern such as `state/` only to what it knows to be a folder.
    missing: danglingAt(view, root) ?? `${root}/_`,
    elsewhere: 'drop',
  };
}

/** Whether the first folder a path names is there, seen from the file or from the root, so that it can be a path. */
export function startsInFolder({ view }: CheckContext, { file, path }: NamedPath): boolean {
  const first = /^(?:\.{1,2}\/)*[^/]+\//.exec(path)?.[0];
  return [folderOf(file), ''].some((folder) => {
    const at = first === undefined ? undefined : resolved(folder, first);
    return at !== undefined && view.real(at).kind === 'folder';
  });
}
