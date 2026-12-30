import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { answer, isQuiet, projectWith, px, srgb } from './design-values-helpers.js';
import { REPO_ROOT, writeFiles } from './helpers.js';
import { injectedContext } from './hook-helpers.js';

const FIXTURE = path.join(REPO_ROOT, 'test/fixtures/design-values/user-test.txt');
const DESIGN = {
  color: {
    $type: 'color',
    ...{ brand: srgb(0.1451, 0.3882, 0.9216), text: srgb(0.0667, 0.0941, 0.1529) },
    ...{ muted: srgb(0.4196, 0.4471, 0.502), surface: srgb(1, 1, 1), border: srgb(0.898, 0.9059, 0.9216) },
    ...{ danger: srgb(0.8627, 0.149, 0.149), link: { $value: '{color.brand}' } },
  },
  space: { $type: 'dimension', xs: px(4), sm: px(8), md: px(16), lg: px(24) },
  radius: { $type: 'dimension', card: px(12) },
  fontSize: { $type: 'dimension', small: px(14), body: px(16) },
  font: { $type: 'fontFamily', body: { $value: ['Inter', 'sans-serif'] } },
  duration: { $type: 'duration', fast: { $value: { value: 200, unit: 'ms' } } },
};

interface TriedEdit {
  readonly name: string;
  readonly file: string;
  /** The first token of each hint a user wants, in order; empty where the hook should be quiet. */
  readonly wanted: readonly string[];
  /** The file after the edit; `«old|new»` marks each replaced text, and without one the file is new. */
  readonly text: string;
}

// `=== name | file | token, token` starts an edit; the lines up to the next one are the file.
function triedEdits(): TriedEdit[] {
  const blocks = readFileSync(FIXTURE, 'utf8').replaceAll('\r\n', '\n').split(/^=== /m);
  return blocks.slice(1).map((block) => {
    const [head = '', ...lines] = block.split('\n');
    const [name = '', file = '', wanted = ''] = head.split('|').map((part) => part.trim());
    return { name, file, wanted: wanted.split(', ').filter(Boolean), text: lines.join('\n') };
  });
}

/** The first token of each hint, and the line that counts the rest. */
function hintsFor({ file, text }: TriedEdit): string[] {
  const dir = projectWith(DESIGN);
  const edits = [...text.matchAll(/«([^|]*)\|([^»]*)»/g)].map(([, before, after]) => ({
    old_string: before,
    new_string: after,
  }));
  const content = text.replace(/«[^|]*\|([^»]*)»/g, '$1');
  writeFiles(dir, { [file]: content });
  const result =
    edits.length === 0
      ? answer(dir, { file_path: file, content }, { type: 'create' })
      : answer(dir, { file_path: file, edits });
  if (isQuiet(result)) return [];
  const [, ...lines] = injectedContext(result).split('\n');
  return lines.map((line) => /equals the token "([^"]+)"/.exec(line)?.[1] ?? line);
}

// The edits of a user test of 30 December 2026, each with what its author wanted to see before the hook first ran on
// it. The rules for sizes, markup, mails and the order of hints were made after it, so it shows that those complaints
// are gone, not how the hook does on new edits. The seven at the end are misses, on purpose. Left out: a Write over an
// older file, which a test of its own covers.
describe('the hint for fixed design values on the edits of a user test (v0.3 M4)', () => {
  const tried = triedEdits();

  it('holds 43 edits', () => {
    expect(tried).toHaveLength(43);
  });

  it.each(tried.map((edit) => [edit.name, edit] as const))('%s', (_, edit) => {
    expect(hintsFor(edit)).toEqual(edit.wanted);
  });
});
