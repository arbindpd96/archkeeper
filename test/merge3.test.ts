import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { type CannotMergeReason, type MergeInput, mergeOwnedText } from '../src/core/merge3/merge-text.js';

type Sides = Pick<MergeInput, 'base' | 'yours' | 'kit'> & Partial<MergeInput>;

const BOM = '\u{feff}';
const KIT_VERSION = '0.2.0';
const KIT_LABEL = `>>>>>>> ${BRAND.displayName}@${KIT_VERSION}`;

const merged = (sides: Sides) => mergeOwnedText({ kitVersion: KIT_VERSION, ...sides });

function conflict(yours: string, base: string, kit: string): string {
  return `<<<<<<< yours\n${yours}||||||| base\n${base}=======\n${kit}${KIT_LABEL}\n`;
}

const CLEAN: readonly (Sides & { readonly name: string; readonly text: string })[] = [
  { name: 'nothing changed', base: 'a\n', yours: 'a\n', kit: 'a\n', text: 'a\n' },
  { name: 'only the user changed', base: 'a\nb\n', yours: 'a\nmine\n', kit: 'a\nb\n', text: 'a\nmine\n' },
  { name: 'only the kit changed', base: 'a\nb\n', yours: 'a\nb\n', kit: 'a\nkit\n', text: 'a\nkit\n' },
  {
    name: 'both changed lines apart from each other',
    base: 'a\nb\nc\n',
    yours: 'mine\nb\nc\n',
    kit: 'a\nb\nkit\n',
    text: 'mine\nb\nkit\n',
  },
  {
    name: 'both added lines apart from each other',
    base: 'a\nb\n',
    yours: 'mine\na\nb\n',
    kit: 'a\nb\nkit\n',
    text: 'mine\na\nb\nkit\n',
  },
  {
    name: 'the user deleted lines the kit left alone',
    base: 'a\nb\nc\nd\n',
    yours: 'a\nd\n',
    kit: 'a\nb\nc\nd\nkit\n',
    text: 'a\nd\nkit\n',
  },
  {
    name: 'the kit deleted lines the user left alone',
    base: 'a\nb\nc\nd\n',
    yours: 'mine\na\nb\nc\nd\n',
    kit: 'a\nd\n',
    text: 'mine\na\nd\n',
  },
  { name: 'the same edit on both sides', base: 'a\nb\n', yours: 'a\nx\n', kit: 'a\nx\n', text: 'a\nx\n' },
  {
    name: 'the same edit on both sides beside an edit of each',
    base: 'a\nb\nc\nd\ne\n',
    yours: 'mine\nb\nx\nd\ne\n',
    kit: 'a\nb\nx\nd\nkit\n',
    text: 'mine\nb\nx\nd\nkit\n',
  },
  {
    name: 'the same deletion on both sides',
    base: 'a\nb\nc\n',
    yours: 'a\nc\n',
    kit: 'a\nc\nd\n',
    text: 'a\nc\nd\n',
  },
  {
    name: 'a section the user moved and the kit left alone',
    base: 'one\ntwo\nthree\nfour\nfive\n',
    yours: 'one\nthree\nfour\ntwo\nfive\n',
    kit: 'kit\none\ntwo\nthree\nfour\nfive\n',
    text: 'kit\none\nthree\nfour\ntwo\nfive\n',
  },
  {
    name: 'CRLF line endings, which the kit lines take',
    base: 'a\nb\nc\n',
    yours: 'mine\r\nb\r\nc\r\n',
    kit: 'a\nb\nkit\n',
    text: 'mine\r\nb\r\nkit\r\n',
  },
  {
    name: 'a CRLF base',
    base: 'a\r\nb\r\nc\r\n',
    yours: 'mine\nb\nc\n',
    kit: 'a\nb\nkit\n',
    text: 'mine\nb\nkit\n',
  },
  {
    name: 'no final newline on the user side, and a line the kit added at the end',
    base: 'a\nb\n',
    yours: 'mine\nb',
    kit: 'a\nb\nkit\n',
    text: 'mine\nb\nkit',
  },
  {
    name: 'a final newline the user added',
    base: 'a\nb\nc',
    yours: 'a\nb\nc\n',
    kit: 'kit\nb\nc',
    text: 'kit\nb\nc\n',
  },
  {
    name: 'a final newline the kit added',
    base: 'a\nb\nc',
    yours: 'mine\nb\nc',
    kit: 'a\nb\nc\n',
    text: 'mine\nb\nc\n',
  },
  {
    name: 'a byte-order mark the user has',
    base: 'a\nb\nc\n',
    yours: `${BOM}mine\nb\nc\n`,
    kit: 'a\nb\nkit\n',
    text: `${BOM}mine\nb\nkit\n`,
  },
  {
    name: 'a kit edit of the first line, which only a byte-order mark sets apart on the user side',
    base: 'a\nb\nc\n',
    yours: `${BOM}a\nb\nmine\n`,
    kit: 'kit\nb\nc\n',
    text: `${BOM}kit\nb\nmine\n`,
  },
  {
    name: 'non-ASCII text and unusual line separators',
    base: 'a\nb\nc\n',
    yours: 'naïve 日本語 👩‍👩‍👧 \u2028 x\nb\nc\n',
    kit: 'a\nb\nשלום\n',
    text: 'naïve 日本語 👩‍👩‍👧 \u2028 x\nb\nשלום\n',
  },
  { name: 'an empty base the user wrote into', base: '', yours: 'mine\n', kit: '', text: 'mine\n' },
  { name: 'an empty base the kit wrote into', base: '', yours: '', kit: 'kit\n', text: 'kit\n' },
  { name: 'a text both emptied', base: 'a\n', yours: '', kit: '', text: '' },
  { name: 'a kit that emptied an unchanged text', base: 'a\n', yours: 'a\n', kit: '', text: '' },
  {
    name: 'conflict markers in a text without a conflict',
    base: 'a\nb\nc\n',
    yours: '<<<<<<< HEAD\nb\nc\n',
    kit: 'a\nb\nkit\n',
    text: '<<<<<<< HEAD\nb\nkit\n',
  },
  {
    name: 'lines named after built-in object properties',
    base: '__proto__\nconstructor\ntoString\n',
    yours: 'mine\nconstructor\ntoString\n',
    kit: '__proto__\nconstructor\nhasOwnProperty\n',
    text: 'mine\nconstructor\nhasOwnProperty\n',
  },
];

