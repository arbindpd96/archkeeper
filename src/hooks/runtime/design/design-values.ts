import path from 'node:path';
import { BRAND } from '../../../core/brand.js';
import { quoted } from '../../../core/text.js';
import { additionalContext, type Answer, type HookInput, noAnswer, stringField } from '../io.js';
import type { HookContext, HookModule } from '../launch.js';
import { readProjectFile } from '../project.js';
import { tokensByValue } from './tokens.js';
import { writtenValues } from './written.js';

const TOKEN_FILE = 'docs/design/design.tokens.json';

// A file of 2,000 tokens is about 0.3 MB. Past 1 MB the hook stays silent, so it keeps to its 50 ms.
function read(projectDir: string, file: string): string {
  const found = readProjectFile(projectDir, file, 1_000_000);
  return 'text' in found ? found.text : '';
}

// The names come from a design file that anyone may have written.
function shown(text: string): string {
  return quoted(text.slice(0, 80));
}

// Empty when the edit's text is not in the file, or there more than once: a wrong line is worse than none.
function lineOf(source: string, after: string, index: number): string {
  const [before = '', ...others] = source.split(after);
  return others.length === 1 ? `:${String((before + after.slice(0, index)).split('\n').length)}` : '';
}

function addedValues(edit: unknown): { key: string; text: string; index: number; after: string }[] {
  const after = stringField(edit, 'new_string') ?? stringField(edit, 'content') ?? '';
  const before = stringField(edit, 'old_string') ?? '';
  if (before.length + after.length > 200_000) return [];
  const old = new Set(writtenValues(before).map(({ key }) => key));
  return writtenValues(after).flatMap((value) => (old.has(value.key) ? [] : { ...value, after }));
}

function hintsFor(input: unknown, projectDir: string, file: string): string[] {
  const written = [(input as { edits?: unknown }).edits ?? input].flat().flatMap(addedValues);
  const source = read(projectDir, file);
  const design = read(projectDir, TOKEN_FILE);
  if (written.length === 0 || source === '' || design === '') return [];
  const tokens = tokensByValue(design);
  const seen = new Set<string>();
  return written
    .filter(({ key }) => tokens.has(key) && !seen.has(key) && seen.add(key))
    .slice(0, 3)
    .map(({ key, text, index, after }) => {
      const place = quoted(path.basename(file) + lineOf(source, after, index));
      return `- ${shown(text)} in ${place} is the token ${String(tokens.get(key)?.map(shown).join(' or '))}`;
    });
}

// A broken token file is what `tokens validate` reports. It throws here, and the launcher lets the edit stand.
function checkDesignValues({ payload }: HookInput, { projectDir }: HookContext): Answer {
  const given = stringField(payload.tool_input, 'file_path') ?? '';
  // Only a style sheet or a file components live in, and not a test of one.
  if (!/(?<!\.(?:test|spec))\.(?:css|s[ac]ss|less|[jt]sx|vue|svelte|astro|html|css\.ts)$/i.test(given)) {
    return noAnswer();
  }
  const file = path.relative(projectDir, path.resolve(projectDir, given));
  const hints = hintsFor(payload.tool_input, projectDir, file);
  if (hints.length === 0) return noAnswer();
  const head = `${BRAND.displayName}: values equal to a token in ${TOKEN_FILE}, maybe by chance`;
  return additionalContext('PostToolUse', [head, ...hints].join('\n'), 2000);
}

/**
 * design-values (v0.3 M4): after an Edit, Write or MultiEdit of a style sheet or component, tells Claude which fixed
 * colours, sizes, durations and fonts of the new text are design tokens of the project. It never blocks, and says
 * nothing whenever it cannot tell: no token file, a broken one, or an edit too large to read in time.
 */
export const designValues: HookModule = {
  answer: checkDesignValues,
  samples: [
    {
      name: 'a token',
      payload: { tool_input: { file_path: 'a.css', content: 'a { gap: 12px }' } },
      expect: 'context',
      files: {
        'a.css': 'a { gap: 12px }',
        [TOKEN_FILE]: '{"gap":{"$type":"dimension","$value":{"value":12,"unit":"px"}}}',
      },
    },
  ],
};
