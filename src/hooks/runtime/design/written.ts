/** A fixed value in a text; two ways to write one value share its key. */
export interface WrittenValue {
  readonly key: string;
  readonly text: string;
  readonly index: number;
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

type Groups = readonly (string | undefined)[];

function keyOf([, hex, space, inside = '', amount, unit = '', font = '']: Groups): string {
  if (hex !== undefined) return hexKey(hex);
  if (space !== undefined) return colorKey(space.toLowerCase(), inside);
  if (unit === 's') return `${String(Math.round(Number(amount) * 1000))}ms`;
  if (amount !== undefined) return String(Number(amount)) + unit;
  // Without its quotes, and the bracket or brace of a list or an expression around it.
  const name = font.replace(/["'`[{]/g, '').replaceAll('_', ' ');
  return `font ${name.trim().toLowerCase()}`;
}

/**
 * The fixed colours, sizes, durations and fonts of a style sheet or component, in their order. Every pattern reads a
 * run once, so a long text takes linear time.
 */
export function writtenValues(source: string): WrittenValue[] {
  // Comments, the text between two tags, the fallback of a variable that is in use, and the declaration of a CSS, SCSS
  // or Less variable, which is where a token's own value is written. Line breaks stay, so a value keeps its line.
  const text = source.replace(
    /\/\*[^]*?(?:\*\/|$)|<!--[^]*?(?:-->|$)|(?<![:\w"'(])\/\/[^\n]*|>[^<>{}=;]*(?=<)|,(?<=var\(\s{0,9}--[\w-]{1,99}\s{0,9},)(?:[^(){};]|\([^()]*\))*|(?<![\w&$@-])(?:--|\$|@)[\w-]+["']?\s*:[^;{}\n]*/g,
    (run) => run.replace(/[^\n]/g, ' '),
  );
  // A hex colour, a colour function with what is inside it, a number with its unit, or a font.
  const values = text.matchAll(
    /(?<![\w&#$.-]|\/(?=#))(?:#((?:[\da-f]{2}){3,4}|[\da-f]{3,4})(?![\w-])|(rgb|hsl)a?\(([^()]{1,99})\)|(\d{1,6}(?:\.\d{1,6})?|\.\d{1,6})(px|rem|ms|s)(?![\w%-])|font(?:-?family["']?\s{0,9}[:=]\s{0,9}|-\[)([^;,}\]\n]{1,200})\]?)/gi,
  );
  return [...values].map((match) => ({ key: keyOf(match), text: match[0], index: match.index }));
}
