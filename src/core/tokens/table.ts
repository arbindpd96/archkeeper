import type { Brand } from '../brand.js';
import { shownPath } from '../inspect/shown.js';
import { writable } from '../map-seed.js';
import { markdownTable, measuredAsPrettier } from '../markdown-table.js';
import type { TemplateScope } from '../template.js';
import { isRecord } from '../text.js';
import { type DesignToken, readTokens, type TokenFile } from './read.js';

const MAX_ROWS = 200;
const MAX_NAMED = 10;
const MAX_CELL = 100;
// What ends a code span, a table cell or a comment, or starts an import.
const STRUCTURE = /[`|<>@]/;

function plain(character: string): string {
  if (!STRUCTURE.test(character) && measuredAsPrettier(character)) return character;
  return `\\u{${(character.codePointAt(0) ?? 0).toString(16)}}`;
}

/** Text of the token file as one code span that it cannot leave. */
function cell(text: string): string {
  const characters = Array.from(text);
  const cut = characters.length > MAX_CELL ? '…' : '';
  return `\`${characters.slice(0, MAX_CELL).map(plain).join('')}${cut}\``;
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
  return [cell(shownPath(path)), type, cell(valueText(value))];
}

// Render refuses a whole run over a block marker or a likely secret, and a design file must not be able to stop one.
function isWritable(row: readonly string[], brand: Brand): boolean {
  return writable([], row.join(' | '), brand);
}

function tableLines(tokens: readonly DesignToken[], brand: Brand): string[] {
  const rows = tokens
    .slice(0, MAX_ROWS)
    .map(rowOf)
    .filter((row) => isWritable(row, brand));
  const more = tokens.length - rows.length;
  if (more > 0) rows.push([`… and ${String(more)} more, not shown`, '', '']);
  return rows.length === 0 ? ['No tokens yet.'] : markdownTable([['Token', 'Type', 'Value'], ...rows]);
}

function reason({ binName }: Brand): string {
  return `\`${binName} tokens validate\` says why.`;
}

function notUnderstood({ tokens, misread, problems }: TokenFile, brand: Brand): string[] {
  const failed = Array.from(misread.keys(), (path) => shownPath(path));
  const known = new Set([...failed, ...tokens.map(({ path }) => shownPath(path))]);
  const elsewhere = new Set(problems.map(({ path }) => path).filter((path) => !known.has(path)));
  const names = [...failed, ...elsewhere];
  if (names.length === 0) return [];
  const listed = names
    .slice(0, MAX_NAMED)
    .map(cell)
    .filter((name) => isWritable([name], brand));
  if (listed.length < names.length) listed.push('…');
  return ['', `Not understood (${String(names.length)}): ${listed.join(', ')}. ${reason(brand)}`];
}

/**
 * The template value `design.tokens`: the table of the tokens that pass the check, and how many do not, by name and
 * never with a value. Every text of the token file, which may come from anyone, is escaped, cut and in a code span.
 */
export function designValues(text: string, brand: Brand): TemplateScope {
  const file = readTokens(text);
  const tokens = file.ok
    ? [...tableLines(file.tokens, brand), ...notUnderstood(file, brand)]
    : [`The token file cannot be read. ${reason(brand)}`];
  return { design: { tokens } };
}
