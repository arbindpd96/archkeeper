import { findNodeAtLocation } from 'jsonc-parser';
import { WORDS } from '../../command-words.js';
import { linesAt } from '../../token-places.js';
import type { CheckContext, Draft } from '../check-context.js';
import { named } from '../fix-text.js';
import { EXCLUDES } from '../load-graph.js';
import { textOf, treeOf } from '../project-settings.js';
import { MEMORY_FILES } from '../view.js';
import { isPlainGlob, matchesGlob } from './glob.js';

interface Pattern {
  readonly glob: string;
  readonly line: number;
}

const NO_ERROR = 'While the setting is there, no memory finding is an error.';

/** The patterns a settings file sets, or undefined where doctor cannot tell what one of them matches. */
function patternsIn({ view }: CheckContext, file: string): Pattern[] | undefined {
  const text = textOf(view, file) ?? '';
  const tree = treeOf(text);
  const nodes = (tree && findNodeAtLocation(tree, [EXCLUDES])?.children) ?? [];
  const lines = linesAt(
    text,
    nodes.map(({ offset }) => offset),
  );
  const patterns = nodes.map(({ value }, index) => ({ glob: String(value), line: lines[index] ?? 1 }));
  return patterns.length > 0 && patterns.every(({ glob }) => isPlainGlob(glob)) ? patterns : undefined;
}

/** The project's own memory files that are there, each with the absolute paths Claude Code may know it by. */
function memoryPaths({ view }: CheckContext, root: string): (readonly [file: string, paths: string[]])[] {
  return MEMORY_FILES.flatMap((file) => {
    const real = view.real(file);
    return real.kind === 'file' ? [[file, [`${root}/${file}`, `${root}/${real.path}`]] as const] : [];
  });
}

function excluded(file: string, { glob, line }: Pattern, own: ReturnType<typeof memoryPaths>): Draft[] {
  const matchedBy = (dot: boolean): string[] =>
    own.filter(([, paths]) => paths.some((path) => matchesGlob(glob, path, dot))).map(([name]) => name);
  const [surely, maybe] = [matchedBy(false), matchedBy(true)];
  if (maybe.length === 0) return [];
  return [
    {
      id: 'MEM-25',
      severity: surely.length > 0 ? 'warn' : 'info',
      file,
      line,
      problem: `this ${EXCLUDES} pattern matches ${named(maybe)}, so Claude Code may leave ${maybe.length === 1 ? 'it' : 'them'} out.`,
      why: `Claude then works without those instructions. ${NO_ERROR}`,
      fix: 'make the pattern name only the files to leave out; /memory in Claude Code shows what loads.',
    },
  ];
}

/** What the audit says of the patterns of `claudeMdExcludes`, and the settings files whose MEM-19 it replaces. */
export interface ExcludeAudit {
  readonly drafts: readonly Draft[];
  readonly matched: ReadonlySet<string>;
}

/**
 * MEM-25: a `claudeMdExcludes` pattern of the project that matches one of its own memory files.
 * Claude Code matches them against absolute paths, so `root` is the project's, with forward slashes.
 */
export function excludeAudit(context: CheckContext, root: string): ExcludeAudit {
  const own = memoryPaths(context, root);
  const matched = new Set<string>();
  const drafts = context.graph.settings.flatMap(({ file, lineOf }): Draft[] => {
    const line = lineOf(EXCLUDES);
    const patterns = line === undefined ? undefined : patternsIn(context, file);
    if (line === undefined || patterns === undefined) return [];
    matched.add(file);
    const found = patterns.flatMap((pattern) => excluded(file, pattern, own));
    if (found.length > 0) return found;
    return [
      {
        id: 'MEM-19',
        severity: 'info',
        file,
        line,
        problem: `this sets ${EXCLUDES}, and none of its patterns matches the project's own CLAUDE.md files.`,
        why: `${WORDS.check} does not match them against rules and imports. ${NO_ERROR}`,
        fix: 'nothing is required; run /memory in Claude Code to see which files load.',
      },
    ];
  });
  return { drafts, matched };
}
