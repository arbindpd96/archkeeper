import type { Node } from 'jsonc-parser';
import { entriesOf, itemsOf, valueAt } from '../inspect/json-nodes.js';
import { shownPath } from '../inspect/shown.js';
import { Misread, mustBe } from './misread.js';

/**
 * Reads the value at a node, or the one it refers to. A `type` allows a reference to a token of that type; `shape`
 * says what the value must be, by default that of the type.
 */
export type ReadValue = (node: Node, type: string | undefined, shape?: Shape) => unknown;

/** Checks one value and returns it with its references resolved; throws {@link Misread}. */
export type Shape = (node: Node, read: ReadValue) => unknown;

type Fields = Readonly<Record<string, Shape>>;

const scalar =
  (needed: string, accepts: (value: unknown) => boolean): Shape =>
  (node) => {
    const value: unknown = node.value;
    if (accepts(value)) return value;
    throw mustBe(node, needed);
  };

const numberFrom = (needed: string, from = -Infinity, to = Infinity): Shape =>
  scalar(needed, (value) => Number.isFinite(value) && Number(value) >= from && Number(value) <= to);

const oneOf = (...words: readonly string[]): Shape =>
  scalar(`one of ${words.join(', ')}`, (value) => words.includes(value as string));

/** A place for a value alone, where a reference has to be a `$ref`. */
const plain =
  (shape: Shape): Shape =>
  (node, read) =>
    read(node, undefined, shape);

/** A place for a value of a type, or for a reference to a token of that type. */
const token =
  (type: string, shape?: Shape): Shape =>
  (node, read) =>
    read(node, type, shape);

const list =
  (item: Shape): Shape =>
  (node, read) => {
    if (node.type !== 'array') throw mustBe(node, 'a list');
    return itemsOf(node).map((one) => item(one, read));
  };

const tuple =
  (...items: readonly Shape[]): Shape =>
  (node, read) => {
    const found = itemsOf(node);
    if (found.length !== items.length) throw mustBe(node, `a list of ${String(items.length)} values`);
    return items.map((item, index) => read(found[index] ?? node, undefined, item));
  };

const record =
  (required: Fields, optional: Fields = {}): Shape =>
  (node, read) => {
    const names = Object.keys(required);
    const fields = new Map(Object.entries({ ...required, ...optional }));
    const entries = entriesOf(node);
    if (names.some((name) => !entries.some(({ key }) => key === name))) {
      throw mustBe(node, `an object with ${names.join(', ')}`);
    }
    const checked = entries.map(({ key, name, value }) => {
      const field = fields.get(key);
      if (field !== undefined) return [key, field(value, read)] as const;
      throw new Misread(name, `holds ${shownPath(key)}, which a value of this type does not have`);
    });
    return Object.fromEntries(checked);
  };

const NUMBER = numberFrom('a number');
const POSITIVE = numberFrom('a number of 0 or more', 0);
const UNIT = numberFrom('a number from 0 to 1', 0, 1);
const PERCENT = numberFrom('a number from 0 to 100', 0, 100);
const HUE = scalar(
  'a number from 0 up to 360, and not 360',
  (value) => typeof value === 'number' && value >= 0 && value < 360,
);
const RGB = [UNIT, UNIT, UNIT];

const SPACES: ReadonlyMap<unknown, readonly Shape[]> = new Map([
  ...['srgb', 'srgb-linear', 'display-p3', 'a98-rgb', 'prophoto-rgb', 'rec2020', 'xyz-d65', 'xyz-d50'].map(
    (space) => [space, RGB] as const,
  ),
  ['hsl', [HUE, PERCENT, PERCENT]],
  ['hwb', [HUE, PERCENT, PERCENT]],
  ['lab', [PERCENT, NUMBER, NUMBER]],
  ['lch', [PERCENT, POSITIVE, HUE]],
  ['oklab', [UNIT, NUMBER, NUMBER]],
  ['oklch', [UNIT, POSITIVE, HUE]],
]);
const SPACE = plain(oneOf(...[...SPACES.keys()].map(String)));

