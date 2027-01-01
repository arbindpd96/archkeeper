import { resolvedImport } from '../imports.js';
import { foldedPath, folderOf } from '../paths.js';
import { isPrivateFileName, LOCAL_SETTINGS_FILE } from '../targets.js';
import type { MemoryView } from './view.js';

/**
 * What an import names. `private` is a name that may hold secrets, which doctor never reads; `not-text` a folder, a
 * device or a file such as an image; `linked-out` a path through a link that leaves the project; and `outside` a path
 * written as leaving it.
 */
export type TargetKind =
  'file' | 'missing' | 'private' | 'not-text' | 'linked-out' | 'unreadable' | 'outside';

/** Where an import leads, looked up in exact letter case. */
export interface Target {
  readonly kind: TargetKind;
  /** The real path in the project of a file, else the path looked up; `''` for one outside. */
  readonly path: string;
  /** The path looked up, with each name spelled as its folder lists it. */
  readonly named: string;
  /** Whether it is there only under another letter case or Unicode form. */
  readonly misspelled: boolean;
}

/** Looks up the path an import in a project file names, relative to that file's folder. */
export type FindTarget = (importer: string, path: string) => Target;

const TEXT_EXTENSION =
  /\.(?:mdx?|markdown|txt|rst|adoc|json[c5]?|ya?ml|toml|ini|[cm]?[jt]sx?|py|sh|bash|zsh|rb|go|rs|java|kt|swift|cs|php|sql|html|css|xml|csv)/
    .source;
const TEXT_NAME = new RegExp(`${TEXT_EXTENSION}$`, 'i');
const UP_TO_EXTENSION = new RegExp(`^.*?${TEXT_EXTENSION}\\b`, 'i');
// Names that hold keys or passwords. Only doctor leaves them out: init may still map a project that has them.
const SECRET_NAME =
  /^\.?(?:secrets?|credentials?)(?:\.(?:json|ya?ml|toml|ini|txt|csv))?$|^\.(?:npmrc|netrc|pypirc|git-credentials|htpasswd)$|^id_(?:rsa|dsa|ecdsa|ed25519)$|\.(?:pem|key|p12|pfx|jks|keystore|tfstate(?:\.backup)?)$/;
// Files that hold a token or an account only in the folder of their tool.
const SECRET_IN_FOLDER = /(?:^|\/)\.(?:(?:git|ssh|aws|kube)\/config|docker\/config\.json)$/;
const OUTSIDE: Target = { kind: 'outside', path: '', named: '', misspelled: false };
const PERSONAL_SETTINGS = LOCAL_SETTINGS_FILE.slice(LOCAL_SETTINGS_FILE.lastIndexOf('/') + 1);

function lastName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Whether an imported path looks like a file's: it starts with `./` or `../`, or has a known text extension (#42). */
export function looksLikeFile(path: string): boolean {
  return path.startsWith('./') || path.startsWith('../') || TEXT_NAME.test(path);
}

/** A word up to its first known text extension, as the `AGENTS.md` of `AGENTS.md's`, or all of a word without one. */
export function upToExtension(word: string): string {
  return UP_TO_EXTENSION.exec(word)?.[0] ?? word;
}

/** Whether a path is one of a file that holds keys or passwords, such as `id_rsa`, `.npmrc` or `.aws/config`. */
export function isSecretFile(path: string): boolean {
  const folded = foldedPath(path);
  return SECRET_NAME.test(lastName(folded)) || SECRET_IN_FOLDER.test(folded);
}

/** Whether a path runs through a name that may hold secrets or personal settings, so doctor never reads it. */
export function isPrivatePath(path: string): boolean {
  const names = foldedPath(path).split('/');
  if (names.at(-1) === PERSONAL_SETTINGS || isSecretFile(path)) return true;
  return names.some(
    (name) => SECRET_NAME.test(name) || (isPrivateFileName(name) && name !== 'claude.local.md'),
  );
}

/** The link to nothing that a missing path is or runs through, or undefined when no name on it is there at all. */
export function danglingAt(view: MemoryView, path: string): string | undefined {
  let at = '';
  for (const name of path.split('/')) {
    if (!view.list(at).includes(name)) return undefined;
    at = at === '' ? name : `${at}/${name}`;
    if (view.real(at).kind === 'missing') return at;
  }
  return undefined;
}

function isText(path: string): boolean {
  return TEXT_NAME.test(path) || !lastName(path).slice(1).includes('.');
}

function kindAt(view: MemoryView, named: string): Pick<Target, 'kind' | 'path'> {
  const real = view.real(named);
  if (real.kind !== 'missing' && isPrivatePath(named)) return { kind: 'private', path: named };
  if (!('path' in real)) return { kind: real.kind === 'outside' ? 'linked-out' : real.kind, path: named };
  if (isPrivatePath(real.path)) return { kind: 'private', path: named };
  return { kind: real.kind === 'file' && isText(real.path) ? 'file' : 'not-text', path: real.path };
}

// The names in a folder by their folded form, so that many misspelled imports never compare a long listing twice.
function foldedNames(view: MemoryView): (folder: string, name: string) => readonly string[] {
  const folders = new Map<string, Map<string, string[]>>();
  const namesIn = (folder: string): Map<string, string[]> => {
    const names = new Map<string, string[]>();
    for (const name of view.list(folder)) {
      const folded = foldedPath(name);
      const same = names.get(folded);
      if (same === undefined) names.set(folded, [name]);
      else same.push(name);
    }
    folders.set(folder, names);
    return names;
  };
  return (folder, name) => (folders.get(folder) ?? namesIn(folder)).get(foldedPath(name)) ?? [];
}

/** A {@link FindTarget} in one project, which keeps the folder listings it has folded. */
export function targetFinder(view: MemoryView): FindTarget {
  const namesLike = foldedNames(view);
  const spelled = (wanted: string): string | undefined => {
    let at = '';
    for (const name of wanted.split('/')) {
      const like = namesLike(at, name);
      const [found, other] = like.includes(name) ? [name] : like;
      if (found === undefined || other !== undefined) return undefined;
      at = at === '' ? found : `${at}/${found}`;
    }
    return at;
  };
  return (importer, path) => {
    const wanted = resolvedImport(folderOf(importer), path);
    if (wanted === undefined) return OUTSIDE;
    const exact = kindAt(view, wanted);
    if (exact.kind !== 'missing') return { ...exact, named: wanted, misspelled: false };
    const named = spelled(wanted);
    const other = named === undefined || named === wanted ? exact : kindAt(view, named);
    if (named === undefined || other.kind === 'missing') {
      return { ...exact, named: wanted, misspelled: false };
    }
    return { ...other, named, misspelled: true };
  };
}
