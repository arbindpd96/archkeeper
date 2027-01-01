import { BRAND } from '../../brand.js';
import { secretKinds } from '../../secrets.js';
import { withoutBom } from '../../text.js';
import { type CheckContext, type Draft, filesWithin } from '../check-context.js';
import { MAX_HOPS } from '../load-graph.js';

const ALLOWED = `${BRAND.markerPrefix}:allow-secret`;
// Words of examples: published sample keys, placeholders, this machine's own addresses, and a user that is its password.
const SAMPLE =
  /example|sample|placeholder|dummy|fake|redacted|changeme|your[-_]|x{4}|\*{3}|\.{3}|<[\w -]+>|\$[{(A-Z]|\{\{|localhost|127\.0\.0\.1|\/\/([^:/@\s]+):\1@|eyJzdWIiOiIxMjM0NTY3ODkw/i;
/** What may stand around a secret in one word: first without cutting a URL or a `KEY=value`, then all but a token. */
const AROUND_SECRET = [/[,;|&?"'`()]+/, /[^\w.-]+/];
const PRIVATE_KEY = 'private key';
const KEY_BODY = /[A-Za-z0-9+/=]{40}/;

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

// A word such as `token=<a real one>,example` holds a sample word and a secret beside it.
function besideSample(word: string): string[] {
  return AROUND_SECRET.flatMap((around) => word.split(around))
    .filter((part) => !SAMPLE.test(part))
    .flatMap(secretKinds);
}

function secretsIn(line: string, next: string): string[] {
  if (secretKinds(line).length === 0 || line.includes(ALLOWED)) return [];
  const words = line.split(/\s+/);
  const samples = words.filter((word) => SAMPLE.test(word));
  const others = words.filter((word) => !SAMPLE.test(word));
  const kinds = new Set([...secretKinds(others.join(' ')), ...samples.flatMap(besideSample)]);
  // A guide may name the header of a key; the key itself has a body.
  const hasBody = KEY_BODY.test(line) || KEY_BODY.test(next);
  return [...kinds].filter((kind) => kind !== PRIVATE_KEY || hasBody);
}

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

function secretFinding(file: string, line: number, kinds: readonly string[]): Draft {
  return {
    id: 'MEM-26',
    severity: 'warn',
    file,
    line,
    problem: `this line looks like it holds a secret: ${kinds.join(', ')}.`,
    why: 'Claude Code sends this file to the model, and everyone who can read the file has the secret.',
    fix: `take it out and replace the secret where it was issued; if it is only an example, add ${ALLOWED} to the line.`,
  };
}

function hiddenFinding(file: string, line: number, names: readonly string[]): Draft {
  return {
    id: 'MEM-27',
    severity: 'warn',
    file,
    line,
    problem: `this line holds characters that no editor shows: ${names.join(', ')}.`,
    why: 'Claude reads them, so they can carry instructions that a reviewer never sees; text copied from a page may bring some too.',
    fix: 'type the line again by hand, and see in git who added it.',
  };
}

/** MEM-26, a likely secret, and MEM-27, hidden characters, in the memory files; neither is ever printed. */
export function textAudit({ graph, ...context }: CheckContext): Draft[] {
  return filesWithin({ graph, ...context }, MAX_HOPS).flatMap(({ path }) => {
    const lines = withoutBom(graph.file(path).lfText).split('\n');
    return lines.flatMap((text, index): Draft[] => {
      const secrets = secretsIn(text, lines[index + 1] ?? '');
      const hidden = hiddenIn(text);
      return [
        ...(secrets.length > 0 ? [secretFinding(path, index + 1, secrets)] : []),
        ...(hidden.length > 0 ? [hiddenFinding(path, index + 1, hidden)] : []),
      ];
    });
  });
}
