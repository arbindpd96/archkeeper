import { WORDS } from '../command-words.js';
import type { LocatedImports } from '../located-imports.js';
import { MEMORY_FILE_BYTES } from '../memory-frontmatter.js';
import { foldedPath } from '../paths.js';
import { type CheckContext, type Draft, errorIf, reachedFiles, type ReadFile } from './check-context.js';
import { shown } from './fix-text.js';
import type { UncheckedReason } from './launch-roots.js';
import { EXCLUDES } from './load-graph.js';
import type { FileProblem } from './memory-file.js';
import { AGENTS_FILES, MEMORY_FILES } from './view.js';

type Finding = Omit<Draft, 'file'>;
type Unanalysed = Extract<LocatedImports, { kind: 'unanalysed' }>['reason'];

const MAY_LOAD = 'its imports, paths and commands are not checked, and Claude Code may still load it.';
const OVER_LIMIT = `${MAY_LOAD.slice(0, -1)}, since its own limit is higher.`;
const UNMATCHED = `${WORDS.check} does not match its patterns, so a finding may be about a file that never loads, and no memory finding is an error.`;

function unchecked(reason: string, why: string, fix: string): Finding {
  return {
    id: 'MEM-19',
    severity: 'info',
    line: null,
    problem: `${WORDS.check} could not check this file: ${reason}.`,
    why,
    fix,
  };
}

/** What a check says of a memory file doctor does not read, by the reason. */
export const UNCHECKED: Readonly<Record<UncheckedReason, Finding>> = {
  'linked-out': unchecked(
    'it is a link that leaves the project',
    MAY_LOAD,
    `nothing is required; keep the file in the project if you want ${WORDS.check} to check it.`,
  ),
  unreadable: unchecked(
    'it cannot be read, or it is one of your own Claude Code files',
    MAY_LOAD,
    'check its permissions if it should be readable.',
  ),
  'not-a-file': unchecked(
    'it is not a regular file',
    'Claude Code reads its instructions from regular files.',
    'replace it with a Markdown file, or delete it.',
  ),
  private: unchecked(
    `it is, or links to, a file whose name is one that holds secrets, which ${WORDS.check} never reads`,
    'Claude Code may load it into every session.',
    'move the instructions to a file with another name.',
  ),
  dangling: {
    id: 'MEM-01',
    severity: 'warn',
    line: null,
    problem: 'this is a link to a file that does not exist, so Claude Code loads nothing from it.',
    why: 'every session here runs without the instructions it was meant to load.',
    fix: 'point the link at the file, or replace it with a regular file.',
  },
};

/** The import a file is reached by first, as `, although CLAUDE.md line 6 imports it`, or nothing for a root. */
function importedBy({ graph }: CheckContext, path: string): string {
  const from = (graph.certain.get(path) ?? graph.uncertain.get(path))?.from;
  const found =
    from === undefined
      ? undefined
      : graph.memoryFile(from).imports.find(({ target }) => target.path === path);
  return found === undefined || from === undefined
    ? ''
    : `, although ${shown(from)} line ${String(found.import.line)} imports it`;
}

function oversized({ path, certain }: ReadFile, context: CheckContext): Finding {
  const size = ((context.view.size(path) ?? MEMORY_FILE_BYTES) / 1_048_576).toFixed(1);
  return {
    id: 'MEM-11',
    severity: errorIf(certain),
    line: null,
    problem: `this file is ${size} MiB, over Claude Code's limit of 4 MiB for a memory file, so Claude Code skips it whole${importedBy(context, path)}.`,
    why: 'none of its text reaches Claude.',
    fix: 'import a short summary instead, and let Claude read the full file on demand.',
  };
}

function utf16(): Finding {
  return {
    id: 'MEM-08',
    severity: 'warn',
    line: 1,
    problem: 'this file looks saved as UTF-16, so Claude Code may not read its instructions or imports.',
    why: 'Claude Code reads memory files as UTF-8.',
    fix: 'save it as UTF-8.',
  };
}

function problemFinding(problem: Exclude<FileProblem, 'oversized'>): Finding {
  if (problem === 'utf16') return utf16();
  if (problem === 'unreadable') return UNCHECKED.unreadable;
  return unchecked('it is not valid UTF-8', MAY_LOAD, 'save it as UTF-8.');
}

