import { loadedText } from '../loaded-text.js';
import { MEMORY_FILE_BYTES } from '../memory-frontmatter.js';
import { toLf } from '../text.js';
import { type CheckContext, type Draft, reachedFiles, surelyLoads } from './check-context.js';
import { shown } from './fix-text.js';
import { chainTo } from './load-graph.js';

/** The number of lines from which a memory file is too long, as Claude Code's documentation advises. */
export const TARGET_LINES = 200;
/** What to do about a memory file that is too long. */
export const SHORTEN = 'move topic sections into .claude/rules/ files with paths:, or into a skill.';
/** Characters per token, as ADR-0017 estimates them. */
const CHARS_PER_TOKEN = 4;
const LARGEST = 3;
/** A longer note costs nearly as much as all that the `full` preset loads at launch. */
const BIG_CHARS = 16_000;
/** What one read shows by default, 25,000 tokens (reference §2.6). */
const SHOWN_CHARS = 100_000;
const NOTES = ['docs/architecture.md', 'docs/decisions.md', 'docs/glossary.md', 'docs/mistakes.md'];
const FEATURES = 'docs/features';
/** Leaves out the template's folder `_template`; looser than the start hook's rule, since the status decides. */
const FEATURE_START = /^[a-z0-9]/;
const MAX_FEATURES = 200;
/** How the start hook finds a feature in progress, and how far into its memory it looks. */
const IN_PROGRESS = /^status:[ \t]*in progress\b/im;
const STATUS_CHARS = 4096;

interface Loaded {
  readonly file: string;
  readonly chars: number;
  readonly lines: number;
}

function loadedFiles(context: CheckContext): Loaded[] {
  return reachedFiles(context).flatMap(({ path }): Loaded[] => {
    const { lfText, problem, reading } = context.graph.memoryFile(path);
    if (!surelyLoads(context, path) || problem !== undefined || reading?.kind === 'skipped') return [];
    const text = loadedText(lfText);
    const lines = text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
    return [{ file: path, chars: text.length, lines }];
  });
}

function nearLimit(context: CheckContext): Draft[] {
  return reachedFiles(context).flatMap(({ path }): Draft[] => {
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

function charsOf(loaded: readonly Loaded[]): number {
  return loaded.reduce((sum, { chars }) => sum + chars, 0);
}

/** The tokens of the memory files that load in every session, as MEM-13 estimates them. */
export function memoryTokens(context: CheckContext): number {
  return Math.ceil(charsOf(loadedFiles(context)) / CHARS_PER_TOKEN);
}

function total({ graph }: CheckContext, loaded: readonly Loaded[]): Draft[] {
  const [first] = loaded;
  if (first === undefined) return [];
  const chars = charsOf(loaded);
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

function noteDraft(file: string, chars: number): Draft {
  const size = `${chars.toLocaleString('en-US')} characters, about ${tokens(chars)} tokens`;
  if (chars <= SHOWN_CHARS) {
    return {
      id: 'MEM-38',
      severity: 'info',
      file,
      line: null,
      problem: `this note is ${size}, and Claude reads it whole when a rule or a skill sends it there.`,
      why: 'each read costs that much and stays in the conversation.',
      fix: 'move finished parts to a file beside it, or split it by topic.',
    };
  }
  return {
    id: 'MEM-39',
    severity: 'warn',
    file,
    line: null,
    problem: `this file is ${size}; Claude Code shows about ${tokens(SHOWN_CHARS)} tokens of a file at once, so a plain read never gives Claude all of it.`,
    why: 'what stands after the first part is read only when Claude asks for it by line.',
    fix: 'keep a short overview here and move the rest, by topic, to files of their own.',
  };
}

function featureMemories({ view }: CheckContext): string[] {
  const names = view.list(FEATURES).filter((name) => FEATURE_START.test(name));
  return names.slice(0, MAX_FEATURES).map((name) => `${FEATURES}/${name}/MEMORY.md`);
}

/** MEM-38 and MEM-39 for the notes that the kit sends Claude to, so only for a project that has the kit. */
export function noteFindings(context: CheckContext): Draft[] {
  const { view } = context;
  const sizeOf = (file: string, counts: (text: string) => boolean): Draft[] => {
    // No file has more characters than bytes, so a small one is not read. One that loads at launch is MEM-12's.
    if ((view.size(file) ?? 0) <= BIG_CHARS || surelyLoads(context, file)) return [];
    const text = toLf(view.read(file) ?? '');
    return text.length > BIG_CHARS && counts(text) ? [noteDraft(file, text.length)] : [];
  };
  return [
    ...NOTES.flatMap((file) => sizeOf(file, () => true)),
    ...featureMemories(context).flatMap((file) =>
      sizeOf(file, (text) => IN_PROGRESS.test(text.slice(0, STATUS_CHARS))),
    ),
  ];
}

/** MEM-11's note near the size limit, MEM-12 for a file of 200 lines or more, and MEM-13's estimate of them all. */
export function sizeFindings(context: CheckContext): Draft[] {
  const loaded = loadedFiles(context);
  const long = loaded.filter(({ lines }) => lines >= TARGET_LINES);
  return [...nearLimit(context), ...long.map((one) => tooLong(context, one)), ...total(context, loaded)];
}
