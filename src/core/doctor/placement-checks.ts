import { type CheckContext, type Draft, filesWithin, surelyLoads } from './check-context.js';
import { importAdvice, shown } from './fix-text.js';
import { unclosedBlock, type UnreadPlace, unreadWords } from './line-map.js';
import { MAX_HOPS } from './load-graph.js';

const MAX_LINES = 5;

/** For each place, what the finding says of it, and why Claude Code reads no import there. */
const PLACES: Readonly<Record<UnreadPlace, readonly [where: string, why: string]>> = {
  'code-span': ['is in backticks', 'Claude Code reads no import in code.'],
  html: ['is inside an HTML block', 'Claude Code reads no import in HTML, such as a <details> block.'],
  quoted: ['is in quotes', 'Claude Code reads an import only after white space, and never a quoted path.'],
  frontmatter: ['is in the YAML frontmatter', 'Claude Code drops the frontmatter before it reads imports.'],
  'after-character': [
    'comes right after another character',
    'Claude Code reads an import only at the start of a text or after white space.',
  ],
};

/** MEM-03: an `@path` that names a file nothing loads, written where Claude Code reads no import. */
function misplacedFindings(context: CheckContext, file: string): Draft[] {
  const { text, reading, lex } = context.graph.file(file);
  if (reading?.kind !== 'read') return [];
  return unreadWords(text, reading.imports, lex).flatMap(({ path, line, place }): Draft[] => {
    const target = context.graph.find(file, path);
    if (target.kind !== 'file' || surelyLoads(context, target.path)) return [];
    const maybe = context.maybeLoads(target.path);
    const [where, why] = PLACES[place];
    const alone = maybe ? 'nothing else surely loads' : 'nothing else loads';
    return [
      {
        id: 'MEM-03',
        severity: maybe ? 'info' : 'warn',
        file,
        line,
        problem: `@${shown(path)} ${where}, so Claude Code does not import it, and ${alone} ${shown(target.named)}.`,
        why,
        fix: importAdvice(
          file,
          target.named,
          'write ',
          ' on a line of its own, outside code, HTML and quotes.',
        ),
      },
    ];
  });
}

function linesText(lines: readonly number[]): string {
  const shownLines = lines.slice(0, MAX_LINES).map(String);
  const more = lines.length - shownLines.length;
  const list = more > 0 ? `${shownLines.join(', ')} and ${String(more)} more` : shownLines.join(', ');
  return `${lines.length === 1 ? 'line' : 'lines'} ${list}`;
}

/** MEM-04: a fence or comment that never closes, with imports after it. */
function unclosedFindings(context: CheckContext, file: string): Draft[] {
  const { text, reading, lex } = context.graph.file(file);
  const open = reading?.kind === 'read' ? unclosedBlock(text, lex) : undefined;
  if (open === undefined) return [];
  const lines = [...new Set(open.imports.map(({ line }) => line))];
  const hidden = `nothing imported on ${linesText(lines)} loads`;
  const { line } = open;
  if (open.kind === 'comment') {
    return [
      {
        id: 'MEM-04',
        severity: 'warn',
        file,
        line,
        problem: `this <!-- comment is never closed, so ${hidden}.`,
        why: 'Claude Code reads no import in HTML that does not open with a closed comment.',
        fix: 'add --> where the comment ends.',
      },
    ];
  }
  const fence = shown(open.opening);
  return [
    {
      id: 'MEM-04',
      severity: 'warn',
      file,
      line,
      problem: `this ${fence} fence is never closed, so Claude Code reads the rest of the file as code and ${hidden}.`,
      why: 'an unclosed fence runs to the end of the file, and Claude Code skips imports inside code.',
      fix: `add a closing ${fence} line where the example ends.`,
    },
  ];
}

/** MEM-03 and MEM-04 for each file whose imports Claude Code may follow. */
export function placementFindings(context: CheckContext): Draft[] {
  return filesWithin(context, MAX_HOPS - 1).flatMap(({ path }) => [
    ...misplacedFindings(context, path),
    ...unclosedFindings(context, path),
  ]);
}
