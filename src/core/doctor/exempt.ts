import type { Span } from '../token-places.js';
import { memo } from './memo.js';

// No letter, `/`, `-` or backtick beside a word, or it would be part of a path or a command.
function words(source: string): RegExp {
  return new RegExp(`(?<![a-z0-9/\`-])(?:${source})(?![a-z0-9/\`-])`, 'i');
}

const PLANNED = 'never|avoid|removed|created?|creates|generated?|generates|will|planned';
/** Words that exempt their whole line, as #42 lists them. */
const ON_LINE = words(PLANNED);
/** Words so common that they exempt only the sentence they are in. */
const IN_SENTENCE = words(
  `${PLANNED}|not|no|cannot|[a-z]+n['’]t|remove|deleted?|moved|renamed|optional|e\\.g|for example|if (?:it |they )?(?:exists?|present)`,
);
/** The end of a sentence, a paragraph, a list item, a heading or a table row. */
const BREAK =
  /(?<!\b(?:e\.g|i\.e|etc|vs))[.!?;]["'*_)]*\s|\n[ \t]*\n|\n[ \t]*(?:[-*+]|\d{1,9}[.)]|#{1,6})\s|\n[ \t]*\|/;
/** How far around a path its sentence is read, so that one very long line stays quick. */
const REACH = 300;

function sentenceAround(text: string, { from, to }: Span): string {
  const before =
    text
      .slice(Math.max(0, from - REACH), from)
      .split(BREAK)
      .at(-1) ?? '';
  const [after = ''] = text.slice(to, to + REACH).split(BREAK, 1);
  return `${before} ${after}`;
}

/** Whether a line of a text, or the sentence around a place in it, is about what must not be there or is not there. */
export function exemptIn(text: string): (line: number, place?: Span) => boolean {
  const lines = text.split('\n');
  const onLine = memo((line) => ON_LINE.test(lines[Number(line) - 1] ?? ''));
  return (line, place) =>
    onLine(String(line)) || (place !== undefined && IN_SENTENCE.test(sentenceAround(text, place)));
}
