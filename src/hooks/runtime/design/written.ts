/** A fixed value in a text; two ways to write one value share its key. */
export interface WrittenValue {
  readonly key: string;
  readonly text: string;
  readonly index: number;
  /** The property, attribute, constant or Tailwind class it belongs to: `gap:`, `fill=`, `size =`, `p-[`; or ''. */
  readonly property: string;
}

function hexKey(hex: string): string {
  const pairs = (hex.length < 6 ? hex.replace(/./g, '$&$&') : hex).match(/../g) ?? [];
  return ['rgb', ...pairs.map((pair) => parseInt(pair, 16)), 255].slice(0, 5).join(' ');
}

// In whole numbers, the alpha up to 255 too. HSL is not converted: it seldom gives the very bytes of a hex colour.
function colorKey(space: string, inside: string): string {
  const numbers = (inside.match(/[^\s,/_]+/g) ?? []).map((word, at) => {
    const [, digits, percent] = /^(\d*\.?\d+)(?:(%)|deg)?$/.exec(word) ?? [];
    const whole = at === 3 ? 255 : 1;
    const share = at === 3 || space === 'rgb' ? 2.55 : 1;
    return Math.round(Number(digits) * (percent === undefined ? whole : share));
  });
  return [space, ...numbers, 255].slice(0, 5).join(' ');
}

type Groups = Readonly<Record<string, string | undefined>>;

function keyOf({ hex, space, inside = '', amount, unit = '', font = '' }: Groups): string {
  if (hex !== undefined) return hexKey(hex);
  if (space !== undefined) return colorKey(space.toLowerCase(), inside);
  if (unit === 's') return `${String(Math.round(Number(amount) * 1000))}ms`;
  if (amount !== undefined) return String(Number(amount)) + unit;
  // Without its quotes, and the bracket or brace of a list or an expression around it.
  const name = font.replace(/["'`[{]/g, '').replaceAll('_', ' ');
  return `font ${name.trim().toLowerCase()}`;
}

// Comments, the text between two tags, the fallback of a variable that is in use, and the declaration of a CSS, SCSS
// or Less variable, which is where a token's own value is written: up to the end of its line, or of a Less map or
// brackets three deep that go on over lines.
const COMMENT = String.raw`/\*[^]*?(?:\*/|$)|<!--[^]*?(?:-->|$)|(?<![:\w"'(])//[^\n]*`;
const TEXT_BETWEEN_TAGS = '>[^<>{}=;]*(?=<)';
const FALLBACK = String.raw`,(?<=var\(\s{0,9}--[\w-]{1,99}\s{0,9},)(?:[^(){};]|\([^()]*\))*`;
const LESS_MAP = String.raw`@[\w-]+\s*:\s*\{[^{}]*\}`;
const BRACKETS = String.raw`\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)`;
const VARIABLE = String.raw`(?:--|\$|@)[\w-]+["']?\s*:(?:[^;{}\n()]*${BRACKETS})*[^;{}\n]*`;
const DECLARATION = String.raw`(?<![\w&$@-])(?:${LESS_MAP}|${VARIABLE})`;
const IGNORED = new RegExp(`${COMMENT}|${TEXT_BETWEEN_TAGS}|${FALLBACK}|${DECLARATION}`, 'g');

// A hex colour, a colour function with what is inside it, a number with its unit, or a font. Then the name of a
// property and its sign, and the end of one.
const HEX = String.raw`#(?<hex>(?:[\da-f]{2}){3,4}|[\da-f]{3,4})(?![\w-])`;
const COLOR = String.raw`(?<space>rgb|hsl)a?\((?<inside>[^()]{1,99})\)`;
const AMOUNT = String.raw`(?<amount>\d{1,6}(?:\.\d{1,6})?|\.\d{1,6})(?<unit>px|rem|ms|s)(?![\w%-])`;
const FONT = String.raw`font(?:-?family["']?\s{0,9}[:=]\s{0,9}|-\[)(?<font>[^;,}\]\n]{1,200})\]?`;
const PROPERTY = String.raw`(?<name>[a-z][\w-]{0,50})(?:["']?\s{0,9}(?<sign>[:=])(?![=>])|(?<=-)\[)`;
const FOUND = new RegExp(
  String.raw`(?<![\w&#$.-]|/(?=#))(?:${HEX}|${COLOR}|${AMOUNT}|${FONT}|${PROPERTY})|[;}]`,
  'gi',
);

/**
 * The fixed colours, sizes, durations and fonts of a style sheet or component, in their order. Every pattern reads a
 * run once, so a long text takes linear time.
 */
export function writtenValues(source: string): WrittenValue[] {
  // Line breaks stay, so a value keeps its line.
  const text = source.replace(IGNORED, (run) => run.replace(/[^\n]/g, ' '));
  let property = '';
  return [...text.matchAll(FOUND)].flatMap((match) => {
    const [run] = match;
    const groups: Groups = match.groups ?? {};
    const { name, sign = '[' } = groups;
    if (name !== undefined) property = name + (/\s=$/.test(run) ? ' =' : sign);
    else if (/^[;}]/.test(run)) property = '';
    else {
      // The size after a slash in `font: 14px/24px` is a line height.
      const isLineHeight =
        /^font:/i.test(property) && /\/\s*$/.test(text.slice(match.index - 3, match.index));
      return [
        {
          key: keyOf(groups),
          text: run,
          index: match.index,
          property: isLineHeight ? 'line-height:' : property,
        },
      ];
    }
    return [];
  });
}
