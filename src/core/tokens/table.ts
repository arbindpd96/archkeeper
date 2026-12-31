import type { Brand } from '../brand.js';
import type { SkillSource } from '../config-schema.js';
import { shownPath } from '../inspect/shown.js';
import { writable } from '../map-seed.js';
import { markdownTable, measuredAsPrettier } from '../markdown-table.js';
import { skillCommand } from '../skill-delivery.js';
import type { TemplateScope } from '../template.js';
import { isRecord } from '../text.js';
import { type DesignToken, readTokens, type TokenFile } from './read.js';

const MAX_ROWS = 200;
const MAX_NAMED = 10;
const MAX_CELL = 100;
// Every row is as wide as the longest value.
const MAX_VALUE = 50;
// What ends a code span, a table cell or a comment, or starts an import.
const STRUCTURE = /[`|<>@]/;
const PROSE_WORDS = 5;
// Design tools put it between the groups of a name, as in `Brand / Blue / 500`.
const GROUP_SIGN = '/';
// What stands between two words, also in a text that is escaped already.
const WORD_GAP = /(?:[\s\p{Z}\p{C}\p{DI}\u2800]|\\[bfnrt]|\\u[0-9a-f]{4})+/u;

/** A whole token file with one token in the form the check accepts, which refuses `"8px"` as a value. */
export const EXAMPLE_TOKENS =
  '{ "space": { "small": { "$type": "dimension", "$value": { "value": 8, "unit": "px" } } } }';

function plain(character: string): string {
  if (!STRUCTURE.test(character) && measuredAsPrettier(character)) return character;
  return `\\u{${(character.codePointAt(0) ?? 0).toString(16)}}`;
}

/** Text of the token file as one code span that it cannot leave, cut by its escaped length and never inside an escape. */
function cell(text: string, max = MAX_CELL): string {
  let shown = '';
  for (const character of text) {
    const next = plain(character);
    if (shown.length + next.length > max) return `\`${shown}…\``;
    shown += next;
  }
  return `\`${shown}\``;
}

// An agent reads the table, and a text this long can be a sentence that tells it what to do. A list of fonts has many
// words of its own, so each text of a value counts alone.
function isProse(part: unknown): boolean {
  if (typeof part !== 'string') return Object.entries(part ?? {}).some((pair) => pair.some(isProse));
  return part.split(WORD_GAP).filter((word) => word !== '' && word !== GROUP_SIGN).length >= PROSE_WORDS;
}

function colorText(space: unknown, components: readonly unknown[], alpha: unknown): string {
  const isHex = space === 'srgb' && components.every((one) => typeof one === 'number');
  const hex = components.map((one) =>
    Math.round(Number(one) * 255)
      .toString(16)
      .padStart(2, '0'),
  );
  const text = isHex ? `#${hex.join('')}` : [space, ...components].join(' ');
  return typeof alpha === 'number' && alpha !== 1 ? `${text} / ${String(alpha)}` : text;
}

function valueText(value: unknown): string {
  if (Array.isArray(value)) return value.map(valueText).join(', ');
  if (!isRecord(value)) return typeof value === 'string' ? shownPath(value) : String(value);
  const { colorSpace, components, alpha, unit } = value;
  if (Array.isArray(components)) return colorText(colorSpace, components, alpha);
  if (unit !== undefined) return [value.value, unit].join('');
  return Object.entries(value)
    .map(([name, part]) => `${name} ${valueText(part)}`)
    .join('; ');
}

function rowOf({ path, type, value }: DesignToken): string[] {
  return [cell(shownPath(path)), type, cell(valueText(value), MAX_VALUE)];
}

// Render refuses a whole run over a block marker or a likely secret, and a design file must not be able to stop one.
function isWritable(row: readonly string[], brand: Brand): boolean {
  return writable([], row.join(' | '), brand);
}

function tableLines(tokens: readonly DesignToken[], brand: Brand): string[] {
  const rows = tokens
    .slice(0, MAX_ROWS)
    .filter(({ path, value }) => !isProse(path) && !isProse(value))
    .map(rowOf)
    .filter((row) => isWritable(row, brand));
  const more = tokens.length - rows.length;
  if (more > 0) rows.push([`… and ${String(more)} more, not shown`, '', '']);
  return rows.length === 0 ? ['No tokens yet.'] : markdownTable([['Token', 'Type', 'Value'], ...rows]);
}

/** Whether a token file says nothing yet: it holds no token, and nothing that fails the check either. */
export function isEmptyDesign({ tokens, misread, problems }: TokenFile): boolean {
  return tokens.length + misread.size + problems.length === 0;
}

function firstSteps(command: string, { npmName }: Brand): string {
  const byHand = `by hand, save that file with a first token as its whole text, such as \`${EXAMPLE_TOKENS}\`, then run \`npx ${npmName} update\``;
  return `No tokens yet. To start, run \`${command}\` in Claude Code with an export of your design tool, or, ${byHand}. Until then, write values as the project does.`;
}

function reason({ binName }: Brand): string {
  return `\`${binName} tokens validate\` says why.`;
}

function notUnderstood({ tokens, misread, problems }: TokenFile, brand: Brand): string[] {
  const failed = Array.from(misread.keys(), (path) => ({ path, shown: shownPath(path) }));
  const known = new Set([...failed.map(({ shown }) => shown), ...tokens.map(({ path }) => shownPath(path))]);
  const elsewhere = new Set(problems.map(({ path }) => path).filter((path) => !known.has(path)));
  const names = [...failed, ...Array.from(elsewhere, (path) => ({ path, shown: path }))];
  if (names.length === 0) return [];
  const listed = names
    .slice(0, MAX_NAMED)
    .filter(({ path }) => !isProse(path))
    .map(({ shown }) => cell(shown))
    .filter((name) => isWritable([name], brand));
  if (listed.length < names.length) listed.push('…');
  return ['', `Not understood (${String(names.length)}): ${listed.join(', ')}. ${reason(brand)}`];
}

/**
 * The template value `design.tokens`: the table of the tokens that pass the check, and how many do not, by name and
 * never with a value. Every text of the token file, which may come from anyone, is escaped, cut and in a code span, and
 * one of five words or more is only counted. An empty file gets the first steps instead.
 */
export function designValues(text: string, brand: Brand, skills: SkillSource = 'local'): TemplateScope {
  return { design: { tokens: designLines(text, brand, skills) } };
}

function designLines(text: string, brand: Brand, skills: SkillSource): string[] {
  const file = readTokens(text);
  if (!file.ok) return [`The token file cannot be read. ${reason(brand)}`];
  if (isEmptyDesign(file)) return [firstSteps(skillCommand('sync-design', skills, brand), brand)];
  return [...tableLines(file.tokens, brand), ...notUnderstood(file, brand)];
}