const CONFLICTS: readonly (Sides & {
  readonly name: string;
  readonly text: string;
  readonly conflicts?: number;
})[] = [
  {
    name: 'different edits of one line',
    base: 'a\nb\nc\n',
    yours: 'a\nmine\nc\n',
    kit: 'a\nkit\nc\n',
    text: `a\n${conflict('mine\n', 'b\n', 'kit\n')}c\n`,
  },
  {
    name: 'edits of adjacent lines',
    base: 'a\nb\n',
    yours: 'mine\nb\n',
    kit: 'a\nkit\n',
    text: conflict('mine\nb\n', 'a\nb\n', 'a\nkit\n'),
  },
  {
    name: 'different lines added at one place',
    base: 'a\n',
    yours: 'a\nmine\n',
    kit: 'a\nkit\n',
    text: `a\n${conflict('mine\n', '', 'kit\n')}`,
  },
  {
    name: 'a line the user deleted and the kit changed',
    base: 'a\nb\nc\n',
    yours: 'a\nc\n',
    kit: 'a\nkit\nc\n',
    text: `a\n${conflict('', 'b\n', 'kit\n')}c\n`,
  },
  {
    name: 'a line the user changed and the kit deleted',
    base: 'a\nb\nc\n',
    yours: 'a\nmine\nc\n',
    kit: 'a\nc\n',
    text: `a\n${conflict('mine\n', 'b\n', '')}c\n`,
  },
  {
    name: 'a text the user emptied and the kit changed',
    base: 'a\n',
    yours: '',
    kit: 'kit\n',
    text: conflict('', 'a\n', 'kit\n'),
  },
  {
    name: 'a text the kit emptied and the user changed',
    base: 'a\n',
    yours: 'mine\n',
    kit: '',
    text: conflict('mine\n', 'a\n', ''),
  },
  {
    name: 'both wrote into an empty base',
    base: '',
    yours: 'mine\n',
    kit: 'kit\n',
    text: conflict('mine\n', '', 'kit\n'),
  },
  {
    name: 'a section the user moved and the kit changed',
    base: 'one\ntwo\nthree\nfour\n',
    yours: 'one\nthree\nfour\ntwo\n',
    kit: 'one\nkit\nthree\nfour\n',
    text: `one\n${conflict('', 'two\n', 'kit\n')}three\nfour\ntwo\n`,
  },
  {
    name: 'two places',
    base: 'a\nb\nc\n',
    yours: 'mine\nb\nmine too\n',
    kit: 'kit\nb\nkit too\n',
    text: `${conflict('mine\n', 'a\n', 'kit\n')}b\n${conflict('mine too\n', 'c\n', 'kit too\n')}`,
    conflicts: 2,
  },
  {
    name: 'CRLF line endings, which the marker lines take',
    base: 'a\nb\n',
    yours: 'a\r\nmine\r\n',
    kit: 'a\nkit\n',
    text: `a\n${conflict('mine\n', 'b\n', 'kit\n')}`.replaceAll('\n', '\r\n'),
  },
  {
    name: 'a last line without a newline, where the closing marker still ends its line',
    base: 'a\nb\n',
    yours: 'a\nmine',
    kit: 'a\nkit\n',
    text: `a\n${conflict('mine\n', 'b\n', 'kit\n')}`,
  },
  {
    name: 'an emptied text in a CRLF file',
    base: 'a\n',
    yours: '',
    kit: 'kit\n',
    eol: '\r\n',
    text: conflict('', 'a\n', 'kit\n').replaceAll('\n', '\r\n'),
  },
];

