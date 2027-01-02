import { existsSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../../../core/brand.js';
import { quoted } from '../../../core/text.js';
import { additionalContext, type Answer, type HookInput, noAnswer, stringField } from '../io.js';
import type { HookContext, HookModule } from '../launch.js';
import { realOrUndefined, slashed } from '../../../system/project.js';
import { type FunctionCode, functionsIn, type Language } from './functions.js';
import { languageOf, projectIndex, readSource, sourceFilesOf } from './index-store.js';
import { keepsList, LIST_PATH, updateList } from './list.js';
import { findMatches, type Match } from './matches.js';

// With Node.js's start, git's listing and the answer itself, this keeps the hook inside its time limit (ADR-0017).
const INDEX_BUDGET_MS = 40;
const START_BUDGET_MS = 120;
const MAX_MATCHES = 3;
const MAX_NAMES = 300;
const MAX_CONTEXT = 1500;

// The functions that the edit adds: declared in its new text, and not in the text it replaces. A Write replaces the whole
// file, so there `known` says what was in it. Without that, a Write over an older file adds none.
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
  if (language === undefined) return noAnswer();
  const files = sourceFilesOf(projectDir, edited);
  if (!files.includes(edited)) return noAnswer();
  const index = projectIndex(projectDir, files, edited, budgetMs);
  updateList(projectDir, index);
  const { functions, namesBefore } = index;
  const read = (file: string): string => readSource(projectDir, file);
  const written = addedFunctions(payload, read(edited), language, namesBefore);
  if (written.length === 0) return noAnswer();
  const others = functions.filter(({ file }) => file !== edited);
  return report(edited, findMatches(written, language, others, read));
}

// session-start greets whoever lacks this folder, so where that hook is, only it makes the folder at a start. If the
// folder is not there by now, the list waits for the first edit.
const isLeftToSessionStart = (projectDir: string): boolean =>
  !existsSync(path.join(projectDir, BRAND.stateDir, 'local')) &&
  existsSync(path.join(projectDir, BRAND.hookDir, 'session-start.mjs'));

/**
 * Brings the index and the lookup list up to date with what changed outside Claude Code.
 * It says nothing, unless the list could not be written: Claude is told to look there first, and it may be anybody's.
 */
export function catchUp({ projectDir }: HookContext, budgetMs: number): Answer {
  const isKept = keepsList(projectDir);
  const files = isKept ? sourceFilesOf(projectDir, '') : [];
  if (isLeftToSessionStart(projectDir)) return noAnswer();
  // No files also when git did not answer in time: a list that is missing for a while is better than an old one.
  const index = files.length > 0 ? projectIndex(projectDir, files, '', budgetMs) : undefined;
  const saved = updateList(projectDir, index);
  if (saved?.written !== false || !isKept) return noAnswer();
  const text = `${BRAND.displayName} could not write ${LIST_PATH}, so what stands there may be wrong. Search the code instead.`;
  return { ...additionalContext('SessionStart', text, MAX_CONTEXT), note: saved.problem };
}

// The time since the process began counts, so a slow start of Node.js or git leaves less for reading files.
const answer: HookModule['answer'] = (input, context) =>
  stringField(input.payload, 'hook_event_name') === 'SessionStart'
    ? catchUp(context, START_BUDGET_MS - performance.now())
    : checkEdit(input, context);

const SAMPLE = 'const add = (a, b) => a + b;';

/**
 * duplicates: tells Claude when a function it just added looks much like one the project already has.
 * It reads module-level functions in TypeScript, JavaScript and Python. It never blocks, and says nothing whenever it
 * cannot tell. At an edit and at a session's start it also keeps the lookup list up to date.
 */
export const duplicates: HookModule = {
  answer,
  samples: [
    {
      name: 'a session start in a folder without git',
      payload: { hook_event_name: 'SessionStart', source: 'startup' },
      expect: 'allow',
      files: { 'a.ts': SAMPLE },
    },
    {
      name: 'a function in a folder without git',
      payload: { tool_input: { file_path: 'a.ts', content: SAMPLE } },
      expect: 'allow',
      files: { 'a.ts': SAMPLE },
    },
  ],
};
