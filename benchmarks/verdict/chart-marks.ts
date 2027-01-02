import { type Palette, PALETTES } from '../../src/cli/look/theme.js';
import type { Arm } from '../harness/types.js';
import type { Outcome } from './verdict.js';

/** The chart is as narrow as its text allows: a phone shows 560 in about 358 points, which leaves 11 for a letter of 17. */
export const WIDTH = 560;
/** Where every line begins, and where it has to end. */
export const MARGIN = { left: 24, right: WIDTH - 24 };

/** Each kind of text with its size in the picture. */
export const TEXT_SIZES = { title: 22, count: 28, name: 18, badge: 17, value: 18, small: 17, stamp: 58 };
type Kind = keyof typeof TEXT_SIZES;

const SIGN = 14;
const BADGE = { width: 232, height: 30 };

interface Surface {
  readonly card: string;
  readonly ink: string;
  readonly quiet: string;
  readonly edge: string;
  readonly palette: Palette;
}

const LIGHT: Surface = {
  card: '#ffffff',
  ink: '#1f2328',
  quiet: '#59636e',
  edge: '#d1d9e0',
  palette: PALETTES.light,
};
const DARK: Surface = {
  card: '#0d1117',
  ink: '#f0f6fc',
  quiet: '#9198a1',
  edge: '#3d444d',
  palette: PALETTES.dark,
};

function colours({ card, ink, quiet, edge, palette }: Surface): string[] {
  const [teal] = palette.teal;
  const [grey] = palette.grey;
  const [amber] = palette.amber;
  return [
    `text{fill:${ink}}`,
    `.card{fill:${card};stroke:${edge}}`,
    `.small{fill:${quiet}}`,
    `.rule{stroke:${edge}}`,
    // The edge in the card's colour keeps marks apart that lie close together.
    // No arm has the colour of an outcome: a row in the colour of "better" would look good where it is worse.
    `.with{fill:${ink};stroke:${card}}`,
    `.without{fill:${grey};stroke:${card}}`,
    `.failed{stroke:${ink}}`,
    `.range{fill:${ink}}`,
    `.better{fill:${teal}}`,
    `.worse{fill:${amber}}`,
    `.open{fill:${grey}}`,
    `.badge,.on{fill:${card}}`,
    `.stamp{fill:${ink}}`,
  ];
}

const BOLD: readonly Kind[] = ['title', 'count', 'name', 'badge', 'value', 'stamp'];

/** The picture's own colours, light and dark: an image cannot see GitHub's theme, only the system's. */
export const STYLE = [
  'text{font-family:-apple-system,"Segoe UI",Helvetica,Arial,sans-serif}',
  ...Object.entries(TEXT_SIZES).map(([kind, size]) => `.${kind}{font-size:${String(size)}px}`),
  `${BOLD.map((kind) => `.${kind}`).join(',')}{font-weight:600}`,
  '.failed{fill:none;stroke-width:1.5}',
  '.stamp{fill-opacity:0.28}',
  ...colours(LIGHT),
  '@media (prefers-color-scheme:dark){',
  ...colours(DARK),
  '}',
].join('\n');

const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/** A text as XML holds it. */
export const escaped = (text: string): string =>
  text.replace(/[&<>"]/g, (character) => ESCAPES[character] ?? '');
const at = (value: number): string => String(Math.round(value * 100) / 100);

/** A text that begins at `x`. */
export const text = (x: number, y: number, kind: Kind, content: string): string =>
  `<text x="${at(x)}" y="${at(y)}" class="${kind}">${escaped(content)}</text>`;

/** A text that ends at `x`. */
export const textEndingAt = (x: number, y: number, kind: Kind, content: string): string =>
  `<text x="${at(x)}" y="${at(y)}" text-anchor="end" class="${kind}">${escaped(content)}</text>`;

/** Where a range lies, or the median on it. */
export const box = (x: number, y: number, width: number, height: number): string =>
  `<rect x="${at(x)}" y="${at(y)}" width="${at(width)}" height="${at(height)}" class="range"/>`;

/** A run that passed: a full square in the colour of its arm. */
export const passedMark = (arm: Arm, x: number, y: number, size: number): string =>
  `<rect x="${at(x)}" y="${at(y)}" width="${at(size)}" height="${at(size)}" class="${arm}"/>`;

/** A run that failed: an empty square with a cross, so that its shape tells it apart as well. */
export const failedMark = (x: number, y: number, size: number): string =>
  `<path d="M${at(x)} ${at(y)}h${at(size)}v${at(size)}h${at(-size)}zl${at(size)} ${at(size)}m${at(-size)} 0l${at(size)} ${at(-size)}" class="failed"/>`;

/** A line across the chart. */
export const rule = (y: number): string =>
  `<path d="M${at(MARGIN.left)} ${at(y)}H${at(MARGIN.right)}" class="rule"/>`;

const SIGNS: Readonly<Record<Outcome, string>> = {
  better: 'm7 0l7 14h-14z',
  worse: 'm0 0h14l-7 14z',
  'no difference': 'm0 2h14v3h-14zm0 7h14v3h-14z',
  'no verdict': 'm7 0l7 7l-7 7l-7 -7z',
};
const COLOUR_OF: Readonly<Record<Outcome, string>> = {
  better: 'better',
  worse: 'worse',
  'no difference': 'open',
  'no verdict': 'open',
};

/** An outcome's own shape: up, down, level or open. */
export const sign = (outcome: Outcome, x: number, y: number, kind = COLOUR_OF[outcome]): string =>
  `<path d="M${at(x)} ${at(y)}${SIGNS[outcome]}" class="${kind}"/>`;

/** An outcome in a field of its own, as large for a bad one as for a good one. */
export function badge(outcome: Outcome, y: number, words: string): string[] {
  const x = MARGIN.left;
  const { width, height } = BADGE;
  return [
    `<rect x="${at(x)}" y="${at(y)}" width="${at(width)}" height="${at(height)}" rx="4" class="${COLOUR_OF[outcome]}"/>`,
    sign(outcome, x + 12, y + (height - SIGN) / 2, 'on'),
    text(x + 36, y + 21, 'badge', words.charAt(0).toUpperCase() + words.slice(1)),
  ];
}

/** The words across a picture whose data is made up. */
export const stamp = (y: number): string =>
  `<text x="${at(WIDTH / 2)}" y="${at(y)}" text-anchor="middle" transform="rotate(-6 ${at(WIDTH / 2)} ${at(y)})" class="stamp">MADE-UP DATA</text>`;
