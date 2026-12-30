import { colorKey, fontKey, measureKey } from './keys.js';

/** A fixed value in a text. */
export interface WrittenValue {
  readonly key: string;
  readonly text: string;
  readonly index: number;
}

// What holds no value that a token could replace: comments, the text between two tags, and the declaration of a CSS,
// SCSS or Less variable, which is where a token's own value is written. Each run is read once, so this stays linear.
const NOT_VALUES = [
  /\/\*[\s\S]*?(?:\*\/|$)/g,
  /<!--[\s\S]*?(?:-->|$)/g,
  /(?<![:\w"'(])\/\/[^\n]*/g,
  />[^<>{}=;]*(?=<)/g,
  /(?<![\w&$@-])(?:--|\$|@)[\w-]+["']?\s*:[^;{}\n]*/g,
];

const HEX = /(?<![\w&#/-])#([\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})(?![\w-])/gi;
const COLOR_FUNCTION = /(?<![\w-])(rgb|hsl|oklch|color)a?\(([^()]{1,80})\)/gi;
const MEASURE = /(?<![\w.#$-])(\d{1,6}(?:\.\d{1,6})?|\.\d{1,6})(px|rem|ms|s)(?![\w%-])/gi;
const FONT =
  /(?<![\w-])font-?family["']?\s{0,9}[:=]\s{0,9}([^;,}\n]{1,200})|(?<=\bfont-\[)([^\],\n]{1,200})/gi;

// Line breaks stay, so a value keeps its line.
const blanked = (text: string): string => text.replace(/[^\n]/g, ' ');

function hexKey(digits: string): string | undefined {
  const full = digits.length < 6 ? digits.replace(/./g, '$&$&') : digits;
  const [red, green, blue, alpha = 1] = (full.match(/../g) ?? []).map((pair) => parseInt(pair, 16) / 255);
  return colorKey('srgb', [red ?? 0, green ?? 0, blue ?? 0], alpha);
}

// What 100% stands for where the token format does not count to 1: in HSL, and as the chroma of OKLCH.
const WHOLE: Readonly<Record<string, number>> = { hsl1: 100, hsl2: 100, oklch1: 0.4 };

/** A component as the token format counts it, where `rgb()` goes to 1 and not to 255. */
function componentOf(word: string, name: string, index: number): number {
  const [, digits, unit] = /^([+-]?(?:\d+\.?\d*|\.\d+))(%|deg)?$/.exec(word === 'none' ? '0' : word) ?? [];
  const value = Number(digits);
  if (unit === '%') return (value * (WHOLE[`${name}${String(index)}`] ?? 1)) / 100;
  return name === 'rgb' && index < 3 ? value / 255 : value;
}

function functionKey(written: string, inside: string): string | undefined {
  const name = written.toLowerCase();
  const words = inside
    .toLowerCase()
    .split(/[\s,/_]+/)
    .filter((word) => word !== '');
  const space = name === 'color' ? words.shift() : name;
  if (space === undefined || words.length < 3 || words.length > 4) return undefined;
  const [first = 0, second = 0, third = 0, alpha = 1] = words.map((word, at) => componentOf(word, name, at));
  return colorKey(space === 'rgb' ? 'srgb' : space, [first, second, third], alpha);
}

// Quotes, and the bracket or brace of a list or an expression around the name.
const plainFont = (name: string): string => name.replace(/["'`[\]{]/g, '').replaceAll('_', ' ');

/** The fixed colours, sizes, durations and fonts of a style sheet or component, in their order. */
export function writtenValues(source: string): WrittenValue[] {
  const text = NOT_VALUES.reduce((rest, pattern) => rest.replace(pattern, blanked), source);
  const found: WrittenValue[] = [];
  const add = (pattern: RegExp, keyOf: (match: RegExpExecArray) => string | undefined): void => {
    for (const match of text.matchAll(pattern)) {
      const key = keyOf(match);
      if (key !== undefined) found.push({ key, text: match[0], index: match.index });
    }
  };
  add(HEX, ([, digits = '']) => hexKey(digits));
  add(COLOR_FUNCTION, ([, name = '', inside = '']) => functionKey(name, inside));
  add(MEASURE, ([, value, unit = '']) => measureKey(Number(value), unit.toLowerCase()));
  add(FONT, ([, declared, utility]) => fontKey(plainFont(declared ?? utility ?? '')));
  return found.sort((left, right) => left.index - right.index);
}
