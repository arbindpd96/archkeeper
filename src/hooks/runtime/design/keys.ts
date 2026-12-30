import { isRecord } from '../../../core/text.js';

type Range = readonly [from: number, to: number];

const UNIT: Range = [0, 1];
const PERCENT: Range = [0, 100];
// The format takes a hue up to 360, and not 360 itself.
const HUE: Range = [0, 359.999999];
const RGB = [UNIT, UNIT, UNIT];

/** The colour spaces style sheets and components are usually written in, each with the range of its components. */
const SPACES: ReadonlyMap<unknown, readonly Range[]> = new Map([
  ['srgb', RGB],
  ['display-p3', RGB],
  ['hsl', [HUE, PERCENT, PERCENT]],
  ['oklch', [UNIT, [0, Infinity], HUE]],
]);

const COMMON_COLORS = /^(?:rgb (?:0 0 0|255 255 255)|oklch [01] 0 0) \/ 255$/;
const COMMON_FONTS = /^(?:|serif|sans-serif|monospace|cursive|system-ui|ui-[a-z-]+|inherit|initial|unset)$/;

const isWithin = (value: unknown, [from, to]: Range): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= from && value <= to;

function rgbOfHsl([hue = 0, saturation = 0, lightness = 0]: readonly number[]): number[] {
  const reach = (saturation * Math.min(lightness, 100 - lightness)) / 100;
  return [0, 8, 4].map((offset) => {
    const step = (offset + hue / 30) % 12;
    return (lightness - reach * Math.max(-1, Math.min(step - 3, 9 - step, 1))) / 100;
  });
}

/**
 * The key two ways to write one colour share: sRGB and HSL as the bytes a screen shows, any other space by its numbers.
 * Undefined for what is no number, for a colour nobody sees, and for plain black and white.
 */
export function colorKey(space: string, components: readonly number[], alpha: number): string | undefined {
  if (space === 'hsl') return colorKey('srgb', rgbOfHsl(components), alpha);
  const [name, steps] = space === 'srgb' ? ['rgb', 255] : [space, 1000];
  const opacity = Math.round(alpha * 255);
  const key = `${name} ${components.map((one) => Math.round(one * steps) / (steps === 255 ? 1 : steps)).join(' ')} / ${String(opacity)}`;
  return opacity === 0 || key.includes('NaN') || COMMON_COLORS.test(key) ? undefined : key;
}

/** The key of a size or a duration, the same for 0.2s and 200ms; undefined for 0 and for a hairline of up to 1px. */
export function measureKey(value: number, unit: string): string | undefined {
  if (value === 0 || (unit === 'px' && Math.abs(value) <= 1)) return undefined;
  const [amount, base] = unit === 's' ? [value * 1000, 'ms'] : [value, unit];
  return `${String(Math.round(amount * 10_000) / 10_000)}${base}`;
}

/** The key of a font, by the first name of its list; undefined for a generic one. */
export function fontKey(name: string): string | undefined {
  const plain = name.trim().toLowerCase();
  return COMMON_FONTS.test(plain) ? undefined : `font ${plain}`;
}

const hasOnly = (value: object, names: readonly string[]): boolean =>
  Object.keys(value).every((name) => names.includes(name));

const isHexOrAbsent = (hex: unknown): boolean =>
  hex === undefined || (typeof hex === 'string' && /^#[\da-f]{6}$/i.test(hex));

function colorOf(value: Record<string, unknown>): string | undefined {
  const { colorSpace, components, alpha = 1, hex } = value;
  const ranges = SPACES.get(colorSpace) ?? [];
  const given: readonly unknown[] = Array.isArray(components) ? components : [];
  const numbers = given.map((one) => (one === 'none' ? 0 : one));
  const isValid =
    hasOnly(value, ['colorSpace', 'components', 'alpha', 'hex']) &&
    isHexOrAbsent(hex) &&
    numbers.length === 3 &&
    ranges.length === 3 &&
    ranges.every((range, index) => isWithin(numbers[index], range));
  return isValid && isWithin(alpha, UNIT)
    ? colorKey(String(colorSpace), numbers as number[], alpha)
    : undefined;
}

function measureOf(record: Record<string, unknown>, units: readonly unknown[]): string | undefined {
  const { value, unit } = record;
  const isValid = hasOnly(record, ['value', 'unit']) && units.includes(unit);
  return isValid && isWithin(value, [-Infinity, Infinity]) ? measureKey(value, String(unit)) : undefined;
}

function fontOf(value: unknown): string | undefined {
  const names: readonly unknown[] = Array.isArray(value) ? value : [value];
  const [first] = names;
  const isValid = names.every((name) => typeof name === 'string' && !/[{}]/.test(name));
  return isValid && typeof first === 'string' ? fontKey(first) : undefined;
}

/**
 * The key of a token's value, for a colour, a dimension, a duration or a font. Undefined for every other type, for a
 * value the token format does not take (a reference inside it included), and for one that everybody uses.
 */
export function tokenValueKey(type: string, value: unknown): string | undefined {
  if (type === 'fontFamily') return fontOf(value);
  if (!isRecord(value)) return undefined;
  if (type === 'color') return colorOf(value);
  if (type === 'dimension') return measureOf(value, ['px', 'rem']);
  return type === 'duration' ? measureOf(value, ['ms', 's']) : undefined;
}
