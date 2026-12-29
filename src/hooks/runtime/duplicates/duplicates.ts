import path from 'node:path';
import { BRAND } from '../../../core/brand.js';
import { quoted } from '../../../core/text.js';
import { additionalContext, type Answer, type HookInput, noAnswer, stringField } from '../io.js';
import type { HookContext, HookModule } from '../launch.js';
import { realOrUndefined, slashed } from '../project.js';
import { type FunctionCode, functionsIn, type Language } from './functions.js';
import { languageOf, projectIndex, readSource, sourceFilesOf } from './index-store.js';
import { findMatches, type Match } from './matches.js';

// With Node.js's start, git's listing and the answer itself, this keeps the hook inside its 200 ms (ADR-0017).
const INDEX_BUDGET_MS = 40;
const MAX_MATCHES = 3;
const MAX_NAMES = 300;
const MAX_CONTEXT = 1500;

// The functions of the edited file's `source` that the edit adds: declared in its new text, and neither in the text it
// replaces nor, for a Write, in the file before; none for a Write over a file whose earlier names are not known.
function addedFunctions(
  { tool_input: input, tool_response: response }: HookInput['payload'],
  source: string,
  language: Language,
  known: readonly string[] | undefined,
): FunctionCode[] {
  // A file left out for its size or its long lines, which would make the edit's own text slow to read too.
  if (source === '') return [];
  const before = stringField(response, 'type') === 'create' ? [] : known;
  const several = (input as { edits?: unknown } | undefined)?.edits;
  const edits: readonly unknown[] = Array.isArray(several) ? several : [input];
  const declared = (field: string): string[] =>
    edits.flatMap((edit) => functionsIn(stringField(edit, field) ?? '', language).map(({ name }) => name));
  const old = new Set(declared('old_string'));
  const added = new Set([
    ...declared('new_string').filter((name) => !old.has(name)),
    ...declared('content').filter((name) => before?.includes(name) === false),
  ]);
  return added.size === 0 ? [] : functionsIn(source, language).filter(({ name }) => added.has(name));
}

// Facts, not orders, since Claude Code's hook reference asks for that; names, files and lines, and never any code.
function report(edited: string, matches: readonly Match[]): Answer {
  const lines = matches
    .map(
      ({ written, existing, file }) =>
        `- ${written.name} (${quoted(edited)}, line ${String(written.line)}) looks like ${existing.name} (${quoted(file)}, line ${String(existing.line)})`,
    )
    .filter((line) => line.length <= MAX_NAMES)
    .slice(0, MAX_MATCHES);
  if (lines.length === 0) return noAnswer();
  const head = `${BRAND.displayName} duplicate check: the project may already have a function this edit adds.`;
  const tail =
    'If both do the same job, the existing one can be reused. Only names and structure are compared, so this can be wrong; a moved function shows up too.';
  return additionalContext('PostToolUse', [head, ...lines, tail].join('\n'), MAX_CONTEXT);
}

/** Answers one edit, reading new and changed files into the index for at most `budgetMs`. */
export function checkEdit(
  { payload }: HookInput,
  { projectDir }: HookContext,
  budgetMs = INDEX_BUDGET_MS,
): Answer {
  const given = stringField(payload.tool_input, 'file_path');
  const real = realOrUndefined(path.resolve(projectDir, stringField(payload, 'cwd') ?? '', given ?? ''));
  const edited = slashed(path.relative(realOrUndefined(projectDir) ?? projectDir, real ?? projectDir));
  const language = languageOf(edited);
  const files = language === undefined ? [] : sourceFilesOf(projectDir, edited);
  if (language === undefined || !files.includes(edited)) return noAnswer();
  const { functions, namesBefore } = projectIndex(projectDir, files, edited, budgetMs);
  const read = (file: string): string => readSource(projectDir, file);
  const written = addedFunctions(payload, read(edited), language, namesBefore);
  if (written.length === 0) return noAnswer();
  const others = functions.filter(({ file }) => file !== edited);
  return report(edited, findMatches(written, language, others, read));
}

const SAMPLE = 'const add = (a, b) => a + b;';

/**
 * duplicates (v0.2 M4): after an Edit, Write or MultiEdit that adds a module-level function in TypeScript, JavaScript
 * or Python, tells Claude when the project already has one much like it. It never blocks, and says nothing whenever it
 * cannot tell: no git, a file it may not read, or an index it could not finish in time.
 */
export const duplicates: HookModule = {
  answer: (input, context) => checkEdit(input, context),
  samples: [
    {
      name: 'a function in a folder without git',
      payload: { tool_input: { file_path: 'a.ts', content: SAMPLE } },
      expect: 'allow',
      files: { 'a.ts': SAMPLE },
    },
  ],
};
