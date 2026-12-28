import { BRAND } from '../brand.js';
import { folderOf, resolved } from '../import-blocks.js';
import { splitFrontmatter } from '../memory-imports.js';
import { linesAt } from '../token-places.js';
import { type CheckContext, type Draft, filesWithin, lastName } from './check-context.js';
import { shown } from './fix-text.js';
import { MAX_HOPS } from './load-graph.js';
import { pathFinding, PLACEHOLDER, PLANNED, startsInFolder, type Wording } from './named-path.js';
import type { Piece } from './pieces.js';

const NO_PATH = /^(?:[/~@-]|\.git\/)|[\s:]/;
const GLOB = /[*?[\]{}!]/;
const PATHS = /^paths[ \t]*:[ \t]*(.*)((?:\n[ \t]*(?:-[ \t].*|#.*)?)*)/m;
const GONE: Wording = {
  id: 'MEM-14',
  gone: 'no longer exists',
  why: 'Claude is pointed at a file that is gone, and may work from a layout the project no longer has.',
};

function decoded(href: string): string {
  try {
    return decodeURIComponent(href);
  } catch (error) {
    if (error instanceof URIError) return href;
    throw error;
  }
}

function pathIn({ kind, text }: Piece): string | undefined {
  if (kind !== 'span' && kind !== 'link') return undefined;
  const bare = text.replace(/[#?].*$/s, '').replace(/:\d+(?:[:-]\d+)?$/, '');
  const path = (kind === 'link' ? decoded(bare) : bare).replaceAll('\\', '/').replace(/\/+$/, '');
  // A link's address may hold a space, and a code span with one is more than a path.
  const checked = kind === 'link' ? path.replaceAll(' ', '_') : path;
  // The kit's state folder holds each person's own state, which init has not written yet.
  const isState = path.startsWith(`${BRAND.stateDir}/`);
  const isOther = !path.includes('/') || NO_PATH.test(checked) || PLACEHOLDER.test(path);
  return isState || isOther ? undefined : path;
}

// `src/lib/utils` names utils.ts as code does, without its extension.
function hasExtension({ view }: CheckContext, file: string, path: string): boolean {
  return [folderOf(file), ''].some((folder) => {
    const at = resolved(folder, path);
    return at !== undefined && view.list(folderOf(at)).some((name) => name.startsWith(`${lastName(at)}.`));
  });
}

function goneFindings(context: CheckContext, file: string): Draft[] {
  const lines = context.graph.file(file).lfText.split('\n');
  const seen = new Set<string>();
  return context.pieces(file).flatMap((piece): Draft[] => {
    const path = pathIn(piece);
    const { line } = piece;
    const key = `${String(line)} ${path ?? ''}`;
    if (path === undefined || seen.has(key) || PLANNED.test(lines[line - 1] ?? '')) return [];
    seen.add(key);
    const named = { file, path };
    if (!startsInFolder(context, named) || hasExtension(context, file, path)) return [];
    const finding = pathFinding(context, named, GONE);
    return finding === undefined ? [] : [{ ...finding, file, line }];
  });
}

function globsIn(value: string, below: string): string[] | undefined {
  const plain = value.replace(/(?:^|\s)#.*$/, '').trim();
  if (/^[|>&*!{]/.test(plain)) return undefined;
  const items =
    plain === ''
      ? below.split('\n').flatMap((line) => /^[ \t]*-[ \t]+(.*?)(?:\s#.*)?$/.exec(line)?.[1] ?? [])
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
    const head = lfText.slice(0, lfText.length - splitFrontmatter(lfText).body.length);
    const match = PATHS.exec(head);
    const globs = match === null ? undefined : globsIn(match[1] ?? '', match[2] ?? '');
    const folders = [...new Set((globs ?? []).map(literalFolder))];
    const isGone = (folder: string): boolean =>
      /^[^./"'\\]/.test(folder) && view.real(folder).kind === 'missing';
    const [first] = folders;
    if (match === null || first === undefined || !folders.every(isGone)) return [];
    return [
      {
        id: 'MEM-15',
        severity: 'info',
        file,
        line: linesAt(head, [match.index])[0] ?? 1,
        problem: `every paths: glob in this rule starts in a folder that does not exist (${folders.slice(0, 3).map(shown).join(', ')}), so no file matches the rule now.`,
        why: 'a path-scoped rule loads only when Claude reads, writes or edits a matching file.',
        fix: "point paths: at the folder's current location, or delete the rule if it is no longer needed.",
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
