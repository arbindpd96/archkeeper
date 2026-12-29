import { BRAND } from '../../../core/brand.js';
import { quoted } from '../../../core/text.js';
import { editedFile } from '../format/edited-file.js';
import { additionalContext, type Answer, type HookInput, noAnswer, stringField } from '../io.js';
import type { HookContext, HookModule, Sample } from '../launch.js';
import { readState, writeState } from '../state.js';
import { type FunctionCode, functionsIn } from './functions.js';
import { projectIndex } from './index-store.js';
import { findMatches, type Match } from './matches.js';
import { languageOf, readSource, sourceFilesOf } from './source-files.js';
import type { Language } from './tokens.js';

// With Node.js's start, git's listing and the answer itself, this keeps the hook inside its 200 ms (ADR-0017).
const INDEX_BUDGET_MS = 80;
const MAX_MATCHES = 3;
const MAX_NAME = 80;
const MAX_PATH = 200;
const MAX_CONTEXT = 1500;
const TOLD = 'duplicates/told.json';
const MAX_TOLD = 500;

function declaredNames(text: string | undefined, language: Language): string[] {
  return functionsIn(text ?? '', language).map((code) => code.name);
}

// The names of the functions an edit adds: declared in its new text, and neither in the text it replaces nor, for a
// Write of a file the index knows, in the file before.
function addedNames(
  input: unknown,
  language: Language,
  namesBefore: ReadonlySet<string>,
): ReadonlySet<string> {
  const content = stringField(input, 'content');
  if (content !== undefined) {
    return new Set(declaredNames(content, language).filter((name) => !namesBefore.has(name)));
  }
  const several = (input as { edits?: unknown } | undefined)?.edits;
  const edits: readonly unknown[] = Array.isArray(several) ? several : [input];
  const old = new Set(edits.flatMap((edit) => declaredNames(stringField(edit, 'old_string'), language)));
  const added = edits.flatMap((edit) => declaredNames(stringField(edit, 'new_string'), language));
  return new Set(added.filter((name) => !old.has(name)));
}

function toldBefore(projectDir: string): string[] {
  try {
    const told: unknown = JSON.parse(readState(projectDir, TOLD) ?? '[]');
    return Array.isArray(told) ? told.filter((key) => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

const isPrintable = ({ file, name, written }: Match): boolean =>
  file.length <= MAX_PATH && name.length <= MAX_NAME && written.name.length <= MAX_NAME;

// Facts, not orders, since Claude Code's hook reference asks for that; names, files and lines, and never any code.
function report(edited: string, matches: readonly Match[]): Answer {
  const lines = matches.map(
    ({ written, file, name, line }) =>
      `- ${written.name} (${quoted(edited)}, line ${String(written.line)}) looks like ${name} (${quoted(file)}, line ${String(line)})`,
  );
  const text = [
    `${BRAND.displayName} duplicate check: this edit adds a function much like one the project already has.`,
    ...lines,
    'Where both do the same job, the existing one can be reused or extended instead. The check compares names and structure only, so it can be wrong; a function being moved also shows up here.',
  ].join('\n');
  return additionalContext('PostToolUse', text, MAX_CONTEXT);
}

// Each pair is told once: Claude has decided by then, and a reminder on every edit would only cost context. One that
// cannot be recorded is not told, so it never repeats on every edit.
function tellOnce(projectDir: string, edited: string, matches: readonly Match[]): Answer {
  const keyOf = ({ written, file, name }: Match): string => `${edited} ${written.name} ${file} ${name}`;
  const told = toldBefore(projectDir);
  const fresh = matches.filter((match) => isPrintable(match) && !told.includes(keyOf(match)));
  const shown = fresh.slice(0, MAX_MATCHES);
  if (shown.length === 0) return noAnswer();
  const saved = writeState(projectDir, TOLD, JSON.stringify([...told, ...shown.map(keyOf)].slice(-MAX_TOLD)));
  return saved.written ? report(edited, shown) : noAnswer();
}

function writtenFunctions(
  projectDir: string,
  edited: string,
  language: Language,
  names: ReadonlySet<string>,
): FunctionCode[] {
  const source = readSource(projectDir, edited);
  return source === undefined ? [] : functionsIn(source, language).filter((code) => names.has(code.name));
}

/** Answers one edit, reading new and changed files into the index for at most `budgetMs`. */
export function checkEdit(input: HookInput, { projectDir }: HookContext, budgetMs = INDEX_BUDGET_MS): Answer {
  const edited = editedFile(input.payload, projectDir)?.relative;
  const language = edited === undefined ? undefined : languageOf(edited);
  if (edited === undefined || language === undefined) return noAnswer();
  const files = sourceFilesOf(projectDir, edited);
  if (files?.includes(edited) !== true) return noAnswer();
  const index = projectIndex(projectDir, files, edited, budgetMs);
  const names = addedNames(input.payload.tool_input, language, index.namesBefore);
  const written = names.size === 0 ? [] : writtenFunctions(projectDir, edited, language, names);
  if (written.length === 0) return noAnswer();
  const others = index.functions.filter(({ file }) => file !== edited);
  const matches = findMatches(written, language, others, (file) => readSource(projectDir, file));
  return tellOnce(projectDir, edited, matches);
}

function sample(name: string, file: string, files: Readonly<Record<string, string>> = {}): Sample {
  const payload = { tool_name: 'Write', tool_input: { file_path: file, content: files[file] ?? '' } };
  return { name, payload, expect: 'allow', files };
}

/**
 * duplicates (v0.2 M4): after an Edit, Write or MultiEdit that adds a module-level function in TypeScript, JavaScript
 * or Python, tells Claude when the project already has one much like it. It never blocks, and says nothing whenever it
 * cannot tell: no git, a file it may not read, or an index it could not finish in time.
 */
export const duplicates: HookModule = {
  answer: (input, context) => checkEdit(input, context),
  samples: [
    sample('a file outside the project', '../outside.ts'),
    sample('a file of another language', 'notes.txt', { 'notes.txt': 'Notes.\n' }),
    sample('a function in a folder without git', 'a.ts', {
      'a.ts': 'export function add(a: number, b: number) {\n  return a + b;\n}\n',
    }),
  ],
};
