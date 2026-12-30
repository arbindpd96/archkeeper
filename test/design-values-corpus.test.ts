import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { designValues } from '../src/hooks/runtime/design/design-values.js';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';
import { HOME, injectedContext } from './hook-helpers.js';

const SEEDS = path.join(REPO_ROOT, 'test/fixtures/design-values');
const read = (file: string): string => readFileSync(path.join(SEEDS, file), 'utf8').replaceAll('\r\n', '\n');

interface SeededEdit {
  readonly file: string;
  /** The tokens whose values the edit writes out, in any form; empty for an ordinary edit. */
  readonly wanted: readonly string[];
  readonly text: string;
}

// `=== file: token, token` starts an edit; the lines up to the next one are its new text.
function editsIn(fixture: string): SeededEdit[] {
  return read(fixture)
    .split(/^=== /m)
    .slice(1)
    .map((block) => {
      const [head = '', ...lines] = block.split('\n');
      const [file = '', names] = head.split(': ');
      return { file, wanted: names?.split(', ') ?? [], text: lines.join('\n') };
    });
}

/** The tokens named by each hint of one edit, written to a project with the seeded token file. */
function hintsFor({ file, text }: SeededEdit): string[][] {
  const dir = tempDir();
  writeFiles(dir, { [file]: text, 'docs/design/design.tokens.json': read('design.tokens.json') });
  const payload = { tool_input: { file_path: file, content: text }, tool_response: { type: 'create' } };
  const answer = designValues.answer({ payload }, { projectDir: dir, home: HOME });
  if (answer.kind === 'done' && answer.output === undefined) return [];
  return injectedContext(answer)
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .map((line) =>
      [...(line.split(' equals the token ')[1] ?? '').matchAll(/"([^"]+)"/g)].map(([, name = '']) => name),
    );
}

// The numbers the hint reaches on edits written before it was first run on them, pinned so that a change which moves
// them is seen. It was not tuned on them: a round it has been tuned on says nothing about new edits. The first run
// named 49; the violet of the badge went when OKLCH was left out to save bytes of the package, and the two of the theme
// when .css.ts was, since that is where many projects define their tokens.
describe('the hint for fixed design values on seeded edits (v0.3 M4)', () => {
  it('names the token of 46 of 59 fixed values, and once a token that is not the one meant', () => {
    const seeded = editsIn('seeded.txt').map((edit) => ({ ...edit, hints: hintsFor(edit) }));
    const isNamed = (hints: readonly string[][], name: string): boolean =>
      hints.some((hint) => hint.includes(name));
    const missed = seeded.flatMap(({ file, wanted, hints }) =>
      wanted.filter((name) => !isNamed(hints, name)).map((name) => `${file}: ${name}`),
    );
    const isMeant = (hint: readonly string[], wanted: readonly string[]): boolean =>
      hint.some((name) => wanted.includes(name));
    const wrong = seeded.flatMap(({ wanted, hints }) => hints.filter((hint) => !isMeant(hint, wanted)));
    expect(seeded.flatMap(({ wanted }) => wanted)).toHaveLength(59);
    expect(missed).toEqual([
      'src/Badge.svelte: color.violet',
      'src/Nav.jsx: color.brand.primary',
      'src/theme.css.ts: color.border',
      'src/theme.css.ts: space.12',
      'src/Avatar.tsx: space.8',
      'src/Avatar.tsx: radius.large',
      'src/Title.tsx: text-size.large',
      'src/list.css: space.4',
      'src/list.css: space.2',
      'src/Quote.tsx: font.body',
      'src/Quote.tsx: color.border',
      'src/hero.css: color.brand.primary',
      'src/Toast.tsx: motion.slow',
    ]);
    expect(wrong).toEqual([['text-size.base']]);
  });

  it('gives a false hint on 5 of 100 ordinary edits: four sizes equal to a token by chance, and a font face', () => {
    const ordinary = editsIn('ordinary.txt');
    expect(ordinary).toHaveLength(100);
    const hinted = ordinary.filter((edit) => hintsFor(edit).length > 0);
    expect(hinted.map(({ file }) => file)).toEqual([
      'src/avatar.css',
      'src/icon.css',
      'src/skeleton.css',
      'src/fonts.css',
      'src/scrollbar.css',
    ]);
  });
});
