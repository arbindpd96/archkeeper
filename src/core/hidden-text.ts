/** What a hidden character is called, and a pattern of where it hides something. */
const HIDDEN: readonly (readonly [name: string, pattern: RegExp])[] = [
  ['tag characters', /[\u{E0000}-\u{E007F}]/gu],
  ['bidirectional controls', /[\u202A-\u202E\u2066-\u2069]/gu],
  ['zero-width characters', /[\u2060-\u2064\u00AD\u180E\u3164\uFEFF]/gu],
  // Thai and the scripts near it put no space between words, and mark where a line may break with this one.
  [
    'zero-width spaces',
    /(?<![\p{sc=Thai}\p{sc=Khmer}\p{sc=Lao}\p{sc=Myanmar}])\u200B|\u200B(?![\p{sc=Thai}\p{sc=Khmer}\p{sc=Lao}\p{sc=Myanmar}])/gu,
  ],
  // Emoji, and scripts such as Persian and Hindi, join letters with one of these; elsewhere they do nothing.
  [
    'zero-width joiners',
    /(?<![^\p{ASCII}\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}])[\u200C\u200D]|[\u200C\u200D]{2,}/gu,
  ],
  // One belongs after an emoji, or after a digit, # or * for a keycap.
  [
    'variation selectors',
    /[\u{E0100}-\u{E01EF}]|(?<=[^\P{ASCII}\d#*]|[\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}])[\uFE00-\uFE0F]|[\uFE00-\uFE0F]{2,}/gu,
  ],
];
/** A flag such as Scotland's, which spells its region in five tag characters and an end. */
const REGION_FLAG = /\u{1F3F4}[\u{E0030}-\u{E007A}]{5}\u{E007F}/gu;
const MARKS = /[\u200E\u200F]/gu;
const RIGHT_TO_LEFT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/u;
const NOT_ASCII = /\P{ASCII}/u;

/** The kinds of characters in a line that no editor shows, each with its count; empty where they are of use. */
export function hiddenIn(line: string): string[] {
  if (!NOT_ASCII.test(line)) return [];
  const text = line.replace(REGION_FLAG, '');
  const marks = RIGHT_TO_LEFT.test(text) ? [] : [['direction marks', MARKS] as const];
  return [...HIDDEN, ...marks].flatMap(([name, pattern]) => {
    const count = Array.from(text.match(pattern)?.join('') ?? '').length;
    return count === 0 ? [] : [`${name} (${String(count)})`];
  });
}
