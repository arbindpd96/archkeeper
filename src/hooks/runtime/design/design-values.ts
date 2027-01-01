import path from 'node:path';
import { BRAND } from '../../../core/brand.js';
import { quoted } from '../../../core/text.js';
import { additionalContext, type Answer, type HookInput, noAnswer, stringField } from '../io.js';
import type { HookContext, HookModule } from '../launch.js';
import { readProjectFile } from '../../../system/project.js';
import { fits, isColor } from './fits.js';
import { tokensByValue } from './tokens.js';
import { type WrittenValue, writtenValues } from './written.js';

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

const MAX_TEXT = 200_000;

// `isPlaced`: whether its index is one of the file, which gives its line.
type Added = WrittenValue & { readonly isPlaced: boolean };

// The edited file. `longest`: the most characters of an edit that are looked up in it.
interface Edited {
  readonly source: string;
  readonly values: readonly WrittenValue[];
  readonly longest: number;
}

// Where a text stands in the file; -1 when it does not, or more than once, since a wrong line is worse than none.
function placeOf(text: string, { source, longest }: Edited): number {
  if (text === source) return 0;
  if (text.length > longest) return -1;
  const first = source.indexOf(text);
  return first === -1 || source.includes(text, first + 1) ? -1 : first;
}

// The values an edit adds. Its text is read where it stands in the file, so that a tag or property before it counts.
// The text of a Write counts only for a new file: over an older one, nothing tells which of its values are new.
function addedValues(edit: unknown, isNewFile: boolean, file: Edited): Added[] {
  const after = stringField(edit, isNewFile ? 'content' : 'new_string') ?? '';
  const before = stringField(edit, 'old_string') ?? '';
  if (after === '' || before.length + after.length > MAX_TEXT) return [];
  const old = new Set(writtenValues(before).map(({ key }) => key));
  const at = placeOf(after, file);
  const values =
    at === -1 || file.source.length > MAX_TEXT
      ? writtenValues(after).map((value) => ({ ...value, index: value.index + at }))
      : file.values.filter(({ index }) => index >= at && index < at + after.length);
  return values.filter(({ key }) => !old.has(key)).map((value) => ({ ...value, isPlaced: at !== -1 }));
}

function hintsFor(
  { tool_input: input, tool_response: response }: HookInput['payload'],
  projectDir: string,
  file: string,
): string[] {
  const source = read(projectDir, file);
  const design = read(projectDir, TOKEN_FILE);
  if (source === '' || design === '') return [];
  const isNewFile = stringField(response, 'type') === 'create';
  const edits = [(input as { edits?: unknown }).edits ?? input].flat();
  const values = source.length > MAX_TEXT ? [] : writtenValues(source);
  // A search can take as long as both lengths multiplied: at 1e9 for all edits together, about 0.15 s.
  const longest = 1e9 / (source.length * edits.length);
  const written = edits.flatMap((edit) => addedValues(edit, isNewFile, { source, values, longest }));
  if (written.length === 0) return [];
  const tokens = tokensByValue(design);
  const isStyleSheet = /\.(?:css|s[ac]ss|less)$/i.test(file);
  const seen = new Set<string>();
  const found = written
    .map((value) => ({
      ...value,
      names: tokens.get(value.key)?.filter((name) => fits(value, name, isStyleSheet)) ?? [],
    }))
    .filter(({ key, names }) => names.length > 0 && !seen.has(key) && seen.add(key))
    // Colours first: a size is more often equal by chance.
    .sort((a, b) => Number(isColor(b.key)) - Number(isColor(a.key)));
  const hints = found.slice(0, 3).map(({ text, index, isPlaced, names }) => {
    const line = isPlaced ? `:${String(source.slice(0, index).split('\n').length)}` : '';
    const place = quoted(path.basename(file) + line);
    return `- ${shown(text)} in ${place} equals the token ${names.map(shown).join(' or ')}`;
  });
  return found.length > 3 ? [...hints, `and ${String(found.length - 3)} more`] : hints;
}

// A broken token file is what `tokens validate` reports. It throws here, and the launcher lets the edit stand.
function checkDesignValues({ payload }: HookInput, { projectDir }: HookContext): Answer {
  const given = stringField(payload.tool_input, 'file_path') ?? '';
  // Only a style sheet or a file components live in, and not a test of one.
  if (!/(?<!\.(?:test|spec))\.(?:css|s[ac]ss|less|[jt]sx|vue|svelte|astro|html)$/i.test(given)) {
    return noAnswer();
  }
  const file = path.relative(projectDir, path.resolve(projectDir, given));
  // Mail programs know no variables.
  if (/(?:^|[\\/])emails?[\\/]/i.test(file)) return noAnswer();
  const hints = hintsFor(payload, projectDir, file);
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
      payload: {
        tool_input: { file_path: 'a.css', content: 'a { gap: 12px }' },
        tool_response: { type: 'create' },
      },
      expect: 'context',
      files: {
        'a.css': 'a { gap: 12px }',
        [TOKEN_FILE]: '{"gap":{"$type":"dimension","$value":{"value":12,"unit":"px"}}}',
      },
    },
  ],
};
