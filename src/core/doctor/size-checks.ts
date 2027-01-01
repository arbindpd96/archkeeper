import { loadedText } from '../loaded-text.js';
import { MEMORY_FILE_BYTES } from '../memory-frontmatter.js';
import { type CheckContext, type Draft, filesWithin, surelyLoads } from './check-context.js';
import { shown } from './fix-text.js';
import { chainTo, MAX_HOPS } from './load-graph.js';

/** The number of lines from which a memory file is too long, as Claude Code's documentation advises. */
export const TARGET_LINES = 200;
/** What to do about a memory file that is too long. */
export const SHORTEN = 'move topic sections into .claude/rules/ files with paths:, or into a skill.';
/** Characters per token, as ADR-0017 estimates them. */
const CHARS_PER_TOKEN = 4;
const LARGEST = 3;

interface Loaded {
  readonly file: string;
  readonly chars: number;
  readonly lines: number;
}

function loadedFiles(context: CheckContext): Loaded[] {
  return filesWithin(context, MAX_HOPS).flatMap(({ path }): Loaded[] => {
    const { lfText, problem, reading } = context.graph.file(path);
    if (!surelyLoads(context, path) || problem !== undefined || reading?.kind === 'skipped') return [];
    const text = loadedText(lfText);
    const lines = text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
    return [{ file: path, chars: text.length, lines }];
  });
}

function nearLimit(context: CheckContext): Draft[] {
  return filesWithin(context, MAX_HOPS).flatMap(({ path }): Draft[] => {
    const size = context.view.size(path) ?? 0;
    if (size <= MEMORY_FILE_BYTES * 0.95 || size > MEMORY_FILE_BYTES) return [];
    return [
      {
        id: 'MEM-11',
        severity: 'info',
        file: path,
        line: null,
        problem: `this file is ${(size / 1_048_576).toFixed(2)} MiB, close to the 4 MiB past which Claude Code skips a memory file whole.`,
        why: 'a checkout with CRLF line ends, a byte more per line, may take it past the limit.',
        fix: 'import a short summary instead, and let Claude read the full file on demand.',
      },
    ];
  });
}

function tooLong({ graph }: CheckContext, { file, lines }: Loaded): Draft {
  const chain = graph.certain.has(file) ? chainTo(graph.certain, file) : [file];
  const way = chain.length > 1 ? ` (${chain.map(shown).join(' > ')})` : '';
  return {
    id: 'MEM-12',
    severity: 'warn',
    file,
    line: null,
    problem: `this file loads ${String(lines)} lines in every session${way}; Claude Code's target is fewer than ${String(TARGET_LINES)} lines per CLAUDE.md.`,
    why: 'every line costs context before any work starts, an imported one too.',
    fix: SHORTEN,
  };
}

function tokens(chars: number): string {
  return Math.ceil(chars / CHARS_PER_TOKEN).toLocaleString('en-US');
}

function total({ graph }: CheckContext, loaded: readonly Loaded[]): Draft[] {
  const [first] = loaded;
  if (first === undefined) return [];
  const chars = loaded.reduce((sum, one) => sum + one.chars, 0);
  const largest = [...loaded]
    .sort((left, right) => right.chars - left.chars)
    .slice(0, LARGEST)
    .map((one) => `${shown(one.file)} ${tokens(one.chars)}`);
  return [
    {
      id: 'MEM-13',
      severity: 'info',
      file: first.file,
      line: null,
      problem: `memory files load ${graph.blind ? 'at least' : 'about'} ${tokens(chars)} tokens in every session (estimate): ${largest.join(', ')}.`,
      why: 'this context is spent before any work starts.',
      fix: 'nothing is required; to cut it, move rarely needed sections into rules with paths:.',
    },
  ];
}

/** MEM-11's note near the size limit, MEM-12 for a file of 200 lines or more, and MEM-13's estimate of them all. */
export function sizeFindings(context: CheckContext): Draft[] {
  const loaded = loadedFiles(context);
  const long = loaded.filter(({ lines }) => lines >= TARGET_LINES);
  return [...nearLimit(context), ...long.map((one) => tooLong(context, one)), ...total(context, loaded)];
}
