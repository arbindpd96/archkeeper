import { BRAND } from '../brand.js';
import { splitFrontmatter } from '../memory-frontmatter.js';
import { baseName } from '../paths.js';
import { isScoped, pathsIn } from '../rule-paths.js';
import { linesAt } from '../token-places.js';
import { type CheckContext, type Draft, filesWithin } from './check-context.js';
import { exemptIn } from './exempt.js';
import { named } from './fix-text.js';
import { MAX_HOPS } from './load-graph.js';
import {
  isFound,
  type NamedPath,
  pathFinding,
  PLACEHOLDER,
  startsInFolder,
  type Wording,
} from './named-path.js';
import type { Piece } from './pieces.js';

const NO_PATH = /^(?:[/~@-]|\.git\/)|[\s:]/;
const GLOB = /[*?[\]{}!]/;
const NOT_IN_PATH = /[^\w./@-]+/;
/** How many folders of one line are looked up, so that a very long line costs no more than a short one. */
const MOST_FOLDERS = 50;
const GONE: Wording = {
  id: 'MEM-14',
  gone: 'does not exist',
  why: 'Claude is pointed at a file that is not there, and may work from a layout the project does not have.',
  isFile: false,
};

function decoded(href: string): string {
  try {
    return decodeURIComponent(href);
  } catch (error) {
    if (error instanceof URIError) return href;
    throw error;
  }
}

// A regular expression for the slashes at the end takes quadratic time on a long run of them elsewhere.
function withoutEndSlashes(path: string): string {
  let end = path.length;
  while (path[end - 1] === '/') end -= 1;
  return path.slice(0, end);
}

function pathIn({ kind, text }: Piece): Omit<NamedPath, 'file'> | undefined {
  if (kind !== 'span' && kind !== 'link') return undefined;
  const bare = text.replace(/[#?].*$/s, '').replace(/:\d+(?:[:-]\d+)?$|\(\d+(?:, ?\d+)?\)$/, '');
  const whole = (kind === 'link' ? decoded(bare) : bare).replaceAll('\\', '/');
  const path = withoutEndSlashes(whole);
  // A link's address may hold a space, and a code span with one is more than a path.
  const checked = kind === 'link' ? path.replaceAll(' ', '_') : path;
  // The kit's state folder holds each person's own state, which init has not written yet.
  const isState = path.startsWith(`${BRAND.stateDir}/`);
  const isOther = !path.includes('/') || NO_PATH.test(checked) || PLACEHOLDER.test(path);
  if (isState || isOther) return undefined;
  return { path, isLink: kind === 'link', isVague: path === whole && !baseName(path).includes('.') };
}

/** The words of a line that may name a folder: each one with a slash, and each one in a code span. */
function foldersOn(line: string): string[] {
  const inCode = [...line.matchAll(/`([^`]+)`/g)].flatMap(([, code = '']) => code.split(NOT_IN_PATH));
  const withSlash = line.split(NOT_IN_PATH).filter((word) => word.includes('/'));
  const folders = [...inCode, ...withSlash].map((word) => word.replace(/\/?\.?$/, ''));
  return [...new Set(folders)].filter((folder) => folder !== '').slice(0, MOST_FOLDERS);
}

/** Whether the path is there below a folder its line names, as in "put it in `src/a.ts`, then build from `app/`". */
function namesFolderOf({ graph }: CheckContext, { path, isLink }: NamedPath, line = ''): boolean {
  // A reader follows a link's address alone, whatever the text beside it says.
  if (isLink === true) return false;
  return foldersOn(line).some((folder) => isFound(graph.find('', `${folder}/${path}`)));
}

function goneFindings(context: CheckContext, file: string): Draft[] {
  const { lfText } = context.graph.file(file);
  const lines = lfText.split('\n');
  const isExempt = exemptIn(lfText);
  const seen = new Set<string>();
  return context.pieces(file).flatMap((piece): Draft[] => {
    const found = pathIn(piece);
    const { line, place } = piece;
    const key = `${String(line)} ${found?.path ?? ''}`;
    if (found === undefined || seen.has(key)) return [];
    const exemption = isExempt(line, place);
    if (exemption === 'silent') return [];
    seen.add(key);
    const named = { file, ...found };
    if (!startsInFolder(context, named)) return [];
    const finding = pathFinding(context, named, GONE);
    if (finding === undefined || namesFolderOf(context, named, lines[line - 1])) return [];
    return [{ ...finding, severity: exemption === 'note' ? 'info' : finding.severity, file, line }];
  });
}

// A dot stops at U+2028, and a comment that ends there would take the square of its length, so `[^]` stands for it.
function globsIn(value: string): string[] {
  const [first = '', ...below] = value.split('\n');
  const plain = first.replace(/(?:^|\s)#[^]*$/, '').trim();
  if (/^[|>&*!{]/.test(plain)) return [];
  const items =
    plain === ''
      ? below.flatMap((line) => /^[ \t]*-[ \t]+([^]*?)(?:\s#[^]*)?$/.exec(line)?.[1] ?? [])
      : plain.replace(/^\[(.*)\]$/, '$1').split(',');
  return items.map((item) => item.trim().replace(/^(["'])(.*)\1$/, '$2')).filter((item) => item !== '');
}

function literalFolder(glob: string): string {
  const names = glob.split('/').slice(0, -1);
  const first = names.findIndex((name) => GLOB.test(name));
  return names.slice(0, first === -1 ? names.length : first).join('/');
}

/** MEM-15: a rule whose every glob starts in a folder that is not there. */
function idleRules({ graph, view }: CheckContext): Draft[] {
  return graph.roots.uncertain.flatMap((file): Draft[] => {
    const { lfText } = graph.file(file);
    const { frontmatter = '' } = splitFrontmatter(lfText);
    const paths = pathsIn(frontmatter);
    if (paths === undefined || !isScoped(frontmatter)) return [];
    const folders = [...new Set(globsIn(paths.value).map(literalFolder))];
    const isGone = (folder: string): boolean =>
      /^[^./"'\\]/.test(folder) && view.real(folder).kind === 'missing';
    const [first] = folders;
    if (first === undefined || !folders.every(isGone)) return [];
    return [
      {
        id: 'MEM-15',
        severity: 'info',
        file,
        line: linesAt(lfText, [lfText.indexOf(frontmatter) + paths.index])[0] ?? 1,
        problem: `every paths: glob in this rule starts in a folder that does not exist (${named(folders)}).`,
        why: 'a path-scoped rule loads only when Claude reads, writes or edits a matching file.',
        fix: 'point paths: at a folder that exists, or delete the rule.',
        missing: `${first}/_`,
        elsewhere: folders.length === 1 ? 'drop' : 'keep',
      },
    ];
  });
}

/** MEM-14, a path that is gone, and MEM-15; `checked` holds what another check already reports, as `file line`. */
export function pathFindings(context: CheckContext, checked: ReadonlySet<string>): Draft[] {
  const gone = filesWithin(context, MAX_HOPS).flatMap(({ path }) => goneFindings(context, path));
  const isNew = ({ file, line, problem }: Draft): boolean =>
    !checked.has(`${file} ${String(line)} ${problem.split(' ', 1)[0] ?? ''}`);
  return [...gone.filter(isNew), ...idleRules(context)];
}
