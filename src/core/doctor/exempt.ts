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
const GONE = words('remove|deleted?|moved|renamed');
/** Words that say a name is an example or need not be there. */
const OPTIONAL = words('optional|e\\.g|for example|if (?:it |they )?(?:exists?|present)');
/**
 * Words that may be about something else in their sentence, or that say it names an example or what comes to be, so
 * what it names is still worth a note.
 */
const UNSURE = words("not|no|cannot|[a-z]+n['’]t|like|such as|copy|name|rename");
/** Words that forbid what follows them in their clause. */
const NOT = words("not|cannot|[a-z]+n['’]t");
/** A clause that asks for what follows it, as in "Avoid mistakes: run X" or "Run X; it will check the types". */
const ASKED =
  /(?:^[\s>#*+-]*|[,:]\s+|\b(?:then|and|please|first|always|must|should)\s+)(?:run|read|see|use|open|follow)\s+(?:the\s+)?(?:\[[^\]]*\]\(|[`"'*_(]*)$/i;
/** Words that turn a sentence round: "do not commit before X passes" and "do not forget X" ask for X. */
const TURNED = words('before|until|without|unless|forget|skip');
/** The end of a sentence, a paragraph, a list item, a heading or a table row. */
const BREAK =
  /(?<!\b(?:e\.g|i\.e|etc|vs))[.!?;]["'*_)]*\s|\n[ \t]*\n|\n[ \t]*(?:[-*+]|\d{1,9}[.)]|#{1,6})\s|\n[ \t]*\|/;
/** How far around a path its sentence is read, so that one very long line stays quick. */
const REACH = 300;

function sentenceAround(text: string, { from, to }: Span): readonly [before: string, after: string] {
  const before =
    text
      .slice(Math.max(0, from - REACH), from)
      .split(BREAK)
      .at(-1) ?? '';
  const [after = ''] = text.slice(to, to + REACH).split(BREAK, 1);
  return [before, after];
}

/** Whether a "not" before a place in a text is about it, as in "do not use X", and not in "if it does not work, use X". */
export function followsNot(text: string, place: Span): boolean {
  const [before] = sentenceAround(text, place);
  return !TURNED.test(before) && NOT.test(before.split(/[,:]\s/).at(-1) ?? '');
}

/** What to say of something missing that a text names: nothing, a note at most, or what the check found. */
export type Exemption = 'silent' | 'note' | undefined;

/** Whether a line of a text, or the sentence around a place in it, is about what must not be there or is not there. */
export function exemptIn(text: string): (line: number, place?: Span) => Exemption {
  const lines = text.split('\n');
  const onLine = memo((line) => ON_LINE.test(lines[Number(line) - 1] ?? ''));
  return (line, place) => {
    const [before, after] = place === undefined ? ['', ''] : sentenceAround(text, place);
    const sentence = `${before} ${after}`;
    const isPlanned = onLine(String(line)) || ON_LINE.test(sentence);
    if (TURNED.test(sentence)) return isPlanned ? 'note' : undefined;
    if (OPTIONAL.test(sentence)) return 'silent';
    if (isPlanned || GONE.test(sentence)) return ASKED.test(before) ? 'note' : 'silent';
    return UNSURE.test(sentence) ? 'note' : undefined;
  };
}