const REFUSED: readonly (Sides & { readonly name: string; readonly reason: CannotMergeReason })[] = [
  { name: 'LF among CRLF', base: 'a\nb\n', yours: 'x\r\nb\n', kit: 'a\nk\n', reason: 'mixed-line-endings' },
  { name: 'a lone CR', base: 'a\nb\n', yours: 'x\ry\nb\n', kit: 'a\nk\n', reason: 'mixed-line-endings' },
  { name: 'a final lone CR', base: 'a\nb\n', yours: 'x\nb\r', kit: 'a\nk\n', reason: 'mixed-line-endings' },
  ...['<<<<<<< HEAD', '||||||| base', '=======', '>>>>>>> main', '<<<<<<<'].map((marker) => ({
    name: `a conflict beside ${marker}`,
    base: 'a\nb\nc\n',
    yours: `a\nmine\nc\n${marker}\n`,
    kit: 'a\nkit\nc\n',
    reason: 'conflict-markers' as const,
  })),
  {
    name: 'a conflict beside a marker the kit wrote',
    base: 'a\nb\nc\n',
    yours: 'a\nmine\nc\n',
    kit: 'a\nkit\nc\n<<<<<<< yours\n',
    reason: 'conflict-markers',
  },
  {
    name: 'a conflict beside a marker in the base alone',
    base: 'a\nb\n=======\n',
    yours: 'a\nmine\n',
    kit: 'a\nkit\n',
    reason: 'conflict-markers',
  },
];

describe('mergeOwnedText', () => {
  it.each(CLEAN)('merges cleanly: $name', ({ text, ...sides }) => {
    expect(merged(sides)).toEqual({ kind: 'clean', text });
  });

  it.each(CONFLICTS)('writes a conflict with the base inline: $name', ({ text, conflicts = 1, ...sides }) => {
    expect(merged(sides)).toEqual({ kind: 'conflict', text, conflicts });
  });

  it.each(REFUSED)('does not merge $name', ({ reason, ...sides }) => {
    expect(merged(sides)).toEqual({ kind: 'cannot-merge', reason });
  });

  it.each(['======== eight', '<<<<<<<HEAD', ' <<<<<<< indented', '======'])(
    'writes a conflict beside %s, which is no marker',
    (line) => {
      const outcome = merged({
        base: `a\nb\n${line}\n`,
        yours: `mine\nb\n${line}\n`,
        kit: `kit\nb\n${line}\n`,
      });
      expect(outcome.kind).toBe('conflict');
    },
  );

  it('returns the user text byte for byte, mixed line endings included, when the kit has nothing new', () => {
    const yours = `${BOM}mine\r\nb\rc\n`;
    expect(merged({ base: 'a\n', yours, kit: 'a\r\n' })).toEqual({ kind: 'clean', text: yours });
  });

  it('does not merge a conflict it wrote when the kit changes the same lines again', () => {
    const first = merged({ base: 'a\nb\n', yours: 'a\nmine\n', kit: 'a\nkit\n' });
    if (first.kind !== 'conflict') throw new Error(`expected a conflict, got ${first.kind}`);
    const second = merged({ base: 'a\nkit\n', yours: first.text, kit: 'a\nnewer\n' });
    expect(second).toEqual({ kind: 'cannot-merge', reason: 'conflict-markers' });
  });
});
