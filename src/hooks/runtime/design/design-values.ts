import path from 'node:path';
import { BRAND } from '../../../core/brand.js';
import { quoted } from '../../../core/text.js';
import { additionalContext, type Answer, type HookInput, noAnswer, stringField } from '../io.js';
import type { HookContext, HookModule } from '../launch.js';
import { isInside, readProjectFile, realOrUndefined, slashed } from '../project.js';
import { tokensByValue } from './tokens.js';
import { type WrittenValue, writtenValues } from './written.js';

const TOKEN_FILE = 'docs/design/design.tokens.json';
// A file of 2,000 tokens is about 0.4 MB. Past these sizes the hook stays silent, so it keeps to its 50 ms.
const MAX_FILE = 1_000_000;
const MAX_EDIT = 200_000;
const MAX_HINTS = 3;
const MAX_NAMES = 2;
const MAX_SHOWN = 80;
const MAX_CONTEXT = 1500;

const UI_FILE = /\.(?:css|scss|sass|less|pcss|styl|tsx|jsx|vue|svelte|astro|html|css\.[jt]s)$/i;
const TEST_FILE = /\.(?:test|spec)\.\w+$/i;

interface Edit {
  readonly before: string;
  readonly after: string;
}

function editsOf(input: unknown): Edit[] {
  const several = (input as { edits?: unknown } | undefined)?.edits;
  const edits: readonly unknown[] = Array.isArray(several) ? several : [input];
  return edits.map((edit) => ({
    before: stringField(edit, 'old_string') ?? '',
    after: stringField(edit, 'new_string') ?? stringField(edit, 'content') ?? '',
  }));
}

function addedValues({ before, after }: Edit): WrittenValue[] {
  const old = new Set(writtenValues(before).map(({ key }) => key));
  return writtenValues(after).filter(({ key }) => !old.has(key));
}

// Empty when the edit's text is not in the file, or there more than once: a wrong line is worse than none.
function lineOf(source: string, { after }: Edit, index: number): string {
  const start = source.indexOf(after);
  if (start === -1 || source.includes(after, start + 1)) return '';
  return `:${String(source.slice(0, start + index).split('\n').length)}`;
}

// The names come from a design file that anyone may have written.
function shown(text: string): string {
  return quoted(text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN)}…` : text);
}

function named(names: readonly string[]): string {
  const more = names.length - MAX_NAMES;
  const first = names.slice(0, MAX_NAMES).map(shown).join(' or ');
  return more > 0 ? `${first} (+${String(more)} more)` : first;
}

function hintsFor(projectDir: string, file: string, edits: readonly Edit[]): string[] {
  const written = edits.flatMap((edit) => addedValues(edit).map((value) => ({ ...value, edit })));
  if (written.length === 0) return [];
  const tokenFile = readProjectFile(projectDir, TOKEN_FILE, MAX_FILE);
  if (!('text' in tokenFile)) return [];
  const tokens = tokensByValue(tokenFile.text);
  const seen = new Set<string>();
  const matches = written.filter(({ key }) => tokens.has(key) && !seen.has(key) && seen.add(key));
  if (matches.length === 0) return [];
  const edited = readProjectFile(projectDir, file, MAX_FILE);
  const source = 'text' in edited ? edited.text : '';
  return matches.slice(0, MAX_HINTS).map(({ key, text, index, edit }) => {
    const place = quoted(`${file}${lineOf(source, edit, index)}`);
    return `- ${shown(text)} in ${place} is the token ${named(tokens.get(key) ?? [])}`;
  });
}

/** The project-relative path of the edited file when it is a UI file of the project. */
function uiFileOf(payload: HookInput['payload'], projectDir: string): string | undefined {
  const given = stringField(payload.tool_input, 'file_path') ?? '';
  if (!UI_FILE.test(given) || TEST_FILE.test(given)) return undefined;
  const root = realOrUndefined(projectDir);
  const real = realOrUndefined(path.resolve(projectDir, stringField(payload, 'cwd') ?? '', given));
  if (root === undefined || real === undefined || !isInside(root, real)) return undefined;
  return slashed(path.relative(root, real));
}

/** Answers one edit of a UI file with the design tokens whose values it writes out. */
function checkDesignValues({ payload }: HookInput, { projectDir }: HookContext): Answer {
  const file = uiFileOf(payload, projectDir);
  const edits = editsOf(payload.tool_input);
  const size = edits.reduce((sum, { before, after }) => sum + before.length + after.length, 0);
  const hints = file === undefined || size > MAX_EDIT ? [] : hintsFor(projectDir, file, edits);
  if (hints.length === 0) return noAnswer();
  const head = `${BRAND.displayName} design check: this edit writes out values that are design tokens in ${TOKEN_FILE}.`;
  const tail =
    'Where the value stands for the same thing, the token can be used instead. Only values are compared, so a match can be chance.';
  return additionalContext('PostToolUse', [head, ...hints, tail].join('\n'), MAX_CONTEXT);
}

// A broken token file is what `tokens validate` reports; here it only means that there is nothing to say.
function quietly(input: HookInput, context: HookContext): Answer {
  try {
    return checkDesignValues(input, context);
  } catch {
    return noAnswer();
  }
}

const TOKENS = '{"size":{"$type":"dimension","gap":{"$value":{"value":12,"unit":"px"}}}}';
const STYLE = 'a { gap: 12px; }';
const payload = { tool_input: { file_path: 'a.css', content: STYLE } };

/**
 * design-values (v0.3 M4): after an Edit, Write or MultiEdit of a style sheet or component, tells Claude which fixed
 * colours, sizes, durations and fonts of the new text are design tokens of the project. It never blocks, and says
 * nothing whenever it cannot tell: no token file, a broken one, or an edit too large to read in time.
 */
export const designValues: HookModule = {
  answer: quietly,
  samples: [
    {
      name: 'a value that is a token',
      payload,
      expect: 'context',
      files: { 'a.css': STYLE, [TOKEN_FILE]: TOKENS },
    },
    { name: 'a project without tokens', payload, expect: 'allow', files: { 'a.css': STYLE } },
  ],
};
