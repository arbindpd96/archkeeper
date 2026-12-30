import { isRecord, withoutBom } from '../../../core/text.js';
import { useOfToken } from './fits.js';
import { writtenValues } from './written.js';

type Members = Readonly<Record<string, unknown>>;

interface Token {
  readonly node: Members;
  readonly groupType: unknown;
}

const STRINGS = /"[^"\\]*(?:\\.[^"\\]*)*"/g;

// JSON.parse drops all but the last of a key given twice, which leaves fewer colons than the text has.
function colons(json: string): number {
  return json.replace(STRINGS, '').split(':').length;
}

// The full reader refuses a file that has a name of more than 1,000 characters.
function hasLongText(json: string): boolean {
  return (json.match(STRINGS) ?? []).some((one) => one.length > 1001);
}

function colorCss({ colorSpace, components, alpha = 1, hex = '#000000', ...rest }: Members): string {
  // Anything else reads as 999, which is too much for every component.
  const [, list = '999'] =
    /^\["(?:srgb|hsl)",\[([\d.]+,[\d.]+,[\d.]+)\],(?:0|1|0\.\d+),"#[\da-fA-F]{6}",\{\}\]$/.exec(
      JSON.stringify([colorSpace, components, alpha, hex, rest]),
    ) ?? [];
  // The format takes a hue up to 360, and not 360 itself.
  const [name, scale, ...most] =
    colorSpace === 'hsl' ? (['hsl', 1, 359.999, 100, 100] as const) : (['rgb', 255, 1, 1, 1] as const);
  const numbers = list.split(',').map(Number);
  const isValid = numbers.every((one, at) => one <= Number(most[at]));
  return isValid ? `${name}(${numbers.map((one) => one * scale).join(' ')} ${String(alpha)})` : '';
}

/** A token's value as a style sheet writes it; without a value when it is broken, or of a type that gets no hint. */
export function cssOf([type, given]: readonly unknown[]): string {
  if (type === 'fontFamily') {
    // One name or a list, and in either only the first name counts.
    const names = /^\[?"([^"{}\\,]+)(?:,[^"{}\\]*)?"(?:,"[^"{}\\]*")*\]?$/.exec(JSON.stringify(given));
    return `font-family:${names?.[1] ?? ''}`;
  }
  if (!isRecord(given)) return '';
  if (type === 'color') return colorCss(given);
  const { value, unit, ...rest } = given;
  const shape = JSON.stringify([type, unit, value, rest]);
  const isValid = /^\["(?:dimension","(?:px|rem)|duration","m?s)",[\d.]+,\{\}\]$/.test(shape);
  return isValid ? String(value) + String(unit) : '';
}

/** Adds the tokens of a group and of the groups in it, by their path. */
function place(group: Members, path: string, typeAbove: unknown, found: Map<string, Token>): void {
  // What a group inherits needs the full reader. A long path would be copied for each token under it.
  if (path.length > 200 || ['$extends', '$ref'].some((key) => key in group)) return;
  const groupType = typeof group.$type === 'string' ? group.$type : typeAbove;
  for (const [name, node] of Object.entries(group)) {
    if (!isRecord(node) || !/^(?:\$root|(?!\$)[^{}.]*)$/.test(name)) continue;
    if ('$value' in node) {
      // Each name with its value as JSON, a short one: thousands of tokens may stand for it. A deprecated token is left
      // out, as nobody should be sent to it.
      const isSound = Object.entries(node).every(([key, value]) =>
        /^\$(?:value .{1,500}$|(?:type|description) "|extensions \{)/.test(`${key} ${JSON.stringify(value)}`),
      );
      if (isSound) found.set(path + name, { node, groupType });
    } else if (name !== '$root') place(node, `${path}${name}.`, groupType, found);
  }
}

/** The type and value of a token, through the tokens it stands for: 20 at most, where the full reader takes 100. */
function resolve(
  token: Token | undefined,
  tokens: ReadonlyMap<string, Token>,
  chain = 0,
): readonly unknown[] {
  if (token === undefined || chain > 20) return [];
  const { $type: own, $value: value } = token.node;
  const name = /^\{([^{}]+)\}$/.exec(typeof value === 'string' ? value : '')?.[1];
  if (name === undefined) return [own ?? token.groupType, value];
  const found = resolve(tokens.get(name), tokens, chain + 1);
  return own === undefined || own === found[0] ? found : [];
}

// Three names of one value and one use are enough to say.
function withName(known: string[] | undefined, name: string): string[] {
  const names = known ?? [];
  const alike = names.filter((other) => useOfToken(other) === useOfToken(name));
  return alike.length < 3 ? [...names, name] : names;
}

/**
 * The names of a token file's colours in sRGB and HSL, dimensions, durations and fonts by the key of their value. The
 * full reader is built on an npm package, which no hook may hold (ADR-0015), so this one reads less: it leaves out what
 * a group inherits and `$ref`, and takes no token that the full reader refuses.
 */
export function tokensByValue(text: string): ReadonlyMap<string, readonly string[]> {
  const byValue = new Map<string, string[]>();
  const root: unknown = JSON.parse(withoutBom(text));
  const again = JSON.stringify(root);
  if (!isRecord(root) || hasLongText(again) || colons(again) !== colons(text)) return byValue;
  const tokens = new Map<string, Token>();
  place(root, '', undefined, tokens);
  for (const [name, token] of tokens) {
    // Claude reads the names as context, and anyone may have written them: a sentence is no name.
    if (!/^[\w.-]+$/.test(name)) continue;
    const key = writtenValues(cssOf(resolve(token, tokens)))[0]?.key ?? '';
    // Nobody needs a hint for black, white, what nobody sees, 0, a hairline or a generic font.
    const isCommon =
      /^(?:|rgb (0|255) \1 \1 255|hsl .* (?:0|100) 255|[rh].* 0|0\D+|1px|font (?:(?:sans-)?serif|monospace|system-ui))$/.test(
        key,
      );
    if (!isCommon) byValue.set(key, withName(byValue.get(key), name));
  }
  return byValue;
}
