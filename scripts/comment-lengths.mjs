const MAX_LINES = 3;
const MAX_WORDS = 25;
const TRACKED_MARKER = /\b(?:TODO|FIXME|HACK|XXX)\(#\d+\)/gi;
const ISSUE = /(?<![\w&])#\d{1,5}\b/;
const DATE = /\b20\d\d-\d\d-\d\d\b/;
const WEB_ADDRESS = /\bhttps?:\/\/\S+/g;
const SENTENCE_BREAK = /(?<=[.!?][)"'\]]?)\s+(?=[\p{Lu}\d`"'([])/u;
const TAG_OR_LIST_ITEM = /^(?:@\w|[-*]\s|\d+[.)]\s)/;

/** Joins neighbouring `//` comments into one block; every block comment stays a block of its own. */
function blocksOf(comments) {
  const blocks = [];
  for (const { line, isLine, body } of comments) {
    const lines = body.map((text) => text.trim());
    const last = blocks.at(-1);
    if (isLine && last?.isLine && last.endLine + 1 === line) {
      last.lines.push(...lines);
      last.endLine = line;
    } else {
      blocks.push({ line, endLine: line, isLine, lines });
    }
  }
  return blocks;
}

/** Joins lines into running text, and starts a new one after an empty line and at each JSDoc tag and list item. */
function paragraphsOf(lines) {
  const paragraphs = [''];
  for (const line of lines) {
    if (line === '' || TAG_OR_LIST_ITEM.test(line)) paragraphs.push(line);
    else paragraphs.push(`${paragraphs.pop()} ${line}`);
  }
  return paragraphs;
}

/** Replaces each code span and link with one word. */
const withoutCode = (text) => text.replace(/`[^`]*`/g, 'CODE').replace(/\{@link [^}]*\}/g, 'LINK');

const wordCount = (sentence) => sentence.split(/\s+/).filter((word) => /[\p{L}\d]/u.test(word)).length;

/** Lists what one block breaks of the limits in CONTRIBUTING.md, "Comments". */
function blockProblems(lines) {
  const paragraphs = paragraphsOf(lines).map(withoutCode);
  const longest = Math.max(0, ...paragraphs.flatMap((text) => text.split(SENTENCE_BREAK)).map(wordCount));
  const prose = paragraphs.join('\n').replace(WEB_ADDRESS, '').replace(TRACKED_MARKER, '');
  const textLines = lines.filter((line) => line !== '').length;
  const problems = [];
  if (textLines > MAX_LINES) {
    problems.push(`comment of ${textLines} lines (max ${MAX_LINES}); move the rest into docs/`);
  }
  if (longest > MAX_WORDS) problems.push(`sentence of ${longest} words (max ${MAX_WORDS}); split it`);
  if (ISSUE.test(prose)) problems.push('issue number outside TODO(#12); git blame leads there');
  if (DATE.test(prose)) {
    problems.push('date in a comment; git blame has it, and the day of a check goes in a code span');
  }
  return problems;
}

/**
 * Lists the comments that are too long or name an issue or a date, as `{ line, problem }`.
 * Takes a file's comments in order, without tool directives: each its first line, its text lines and whether it is a `//`.
 */
export function lengthProblems(comments) {
  return blocksOf(comments).flatMap(({ line, lines }) =>
    blockProblems(lines).map((problem) => ({ line, problem })),
  );
}
