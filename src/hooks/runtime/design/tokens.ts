import { isRecord, withoutBom } from '../../../core/text.js';
import { useOfToken } from './fits.js';
import { writtenValues } from './written.js';

type Members = Readonly<Record<string, unknown>>;

interface Token {
  readonly ownType: unknown;
  readonly typed: readonly unknown[];
  readonly reference: string | undefined;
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

function tokenOf({ $type: ownType, $value: value }: Members, groupType: unknown): Token {
  const reference = /^\{([^{}]+)\}$/.exec(typeof value === 'string' ? value : '')?.[1];
  return { ownType, typed: [ownType ?? groupType, value], reference };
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
      if (isSound) found.set(path + name, tokenOf(node, groupType));
    } else if (name !== '$root') place(node, `${path}${name}.`, groupType, found);
  }
}

const NOTHING: readonly unknown[] = [];

/**
 * The type and value of a token, through the tokens it stands for: 20 at most, where the full reader takes 100. Tokens
 * that stand for the same one get the same array.
 */
function resolve(
  token: Token | undefined,
  tokens: ReadonlyMap<string, Token>,
  chain = 0,
): readonly unknown[] {
  if (token === undefined || chain > 20) return NOTHING;
  const { ownType, typed, reference } = token;
  if (reference === undefined) return typed;
  const found = resolve(tokens.get(reference), tokens, chain + 1);
  return ownType === undefined || ownType === found[0] ? found : NOTHING;
}

/** The key of a token's value; empty without one, or for a value nobody needs a hint for. */
function hintKey(typed: readonly unknown[]): string {
  const key = writtenValues(cssOf(typed))[0]?.key ?? '';
  // Black, white, what nobody sees, 0, a hairline or a generic font.
  const isCommon =
    /^(?:rgb (0|255) \1 \1 255|hsl .* (?:0|100) 255|[rh].* 0|0\D+|1px|font (?:(?:sans-)?serif|monospace|system-ui))$/.test(
      key,
    );
  return isCommon ? '' : key;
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
  // One value may have thousands of names, so its key is worked out once.
  const keys = new Map<readonly unknown[], string>();
  for (const [name, token] of tokens) {
    // Claude reads the names as context, and anyone may have written them: a sentence is no name.
    if (!/^[\w.-]{1,80}$/.test(name)) continue;
    const typed = resolve(token, tokens);
    const key = keys.get(typed) ?? hintKey(typed);
    keys.set(typed, key);
    if (key !== '') byValue.set(key, withName(byValue.get(key), name));
  }
  return byValue;
}