const component =
  (shape: Shape): Shape =>
  (node, read) =>
    node.value === 'none' ? 'none' : shape(node, read);

// The colour space says how many components there are and how far each goes, so it is read first.
const color: Shape = (node, read) => {
  const named = valueAt(node, 'colorSpace');
  const components = (named === undefined ? undefined : SPACES.get(SPACE(named, read))) ?? RGB;
  const hex = scalar('# and 6 hex digits', (value) => /^#[\da-f]{6}$/i.test(String(value)));
  const shape = record(
    { colorSpace: SPACE, components: plain(tuple(...components.map(component))) },
    { alpha: plain(UNIT), hex: plain(hex) },
  );
  return shape(node, read);
};

const measure = (...units: readonly string[]): Shape =>
  record({ value: plain(NUMBER), unit: plain(oneOf(...units)) });

const FONT = scalar('a font name', (value) => typeof value === 'string');
const FONTS = list(plain(FONT));

const WEIGHTS = oneOf(
  ...['thin', 'hairline', 'extra-light', 'ultra-light', 'light', 'normal', 'regular', 'book', 'medium'],
  ...['semi-bold', 'demi-bold', 'bold', 'extra-bold', 'ultra-bold', 'black', 'heavy', 'extra-black'],
  'ultra-black',
);
const WEIGHT = numberFrom('a number from 1 to 1000', 1, 1000);

const STROKES = oneOf('solid', 'dashed', 'dotted', 'double', 'groove', 'ridge', 'outset', 'inset');
const DASHES = record({
  dashArray: plain(list(token('dimension'))),
  lineCap: plain(oneOf('round', 'butt', 'square')),
});

const SHADOW = record(
  {
    color: token('color'),
    offsetX: token('dimension'),
    offsetY: token('dimension'),
    blur: token('dimension'),
    spread: token('dimension'),
  },
  { inset: plain(scalar('true or false', (value) => typeof value === 'boolean')) },
);
// One layer is one shadow: a reference to a token that holds a list of them does not add its layers here.
const SHADOWS = list(token('shadow', SHADOW));

const STOP = record({
  color: token('color'),
  // The format reads a position outside the axis as the end it is past.
  position: (node, read) => Math.min(1, Math.max(0, Number(read(node, 'number')))),
});
const STOPS = list((node, read) => read(node, 'gradient', node.type === 'array' ? STOP : stopOrGradient));
const stopOrGradient: Shape = (node, read) => (node.type === 'array' ? STOPS : STOP)(node, read);

/** What a value of each type of the format must be (DTCG Format Module 2025.10, sections 8 and 9, and its Color Module). */
export const TYPES: ReadonlyMap<string, Shape> = new Map<string, Shape>([
  ['color', color],
  ['dimension', measure('px', 'rem')],
  ['fontFamily', (node, read) => (node.type === 'array' ? FONTS : FONT)(node, read)],
  ['fontWeight', (node, read) => (node.type === 'string' ? WEIGHTS : WEIGHT)(node, read)],
  ['duration', measure('ms', 's')],
  ['cubicBezier', tuple(UNIT, NUMBER, UNIT, NUMBER)],
  ['number', NUMBER],
  ['strokeStyle', (node, read) => (node.type === 'object' ? DASHES : STROKES)(node, read)],
  ['border', record({ color: token('color'), width: token('dimension'), style: token('strokeStyle') })],
  [
    'transition',
    record({ duration: token('duration'), delay: token('duration'), timingFunction: token('cubicBezier') }),
  ],
  ['shadow', (node, read) => (node.type === 'array' ? SHADOWS : SHADOW)(node, read)],
  ['gradient', STOPS],
  [
    'typography',
    record({
      fontFamily: token('fontFamily'),
      fontSize: token('dimension'),
      fontWeight: token('fontWeight'),
      letterSpacing: token('dimension'),
      lineHeight: token('number'),
    }),
  ],
]);