function nulFinding(line: number, surely: boolean, certain: boolean): Finding {
  return {
    id: 'MEM-08',
    severity: errorIf(surely && certain),
    line,
    problem: `the import on this line holds a NUL byte, and Claude Code ${surely ? 'skips' : 'may skip'} the whole file when it meets one, imports included.`,
    why: `none of its text ${surely ? 'reaches' : 'may reach'} Claude.`,
    fix: 'delete the NUL byte and save the file as UTF-8.',
  };
}

const LEXER_LIMITS: Readonly<Record<'work' | 'depth' | 'marked', Finding>> = {
  work: unchecked(
    `its Markdown takes more work to read than ${WORDS.check} spends on one file`,
    OVER_LIMIT,
    `nothing is required; split the file if you want ${WORDS.check} to check it.`,
  ),
  depth: unchecked(
    `it nests deeper than ${WORDS.check} reads (64 levels)`,
    OVER_LIMIT,
    `nothing is required; nest its lists or quotes less if you want ${WORDS.check} to check it.`,
  ),
  marked: unchecked(
    'the Markdown reader that Claude Code uses fails on it',
    'Claude Code may skip the whole file.',
    'shorten or remove its most deeply nested or unusual Markdown.',
  ),
};

function unanalysedFinding(reason: Unanalysed, line: number): Finding {
  if (reason === 'nul') return nulFinding(line, false, false);
  if (reason !== 'nested-paths') return LEXER_LIMITS[reason];
  return {
    id: 'MEM-08',
    severity: 'warn',
    line,
    problem: 'the paths: value refers back to itself on this line, and Claude Code may skip the whole file.',
    why: 'Claude Code expands it until it gives up on the file.',
    fix: 'write the globs out in full, each in quotes, without the & anchor and the * alias.',
  };
}

function readingFinding(file: ReadFile, context: CheckContext): Finding | undefined {
  const { problem, reading } = context.graph.memoryFile(file.path);
  const skipped = reading?.kind === 'skipped' ? reading : undefined;
  if (problem === 'oversized' || skipped?.reason === 'size') return oversized(file, context);
  if (problem !== undefined) return problemFinding(problem);
  if (reading?.kind === 'unanalysed') return unanalysedFinding(reading.reason, reading.line);
  return skipped && nulFinding(skipped.line, true, file.certain);
}

function misspelledFinding(file: string): Draft {
  const name = [...MEMORY_FILES, ...AGENTS_FILES].find((one) => foldedPath(one) === foldedPath(file)) ?? file;
  return {
    id: 'MEM-06',
    severity: 'warn',
    file,
    line: null,
    problem: `Claude Code looks for ${name}, which this file is only on a file system that ignores letter case.`,
    why: 'it loads there, such as on macOS by default, but not on a stricter one, as in Linux CI.',
    fix: `rename it to ${name}`,
  };
}

function settingsExcludeFindings({ graph }: CheckContext): Draft[] {
  return graph.settings.flatMap(({ file, readable, lineOf }): Draft[] => {
    const line = lineOf(EXCLUDES);
    if (!readable) {
      const reason = `it cannot be read, so it may set ${EXCLUDES}, which leaves out memory files`;
      return [{ ...unchecked(reason, UNMATCHED, 'fix its JSON, or check its permissions.'), file }];
    }
    if (line === undefined) return [];
    const problem = `this sets ${EXCLUDES}, which leaves out memory files.`;
    const fix = 'nothing is required; run /memory in Claude Code to see which files load.';
    return [{ ...unchecked('', UNMATCHED, fix), problem, file, line }];
  });
}

/** MEM-08, MEM-11's size limit and MEM-19 for each memory file, each folder of rules and the project's settings. */
export function fileFindings(context: CheckContext): Draft[] {
  const { roots } = context.graph;
  const read = reachedFiles(context).flatMap((file): Draft[] => {
    const certain = file.certain || roots.atLaunch.has(file.path);
    const finding = readingFinding({ ...file, certain }, context);
    return finding === undefined ? [] : [{ ...finding, file: file.path }];
  });
  const places = roots.unchecked.map(({ file, reason }) => ({ ...UNCHECKED[reason], file }));
  return [
    ...settingsExcludeFindings(context),
    ...places,
    ...roots.misspelled.map(misspelledFinding),
    ...read,
  ];
}
