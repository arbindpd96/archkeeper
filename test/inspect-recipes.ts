import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../src/core/brand.js';
import { kitHooksOf } from '../src/core/inspect/kit-hooks.js';
import { canSymlink, foldsCase, realTemp, REPO_ROOT } from './helpers.js';
import { KIT } from './init-helpers.js';

export const RECIPE_DIR = path.join(REPO_ROOT, 'test/fixtures/inspect');

interface RepeatedText {
  readonly before: string;
  readonly repeat: string;
  readonly times: number;
  readonly between: string;
  readonly after: string;
}

/** Something a recipe describes instead of holding it; the README beside the recipes explains each. */
export type Made =
  | { readonly linkTo: string }
  | { readonly pipe: true }
  | { readonly text: RepeatedText }
  | { readonly bytes: number }
  | { readonly hex: string }
  | { readonly entries: number }
  | { readonly nested: number; readonly then: Readonly<Record<string, readonly string[]>> }
  | { readonly kitScript: string }
  | Copies;

interface Copies {
  readonly copies: number;
  readonly named?: readonly [before: string, after: string];
  readonly of: Readonly<Record<string, Made>>;
}

/** What must hold after a run on the built project. */
export interface RecipeExpectation {
  readonly exit: 0 | 1;
  readonly complete: boolean;
  readonly findings?: readonly {
    readonly kind: 'runs' | 'allows' | 'sends' | 'note' | 'unknown';
    readonly file: string;
    readonly at?: string;
    readonly line?: number;
    readonly kit?: boolean;
    readonly cut?: boolean;
  }[];
  readonly listed?: { readonly kind: string; readonly atMost: number; readonly counted: number };
  readonly notChecked?: readonly string[];
  readonly neverPrinted?: readonly string[];
  readonly neverStartsALine?: readonly string[];
  readonly neverRead?: readonly string[];
  readonly closingNames?: readonly string[];
}

/** One hostile project, as `test/fixtures/inspect/<name>.json` describes it. */
export interface Recipe {
  readonly rule: string;
  readonly attack: string;
  readonly about: string;
  readonly needs?: 'folded names';
  readonly files?: Readonly<Record<string, readonly string[]>>;
  readonly made?: Readonly<Record<string, Made>>;
  readonly expect: RecipeExpectation;
}

/** The largest sizes a build makes; a run on it lowers the caps to match, so it reaches them for less. */
export interface MadeAtMost {
  readonly bytes?: number;
  readonly entries?: number;
  readonly times?: number;
}

// Built at run time, in a shape `secretKinds` knows, so that no secret-like text is in the repository.
const TOKEN = `ghp_${'a1B2'.repeat(9)}`;
const CONTROL = /\p{Cc}/u;

function filled(text: string): string {
  return text
    .replaceAll('{{brand.hookDir}}', BRAND.hookDir)
    .replaceAll('{{brand.stateDir}}', BRAND.stateDir)
    .replaceAll('{{token}}', TOKEN);
}

/** Reads a recipe with its placeholders filled in. */
export function recipe(name: string): Recipe {
  return JSON.parse(filled(readFileSync(path.join(RECIPE_DIR, `${name}.json`), 'utf8'))) as Recipe;
}

/** The names of all recipes. */
export const RECIPES: readonly string[] = readdirSync(RECIPE_DIR)
  .filter((file) => file.endsWith('.json'))
  .map((file) => path.basename(file, '.json'));

/** Says why this system cannot build a recipe, or gives undefined when it can. */
export function cannotBuild({ needs, files = {}, made = {} }: Recipe): string | undefined {
  const things = Object.values(made);
  if (needs === 'folded names' && !foldsCase()) return 'the file system tells names apart by case';
  if (things.some((thing) => 'linkTo' in thing) && !canSymlink()) return 'no links here';
  if (process.platform !== 'win32') return undefined;
  if (things.some((thing) => 'pipe' in thing)) return 'no named pipes here';
  const names = [...Object.keys(files), ...Object.keys(made)];
  return names.some((name) => CONTROL.test(name)) ? 'no control characters in names here' : undefined;
}

function writeAt(absolute: string, content: string | Buffer): void {
  mkdirSync(path.dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
}

function writeLines(folder: string, files: Readonly<Record<string, readonly string[]>>): void {
  for (const [file, lines] of Object.entries(files)) {
    writeAt(path.join(folder, file), `${lines.join('\n')}\n`);
  }
}

function makeEntries(folder: string, count: number): void {
  mkdirSync(folder, { recursive: true });
  for (let index = 0; index < count; index += 1) {
    writeFileSync(path.join(folder, `file-${String(index)}`), '');
  }
}

function makeCopies(folder: string, { copies, named = ['', ''], of }: Copies, most: MadeAtMost): void {
  const { length } = String(copies);
  for (let index = 1; index <= copies; index += 1) {
    makeAll(path.join(folder, named.join(String(index).padStart(length, '0'))), of, most);
  }
}

function kitScript(name: string): string {
  const scripts = [...kitHooksOf(KIT.modules.values(), BRAND).scripts.values()];
  const script = scripts.find((one) => one.path === `${BRAND.hookDir}/${name}.mjs`);
  if (script === undefined) throw new Error(`The kit has no hook script named ${name}.`);
  return script.bytes;
}

function makeFile(absolute: string, made: Extract<Made, object>, most: MadeAtMost): boolean {
  if ('hex' in made) writeAt(absolute, Buffer.from(made.hex, 'hex'));
  else if ('kitScript' in made) writeAt(absolute, kitScript(made.kitScript));
  else if ('bytes' in made) writeAt(absolute, ' '.repeat(Math.min(made.bytes, most.bytes ?? Infinity)));
  else if ('text' in made) {
    const { before, repeat, times, between, after } = made.text;
    const pieces = Array.from({ length: Math.min(times, most.times ?? Infinity) }, () => repeat);
    writeAt(absolute, `${before}${pieces.join(between)}${after}`);
  } else return false;
  return true;
}

function make(absolute: string, made: Made, most: MadeAtMost): void {
  if (makeFile(absolute, made, most)) return;
  if ('entries' in made) makeEntries(absolute, Math.min(made.entries, most.entries ?? Infinity));
  else if ('copies' in made) makeCopies(absolute, made, most);
  else if ('nested' in made) {
    writeLines(path.join(absolute, ...Array.from({ length: made.nested }, () => 'd')), made.then);
  } else {
    mkdirSync(path.dirname(absolute), { recursive: true });
    if ('pipe' in made) execFileSync('mkfifo', [absolute]);
    else if ('linkTo' in made) symlinkSync(made.linkTo, absolute, 'file');
  }
}

function makeAll(folder: string, made: Readonly<Record<string, Made>>, most: MadeAtMost): void {
  for (const [file, thing] of Object.entries(made)) make(path.join(folder, file), thing, most);
}

/**
 * Builds a recipe's project in a temp folder that is deleted when the test ends, and gives the project's real path.
 * It starts `mkfifo` for a pipe, so build before counting programs. Nothing it writes is ever run.
 */
export function buildProject({ files = {}, made = {} }: Recipe, most: MadeAtMost = {}): string {
  const root = path.join(realTemp(), 'project');
  mkdirSync(root);
  writeLines(root, files);
  makeAll(root, made, most);
  return root;
}
