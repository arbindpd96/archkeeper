import { isRecord, withoutBom } from '../../../core/text.js';
import { tokenValueKey } from './keys.js';

// Below the 500 levels and 100 references of the full reader, so nothing it refuses for its depth is taken here.
const MAX_DEPTH = 400;
const MAX_CHAIN = 20;

type Members = Readonly<Record<string, unknown>>;

interface Placed {
  readonly node: Members;
  readonly groupType: unknown;
}

interface Found {
  readonly type: unknown;
  readonly value: unknown;
}

const isTextOrAbsent = (value: unknown): boolean => value === undefined || typeof value === 'string';

/** Every key of a JSON value; NaN, which equals no count, when it nests too deep. */
function countKeys(value: unknown, depth = 0): number {
  if (typeof value !== 'object' || value === null) return 0;
  if (depth > MAX_DEPTH) return NaN;
  const items = Object.values(value);
  const own = Array.isArray(value) ? 0 : items.length;
  return items.reduce((sum: number, item) => sum + countKeys(item, depth + 1), own);
}

// JSON.parse drops all but the last of a key given twice, so the keys are counted in the text too.
function writtenKeys(text: string): number {
  let count = 0;
  for (const [, colon] of text.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"\s*(:?)/g)) count += colon === ':' ? 1 : 0;
  return count;
}

function isSound(node: Members): boolean {
  const { $type, $description, $deprecated, $extensions = {} } = node;
  return (
    [$type, $description].every(isTextOrAbsent) &&
    (typeof $deprecated === 'boolean' || isTextOrAbsent($deprecated)) &&
    isRecord($extensions) &&
    Object.keys(node).every((name) => /^\$(?!(?:root|ref|extends)$)/.test(name))
  );
}

/** Adds the tokens of a group and of the groups in it, by their path. */
function place(group: Members, path: string, typeAbove: unknown, found: Map<string, Placed>): void {
  // What a group inherits needs the full reader, so nothing in such a group is taken.
  if ('$extends' in group || '$ref' in group) return;
  const groupType = typeof group.$type === 'string' ? group.$type : typeAbove;
  for (const [name, node] of Object.entries(group)) {
    if (!isRecord(node) || !/^(?:\$root|(?!\$)[^{}.]*)$/.test(name)) continue;
    if ('$value' in node) {
      if (isSound(node)) found.set(path + name, { node, groupType });
    } else if (name !== '$root') place(node, `${path}${name}.`, groupType, found);
  }
}

const referenceIn = (value: unknown): string | undefined =>
  typeof value === 'string' ? /^\{([^{}]+)\}$/.exec(value)?.[1] : undefined;

/** The type and value of a token, through the tokens it stands for. */
function resolve(
  { node, groupType }: Placed,
  tokens: ReadonlyMap<string, Placed>,
  chain = 0,
): Found | undefined {
  const { $type: own, $value: value } = node;
  const name = referenceIn(value);
  if (name === undefined) return { type: own ?? groupType, value };
  const target = tokens.get(name);
  if (target === undefined || chain > MAX_CHAIN) return undefined;
  const found = resolve(target, tokens, chain + 1);
  return own === undefined || own === found?.type ? found : undefined;
}

/**
 * The names of a token file's colours, dimensions, durations and fonts by the key of their value, those that stand for
 * another token first. The full reader is built on an npm package, which no hook may hold (ADR-0015), so this one
 * reads less: it leaves out what a group inherits and `$ref`, and takes no token that the full reader refuses.
 */
export function tokensByValue(text: string): ReadonlyMap<string, readonly string[]> {
  const byValue = new Map<string, string[]>();
  const root: unknown = JSON.parse(withoutBom(text));
  if (!isRecord(root) || countKeys(root) !== writtenKeys(text)) return byValue;
  const tokens = new Map<string, Placed>();
  place(root, '', undefined, tokens);
  for (const [name, token] of tokens) {
    const found = resolve(token, tokens);
    const key = tokenValueKey(String(found?.type), found?.value);
    if (key === undefined) continue;
    const names = byValue.get(key) ?? [];
    if (referenceIn(token.node.$value) === undefined) names.push(name);
    else names.unshift(name);
    byValue.set(key, names);
  }
  return byValue;
}
